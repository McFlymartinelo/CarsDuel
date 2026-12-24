-- =============================================================================
-- 20261224-04 : match nul en duel organisé, une seule demande par paire,
-- carte détruite non équipable
-- =============================================================================

-- ---------- Une seule demande en attente entre deux pilotes -------------------
-- Doublons déjà créés par deux envois simultanés : on garde la plus ancienne.
update public.duel_challenges c
   set status = 'cancelled', resolved_at = now()
 where c.status = 'pending'
   and exists (
     select 1 from public.duel_challenges o
      where o.status = 'pending'
        and least(o.challenger_id, o.target_id) = least(c.challenger_id, c.target_id)
        and greatest(o.challenger_id, o.target_id) = greatest(c.challenger_id, c.target_id)
        and (o.created_at, o.id) < (c.created_at, c.id));

create unique index uq_duel_challenges_pending_pair
  on public.duel_challenges (least(challenger_id, target_id), greatest(challenger_id, target_id))
  where status = 'pending';

create or replace function public.propose_duel(p_user uuid, p_username text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := btrim(coalesce(p_username, ''));
  v_target uuid;
  v_id uuid;
begin
  perform private.assert_caller(p_user);
  if v_name = '' then raise exception 'user_not_found'; end if;

  select id into v_target
    from public.profiles
   where lower(username) = lower(v_name)
   order by (username = v_name) desc
   limit 1;
  if not found then raise exception 'user_not_found'; end if;
  if v_target = p_user then raise exception 'cannot_challenge_self'; end if;

  if exists (
    select 1 from public.duel_challenges
     where status = 'pending'
       and ((challenger_id = p_user and target_id = v_target) or (challenger_id = v_target and target_id = p_user))
  ) then
    raise exception 'challenge_pending';
  end if;

  insert into public.duel_challenges (challenger_id, target_id)
  values (p_user, v_target)
  on conflict do nothing
  returning id into v_id;
  -- Demande croisée arrivée au même instant : l'index unique a tranché.
  if v_id is null then raise exception 'challenge_pending'; end if;

  return jsonb_build_object('challenge_id', v_id, 'username', (select username from public.profiles where id = v_target));
end $$;

-- ---------- Match nul : scores identiques, sans casse --------------------------
alter type public.duel_result add value if not exists 'draw';

-- Un nul compte comme duel joué, mais pas comme défense réussie.
drop function private.record_duel_progress(uuid, uuid, uuid, boolean, boolean, numeric, numeric);
create function private.record_duel_progress(
  p_attacker uuid,
  p_defender uuid,
  p_duel uuid,
  p_attacker_wins boolean,
  p_bonus boolean,
  p_attacker_gum numeric,
  p_defender_gum numeric,
  p_draw boolean default false
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hour int;
  v_rebound boolean := false;
  v_att jsonb := '{"duels":1,"attacks":1}'::jsonb;
  v_def jsonb := '{"duels":1,"defenses":1}'::jsonb;
begin
  select extract(hour from now() at time zone 'Europe/Paris')::int into v_hour;

  select
    (prev.attacker_id = p_attacker and prev.result = 'defender_win')
    or (prev.defender_id = p_attacker and prev.result = 'attacker_win')
    into v_rebound
  from (
    select attacker_id, defender_id, result
      from public.duels_history
     where (attacker_id = p_attacker or defender_id = p_attacker) and id <> p_duel
     order by created_at desc
     limit 1
  ) prev;

  if p_bonus then v_att := v_att || '{"bonus_duels":1}'::jsonb; end if;
  if p_attacker_gum is not null and p_attacker_gum >= 90 then v_att := v_att || '{"tire90":1}'::jsonb; end if;
  if p_attacker_wins then v_att := v_att || '{"attack_wins":1}'::jsonb; end if;
  if v_hour < 12 then v_att := v_att || '{"morning":1}'::jsonb; end if;
  if v_hour >= 20 then v_att := v_att || '{"night":1}'::jsonb; end if;
  if coalesce(v_rebound, false) then v_att := v_att || '{"rebound":1}'::jsonb; end if;

  if p_defender_gum is not null and p_defender_gum >= 90 then v_def := v_def || '{"tire90":1}'::jsonb; end if;
  if not p_attacker_wins and not p_draw then v_def := v_def || '{"defense_wins":1}'::jsonb; end if;

  perform private.add_progress(p_attacker, v_att);
  perform private.add_progress(p_defender, v_def);
end $$;
revoke all on function private.record_duel_progress(uuid, uuid, uuid, boolean, boolean, numeric, numeric, boolean) from public;

create or replace function public.accept_duel(p_user uuid, p_challenge uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ch public.duel_challenges%rowtype;
  a record;
  g record;
  w public.weather_conditions%rowtype;
  v_amod public.tire_weather_modifiers%rowtype;
  v_gmod public.tire_weather_modifiers%rowtype;
  v_weather public.weather_type;
  v_p_e numeric; v_p_g numeric;
  v_roll_e numeric; v_roll_g numeric;
  v_broken public.card_category;
  v_a_sp numeric; v_g_sp numeric;
  v_a_wins boolean;
  v_draw boolean := false;
  v_result text;
  v_forfeit boolean := false;
  v_new_gum numeric;
  v_duel_id uuid := gen_random_uuid();
  v_a_coins integer; v_a_xp integer;
  v_d_coins integer; v_d_xp integer;
  v_deck_id uuid;
  v_att_deck uuid;
  v_snap_att jsonb := '{}'::jsonb;
  v_att_gum numeric;
  -- Duels organisés récompensés par jour (heure de Paris).
  c_pair_cap  constant integer := 5;   -- entre les deux mêmes pilotes
  c_daily_cap constant integer := 20;  -- par pilote, tous adversaires confondus
  v_pair_cnt integer; v_a_cnt integer; v_d_cnt integer;
  v_capped boolean := false;
begin
  perform private.assert_caller(p_user);

  select * into v_ch from public.duel_challenges
   where id = p_challenge and target_id = p_user and status = 'pending'
   for update;
  if not found then raise exception 'challenge_not_found'; end if;

  perform 1 from public.profiles where id in (p_user, v_ch.challenger_id) order by id for update;

  -- Même deck que l'écran (le plus ancien). Incomplet : on refuse d'accepter.
  select d.id into v_deck_id
    from public.user_decks d
   where d.owner_id = p_user
   order by d.created_at
   limit 1;
  if not found then raise exception 'config_incomplete'; end if;

  select d.id as deck_id,
         d.engine_card_id as e_card, d.gearbox_card_id as g_card, d.tire_card_id as t_card,
         te.power_hp as e_power, te.weight_kg as e_weight,
         tg.weight_kg as g_weight, tg.shift_time_ms as g_shift,
         ct.tire_wear as t_gum, tt.tire_type as t_type
    into g
    from public.user_decks d
    join public.user_cards ce on ce.id = d.engine_card_id join public.card_templates te on te.id = ce.template_id
    join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
    join public.user_cards ct on ct.id = d.tire_card_id join public.card_templates tt on tt.id = ct.template_id
   where d.id = v_deck_id
     and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
     and not ce.is_listed and not cg.is_listed and not ct.is_listed
     and ce.owner_id = p_user and cg.owner_id = p_user and ct.owner_id = p_user;
  if not found then raise exception 'config_incomplete'; end if;

  -- Config affichée du demandeur (deck le plus ancien). Incomplète => pas de duel.
  select d.id into v_att_deck
    from public.user_decks d
   where d.owner_id = v_ch.challenger_id
   order by d.created_at
   limit 1;
  if not found then
    v_forfeit := true;
  else
    select d.id as deck_id,
           ce.runs_count as e_runs, te.power_hp as e_power, te.weight_kg as e_weight,
           te.base_break_risk as e_r0, te.wear_sensitivity as e_dr,
           cg.runs_count as g_runs, tg.weight_kg as g_weight, tg.shift_time_ms as g_shift,
           tg.base_break_risk as g_r0, tg.wear_sensitivity as g_dr,
           ct.tire_wear as t_gum, tt.tire_type as t_type,
           d.engine_card_id as e_card, d.gearbox_card_id as g_card, d.tire_card_id as t_card
      into a
      from public.user_decks d
      join public.user_cards ce on ce.id = d.engine_card_id join public.card_templates te on te.id = ce.template_id
      join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
      join public.user_cards ct on ct.id = d.tire_card_id join public.card_templates tt on tt.id = ct.template_id
     where d.id = v_att_deck
       and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
       and not ce.is_listed and not cg.is_listed and not ct.is_listed
       and ce.owner_id = v_ch.challenger_id and cg.owner_id = v_ch.challenger_id and ct.owner_id = v_ch.challenger_id;
    v_forfeit := not found;
  end if;

  -- Forfait : la demande est close sans duel, donc ni gain, ni défi, ni trophée.
  if v_forfeit then
    update public.duel_challenges
       set status = 'cancelled', resolved_at = now()
     where id = v_ch.id;
    return jsonb_build_object(
      'duel_id', null, 'forfeit', true, 'capped', false, 'coins', 0, 'xp', 0,
      'opponent', (select username from public.profiles where id = v_ch.challenger_id));
  end if;

  v_weather := (enum_range(null::weather_type))[1 + floor(random() * 4)::int];
  select * into w from public.weather_conditions where weather = v_weather;

  perform 1 from public.user_cards
   where id in (a.e_card, a.g_card, a.t_card, g.e_card, g.g_card, g.t_card)
   order by id for update;

  -- La garantie constructeur court à chaque duel, y compris celui qui casse la pièce.
  update public.user_cards
     set warranty_used = warranty_used + 1
   where id in (a.e_card, a.g_card);

  select * into v_amod from public.tire_weather_modifiers where tire_type = a.t_type and weather = v_weather;
  select * into v_gmod from public.tire_weather_modifiers where tire_type = g.t_type and weather = v_weather;

  v_p_e := greatest(0, (a.e_r0 + a.e_runs * a.e_dr + w.engine_break_mod));
  v_roll_e := random() * 100;
  if v_p_e > 0 and v_roll_e <= v_p_e then
    v_broken := 'moteur';
  else
    v_p_g := greatest(0, (a.g_r0 + a.g_runs * a.g_dr + w.gearbox_break_mod));
    v_roll_g := random() * 100;
    if v_p_g > 0 and v_roll_g <= v_p_g then v_broken := 'boite'; end if;
  end if;

  -- Défenseur : bonus météo du pneu choisi, sans malus d'usure.
  v_g_sp := round(private.compute_sp(g.e_power, g.e_weight + g.g_weight, g.g_shift, 100, v_gmod.perf_bonus_pct), 4);

  if v_broken is not null then
    update public.user_cards set is_destroyed = true
     where id = case v_broken when 'moteur' then a.e_card else a.g_card end;
    v_a_wins := false;
  else
    v_a_sp := round(private.compute_sp(a.e_power, a.e_weight + a.g_weight, a.g_shift, a.t_gum, v_amod.perf_bonus_pct), 4);
    v_a_wins := v_a_sp > v_g_sp;
    v_draw := v_a_sp = v_g_sp;
    v_new_gum := greatest(0, a.t_gum - v_amod.wear_pct);
    update public.user_cards set tire_wear = v_new_gum, is_destroyed = (v_new_gum <= 0) where id = a.t_card;
    update public.user_cards
       set runs_count = runs_count + 1,
           wins_count = wins_count + case when v_a_wins then 1 else 0 end
     where id = a.e_card;
    update public.user_cards
       set runs_count = runs_count + 1,
           wins_count = wins_count + case when v_a_wins then 1 else 0 end
     where id = a.g_card;
  end if;

  if v_a_wins then
    v_a_coins := 10; v_a_xp := 10; v_d_coins := 2; v_d_xp := 2;
  elsif v_draw then
    v_a_coins := 5; v_a_xp := 5; v_d_coins := 5; v_d_xp := 5;
  else
    v_a_coins := 2; v_a_xp := 2; v_d_coins := 10; v_d_xp := 10;
  end if;
  v_result := case when v_a_wins then 'attacker_win' when v_draw then 'draw' else 'defender_win' end;
  v_att_deck := a.deck_id;
  v_att_gum := a.t_gum;
  v_snap_att := jsonb_build_object(
    'e_power', a.e_power, 'e_weight', a.e_weight, 'g_weight', a.g_weight, 'g_shift', a.g_shift,
    't_gum', a.t_gum, 't_type', a.t_type);

  -- Plafonds : au-delà, le duel se court (usure et casse comprises) sans gain.
  -- Les deux profils sont verrouillés plus haut, donc le compte est exact.
  select count(*) filter (where (attacker_id = v_ch.challenger_id and defender_id = p_user)
                             or (attacker_id = p_user and defender_id = v_ch.challenger_id)),
         count(*) filter (where (attacker_id = v_ch.challenger_id and attacker_xp > 0)
                             or (defender_id = v_ch.challenger_id and defender_xp > 0)),
         count(*) filter (where (attacker_id = p_user and attacker_xp > 0)
                             or (defender_id = p_user and defender_xp > 0))
    into v_pair_cnt, v_a_cnt, v_d_cnt
    from public.duels_history
   where (attacker_id in (v_ch.challenger_id, p_user) or defender_id in (v_ch.challenger_id, p_user))
     and created_at >= private.paris_day_start()
     and snapshot->>'arranged' = 'true';

  if v_pair_cnt >= c_pair_cap or v_a_cnt >= c_daily_cap then v_a_coins := 0; v_a_xp := 0; end if;
  if v_pair_cnt >= c_pair_cap or v_d_cnt >= c_daily_cap then
    v_d_coins := 0; v_d_xp := 0; v_capped := true;
  end if;

  -- Multiplicateur de pièces du rang, figé sur l'XP du mois calendaire.
  v_a_coins := private.ranked_coins(v_ch.challenger_id, v_a_coins);
  v_d_coins := private.ranked_coins(p_user, v_d_coins);

  insert into public.duels_history (
    id, attacker_id, defender_id, attacker_deck_id, defender_deck_id, weather,
    engine_break_prob, engine_break_roll, gearbox_break_prob, gearbox_break_roll,
    broken_part, part_saved, attacker_sp, defender_sp, result,
    attacker_coins, attacker_xp, defender_coins, defender_xp, defender_rewarded, snapshot)
  values (
    v_duel_id, v_ch.challenger_id, p_user,
    v_att_deck, v_deck_id, v_weather,
    v_p_e, v_roll_e, v_p_g, v_roll_g,
    v_broken, false, v_a_sp, coalesce(v_g_sp, 0),
    v_result::duel_result,
    v_a_coins, v_a_xp, v_d_coins, v_d_xp, v_d_xp > 0,
    jsonb_build_object(
      'arranged', true,
      'forfeit', false,
      'attacker', v_snap_att,
      'defender', jsonb_build_object(
        'e_power', g.e_power, 'e_weight', g.e_weight, 'g_weight', g.g_weight, 'g_shift', g.g_shift,
        't_gum', g.t_gum, 't_type', g.t_type)
    ));

  perform private.adjust_coins(v_ch.challenger_id, v_a_coins, 'duel_attack', v_duel_id);
  perform private.add_xp(v_ch.challenger_id, v_a_xp, 'attack', v_duel_id);
  perform private.adjust_coins(p_user, v_d_coins, 'duel_attack', v_duel_id);
  perform private.add_xp(p_user, v_d_xp, 'attack', v_duel_id);

  update public.duel_challenges
     set status = 'accepted', resolved_at = now(), duel_id = v_duel_id
   where id = v_ch.id;

  perform private.record_duel_progress(
    v_ch.challenger_id, p_user, v_duel_id, v_a_wins, false,
    v_att_gum,
    g.t_gum,
    v_draw);

  return jsonb_build_object(
    'duel_id', v_duel_id,
    'forfeit', false,
    'capped', v_capped,
    'weather', v_weather,
    'result', v_result,
    'broken_part', v_broken,
    'part_saved', false,
    'attacker_sp', v_a_sp,
    'defender_sp', coalesce(v_g_sp, 0),
    'coins', v_d_coins,
    'xp', v_d_xp,
    'tire_gum_after', v_new_gum,
    'bonus', null,
    'opponent', (select username from public.profiles where id = v_ch.challenger_id));
end $$;

-- ---------- Notifications -----------------------------------------------------
create or replace function private.push_duel_result() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_attacker text;
  v_won      boolean := new.result <> 'attacker_win';
begin
  select username into v_attacker from public.profiles where id = new.attacker_id;
  v_attacker := coalesce(v_attacker, 'Un pilote');

  if new.result = 'draw' then
    perform private.push_enqueue(
      new.defender_id,
      'duel:' || new.id::text,
      'duel_draw',
      'Match nul',
      format('Match nul contre %s%s', v_attacker,
             case when new.defender_coins > 0
                  then format(' : +%s pièces', new.defender_coins)
                  else '' end),
      '/duel',
      'duel-' || new.id::text,
      new.defender_coins);
  elsif v_won then
    perform private.push_enqueue(
      new.defender_id,
      'duel:' || new.id::text,
      'duel_won',
      'Duel repoussé',
      format('%s n''a pas passé votre configuration%s', v_attacker,
             case when new.defender_coins > 0
                  then format(' : +%s pièces', new.defender_coins)
                  else '' end),
      '/duel',
      'duel-' || new.id::text,
      new.defender_coins);
  else
    perform private.push_enqueue(
      new.defender_id,
      'duel:' || new.id::text,
      'duel_lost',
      'Défaite en duel',
      format('%s a battu votre configuration.', v_attacker),
      '/duel',
      'duel-' || new.id::text,
      0);
  end if;

  return new;
exception when others then
  return new;
end $$;

create or replace function public.my_notifications(p_user_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_seen timestamptz;
  v_items jsonb;
begin
  perform private.assert_caller(p_user_id);
  select notifications_seen_at into v_seen from profiles where id = p_user_id;

  with ev as (
    select 'offer_received'::text as kind, o.created_at as at, l.card_name as label,
           o.amount as amount, null::integer as item_count, null::timestamptz as expires_at
      from marketplace_offers o
      join marketplace_listings l on l.id = o.listing_id
     where l.seller_id = p_user_id and o.status = 'pending'
       and o.created_at > now() - interval '30 days'
    union all
    select 'sale', l.closed_at, l.card_name, l.seller_net, null::integer, null::timestamptz
      from marketplace_listings l
     where l.seller_id = p_user_id and l.status = 'sold'
       and l.closed_at > now() - interval '30 days'
    union all
    select case o.status when 'accepted' then 'offer_accepted' else 'offer_rejected' end,
           o.resolved_at, l.card_name, o.amount, null::integer, null::timestamptz
      from marketplace_offers o
      join marketplace_listings l on l.id = o.listing_id
     where o.buyer_id = p_user_id and o.status in ('accepted', 'rejected')
       and o.resolved_at > now() - interval '30 days'
    union all
    select case d.result when 'attacker_win' then 'duel_lost' when 'draw' then 'duel_draw' else 'duel_won' end,
           d.created_at, p.username, d.defender_coins, null::integer, null::timestamptz
      from duels_history d
      join profiles p on p.id = d.attacker_id
     where d.defender_id = p_user_id and d.created_at > now() - interval '30 days'
    union all
    select 'duel_request', c.created_at, p.username, 0, null::integer, null::timestamptz
      from duel_challenges c
      join profiles p on p.id = c.challenger_id
     where c.target_id = p_user_id and c.status = 'pending'
       and c.created_at > now() - interval '30 days'
    union all
    select case c.status when 'accepted' then 'duel_accepted' else 'duel_declined' end,
           c.resolved_at, p.username, 0, null::integer, null::timestamptz
      from duel_challenges c
      join profiles p on p.id = c.target_id
     where c.challenger_id = p_user_id and c.status in ('accepted', 'declined')
       and c.resolved_at > now() - interval '30 days'
    union all
    select 'trade_received', t.updated_at, p.username, t.proposer_coins,
           t.item_count, t.expires_at
      from trade_offers t
      join profiles p on p.id = t.proposer_id
     where t.recipient_id = p_user_id and t.status = 'pending'
       and t.updated_at > now() - interval '30 days'
    union all
    select 'trade_accepted', t.resolved_at, p.username, t.proposer_coins,
           t.item_count, t.expires_at
      from trade_offers t
      join profiles p on p.id = case when t.proposer_id = p_user_id then t.recipient_id else t.proposer_id end
     where p_user_id in (t.proposer_id, t.recipient_id) and t.status = 'accepted'
       and t.resolved_at > now() - interval '30 days'
    union all
    select 'trade_declined', t.resolved_at, p.username, t.proposer_coins,
           t.item_count, t.expires_at
      from trade_offers t
      join profiles p on p.id = t.recipient_id
     where t.proposer_id = p_user_id and t.status = 'declined'
       and t.resolved_at > now() - interval '30 days'
    union all
    select 'trade_expired', t.resolved_at, p.username, t.proposer_coins,
           t.item_count, t.expires_at
      from trade_offers t
      join profiles p on p.id = case when t.proposer_id = p_user_id then t.recipient_id else t.proposer_id end
     where p_user_id in (t.proposer_id, t.recipient_id) and t.status = 'expired'
       and t.resolved_at > now() - interval '30 days'
    union all
    select 'trade_failed', t.resolved_at, p.username, t.proposer_coins,
           t.item_count, t.expires_at
      from trade_offers t
      join profiles p on p.id = case when t.proposer_id = p_user_id then t.recipient_id else t.proposer_id end
     where p_user_id in (t.proposer_id, t.recipient_id) and t.status = 'failed'
       and t.resolved_at > now() - interval '30 days'
    union all
    select 'payout', pp.created_at,
           case pp.period when 'weekly' then 'Classement de la semaine' else 'Classement du mois' end || ' (#' || pp.rank || ')',
           pp.coins, null::integer, null::timestamptz
      from leaderboard_payouts pp
     where pp.user_id = p_user_id and pp.created_at > now() - interval '30 days'
  ), recent as (
    select kind, at, label, amount, item_count, expires_at
      from ev order by at desc limit 15
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', kind, 'at', at, 'label', label, 'amount', amount,
           'item_count', item_count, 'expires_at', expires_at, 'unread', at > v_seen
         ) order by at desc), '[]'::jsonb)
    into v_items from recent;

  return jsonb_build_object(
    'unread', (select count(*) from jsonb_array_elements(v_items) e where (e->>'unread')::boolean),
    'items', v_items);
end $$;

-- ---------- Deck : une carte détruite n'est pas équipable ----------------------
create or replace function private.validate_deck() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.engine_card_id is null
     and new.gearbox_card_id is null
     and new.tire_card_id is null then
    raise exception 'invalid_deck_card' using errcode = '23514',
      hint = 'Au moins un emplacement du deck doit être renseigné.';
  end if;

  if exists (
    select 1
    from (values (new.engine_card_id,  'moteur'::card_category),
                 (new.gearbox_card_id, 'boite'::card_category),
                 (new.tire_card_id,    'pneus'::card_category)) v (card_id, cat)
    where v.card_id is not null
      and not exists (
        select 1 from user_cards uc join card_templates t on t.id = uc.template_id
        where uc.id = v.card_id and uc.owner_id = new.owner_id
          and t.category = v.cat and not uc.is_listed and not uc.in_recycle_bin)
  ) then
    raise exception 'invalid_deck_card' using errcode = '23514',
      hint = 'Chaque carte doit appartenir au joueur, ne pas être en vente ni dans la benne et correspondre à son emplacement.';
  end if;

  -- Une carte détruite ne peut pas être montée. Celle qui casse en place y reste :
  -- seuls les emplacements modifiés sont contrôlés, pour pouvoir changer les autres.
  if exists (
    select 1 from user_cards uc
     where uc.is_destroyed
       and ((uc.id = new.engine_card_id  and (tg_op = 'INSERT' or new.engine_card_id  is distinct from old.engine_card_id))
         or (uc.id = new.gearbox_card_id and (tg_op = 'INSERT' or new.gearbox_card_id is distinct from old.gearbox_card_id))
         or (uc.id = new.tire_card_id    and (tg_op = 'INSERT' or new.tire_card_id    is distinct from old.tire_card_id)))
  ) then
    raise exception 'invalid_deck_card' using errcode = '23514',
      hint = 'Cette carte est détruite.';
  end if;
  return new;
end $$;

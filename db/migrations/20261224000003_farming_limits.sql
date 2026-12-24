-- =============================================================================
-- 20261224-03 : fin des gains illimités
--
-- 1. Duel organisé : un forfait ne rapporte plus rien (la demande est close sans
--    duel) et les gains sont plafonnés par jour, par paire et par pilote.
-- 2. Atelier : une récompense par catégorie et par jour, liée à un parcours
--    ouvert côté serveur ; les moteurs et boîtes reconditionnés ne donnent
--    plus de cubes de ferraille.
-- =============================================================================

-- ---------- 1. Duel organisé --------------------------------------------------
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
  else
    v_a_coins := 2; v_a_xp := 2; v_d_coins := 10; v_d_xp := 10;
  end if;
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
    case when v_a_wins then 'attacker_win' else 'defender_win' end::duel_result,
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
    g.t_gum);

  return jsonb_build_object(
    'duel_id', v_duel_id,
    'forfeit', false,
    'capped', v_capped,
    'weather', v_weather,
    'result', case when v_a_wins then 'attacker_win' else 'defender_win' end,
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
-- ---------- 2. Atelier : parcours ---------------------------------------------

-- Une ligne par joueur et par catégorie : la table ne grossit pas avec les parties.
create table public.workshop_runs (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  category        public.card_category not null check (category in ('moteur', 'boite', 'pneus')),
  run_id          uuid,          -- parcours ouvert, vidé une fois récompensé
  started_at      timestamptz,
  last_reward_day date,          -- jour (heure de Paris) de la dernière récompense
  primary key (user_id, category)
);
comment on table public.workshop_runs is
  'Atelier de reconditionnement : dernier parcours ouvert et dernière récompense, par catégorie.';

alter table public.workshop_runs enable row level security;
grant select on public.workshop_runs to app_user;
create policy workshop_runs_select_own on public.workshop_runs for select to app_user
  using (user_id = (select public.current_uid()));

create or replace function public.start_reconditioning(p_user_id uuid, p_category public.card_category)
returns uuid
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_run uuid := gen_random_uuid();
begin
  perform private.assert_caller(p_user_id);
  if p_category not in ('moteur', 'boite', 'pneus') then
    raise exception 'invalid_reconditioning_category';
  end if;
  insert into public.workshop_runs (user_id, category, run_id, started_at)
  values (p_user_id, p_category, v_run, now())
  on conflict (user_id, category) do update set run_id = excluded.run_id, started_at = excluded.started_at;
  return v_run;
end $$;
revoke all on function public.start_reconditioning(uuid, public.card_category) from public;
grant execute on function public.start_reconditioning(uuid, public.card_category) to app_user;

-- L'ancienne version accordait la pièce sans aucun parcours.
drop function public.claim_reconditioned_part(uuid, public.card_category);

create function public.claim_reconditioned_part(p_user_id uuid, p_category public.card_category, p_run uuid)
returns jsonb
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare
  v_run      public.workshop_runs%rowtype;
  v_today    date := (now() at time zone 'Europe/Paris')::date;
  v_min      interval;
  v_template uuid;
  v_card     uuid;
begin
  perform private.assert_caller(p_user_id);
  if p_category not in ('moteur', 'boite', 'pneus') then
    raise exception 'invalid_reconditioning_category';
  end if;

  perform 1 from public.profiles where id = p_user_id for update;
  if not found then raise exception 'profile_not_found'; end if;

  select * into v_run from public.workshop_runs
   where user_id = p_user_id and category = p_category and run_id = p_run
   for update;
  if not found then raise exception 'workshop_run_not_found'; end if;

  -- 3 s par étape (6, 5 et 4 étapes) : en dessous, les mini-jeux n'ont pas été joués.
  v_min := case p_category when 'moteur' then interval '18 seconds'
                           when 'boite'  then interval '15 seconds'
                           else               interval '12 seconds' end;
  if now() < v_run.started_at + v_min then raise exception 'workshop_too_fast'; end if;

  if exists (
    select 1 from public.user_cards uc
    join public.card_templates ct on ct.id = uc.template_id
    where uc.owner_id = p_user_id and ct.category = p_category
      and not uc.is_destroyed
      and (p_category <> 'pneus' or coalesce(uc.tire_wear, 0) > 0)
  ) then
    raise exception 'reconditioning_not_needed';
  end if;

  if v_run.last_reward_day >= v_today then raise exception 'reconditioning_daily_limit'; end if;

  if p_category = 'pneus' then
    select id into v_template from public.card_templates
    where category = 'pneus' and tire_type = 'route' and is_active
    order by random() limit 1;
  else
    select id into v_template from public.card_templates
    where category = p_category and rarity = 'commune' and is_active
      and (restricted_to_username is null or restricted_to_username = (
        select lower(username) from public.profiles where id = p_user_id
      ))
    order by random() limit 1;
  end if;
  if v_template is null then raise exception 'catalog_empty'; end if;

  insert into public.user_cards(owner_id, template_id, tire_wear, source, warranty_duels, warranty_used)
  values (p_user_id, v_template,
          case when p_category = 'pneus' then 100 end,
          'reconditioned', 0, 0)
  returning id into v_card;

  update public.workshop_runs set run_id = null, last_reward_day = v_today
   where user_id = p_user_id and category = p_category;

  return jsonb_build_object('card_id', v_card, 'category', p_category, 'template_id', v_template);
end $$;
revoke all on function public.claim_reconditioned_part(uuid, public.card_category, uuid) from public;
grant execute on function public.claim_reconditioned_part(uuid, public.card_category, uuid) to app_user;

-- ---------- 2 bis. Benne : 0 kg pour un moteur ou une boîte reconditionnés -----
create function private.recycle_card_weight(
  p_category public.card_category, p_weight_kg numeric, p_source text
) returns numeric
language sql immutable as $$
  select case
    when p_category = 'pneus' then 4::numeric
    when p_category in ('moteur', 'boite') and p_source is distinct from 'reconditioned' then coalesce(p_weight_kg, 0)
    else 0::numeric
  end
$$;
comment on function private.recycle_card_weight(public.card_category, numeric, text) is
  'Poids en kg d''une carte dans la benne : poids réel (moteur/boîte), 0 si reconditionnée, 4 kg (pneus).';

create or replace function public.recycle_bin_add(p_user uuid, p_card uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_card   public.user_cards%rowtype;
  v_cat    public.card_category;
  v_weight numeric;
begin
  perform private.assert_caller(p_user);

  select * into v_card
    from public.user_cards
   where id = p_card and owner_id = p_user
   for update;
  if not found then raise exception 'card_not_owned' using errcode = '42501'; end if;

  select category, weight_kg into v_cat, v_weight
    from public.card_templates where id = v_card.template_id;
  if v_cat not in ('moteur', 'boite', 'pneus') then raise exception 'card_not_recyclable'; end if;

  if v_card.is_listed then raise exception 'already_listed'; end if;
  if v_card.in_recycle_bin then raise exception 'card_already_in_recycle_bin'; end if;

  -- Une carte déposée quitte immédiatement les configurations.
  perform private.detach_card(p_card);
  update public.user_cards set in_recycle_bin = true where id = p_card;

  -- Conserve le défi quotidien historique « recycler une carte ».
  perform private.touch_progress(p_user, 'recycle_bonus');

  return jsonb_build_object(
    'card_id', p_card,
    'category', v_cat,
    'weight_kg', private.recycle_card_weight(v_cat, v_weight, v_card.source)
  );
end $$;

create or replace function public.recycle_bin_process(p_user uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_card   record;
  v_id     uuid;
  v_ids    uuid[] := array[]::uuid[];
  v_count  integer := 0;
  v_weight numeric := 0;
  v_cubes  integer;
begin
  perform private.assert_caller(p_user);

  for v_card in
    select uc.id, uc.source, t.category, t.weight_kg
      from public.user_cards uc
      join public.card_templates t on t.id = uc.template_id
     where uc.owner_id = p_user and uc.in_recycle_bin
     for update of uc
  loop
    v_ids := array_append(v_ids, v_card.id);
    v_count := v_count + 1;
    v_weight := v_weight + private.recycle_card_weight(v_card.category, v_card.weight_kg, v_card.source);
  end loop;

  if v_count = 0 then raise exception 'recycle_bin_empty'; end if;

  v_cubes := floor(v_weight / 10)::integer;
  if v_cubes < 1 then raise exception 'recycle_bin_too_light'; end if;

  foreach v_id in array v_ids loop
    perform private.detach_card(v_id);
  end loop;
  delete from public.user_cards where id = any(v_ids);

  perform private.adjust_scrap_cubes(p_user, v_cubes, 'recycle_bin');

  return jsonb_build_object('cards', v_count, 'weight_kg', v_weight, 'cubes', v_cubes);
end $$;

drop function private.recycle_card_weight(public.card_category, numeric);

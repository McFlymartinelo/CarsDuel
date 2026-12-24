-- =============================================================================
-- Modération : administrateurs, suspensions, journal, blocage et signalements.
-- Les fonctions private.admin_* ne sont appelables que par le serveur (app_user
-- n'a aucun droit sur ce schéma) et revérifient l'administrateur à chaque appel.
-- Chaque action et sa ligne de journal partagent la même transaction.
-- =============================================================================

create table public.admins (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.suspensions (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  until      timestamptz,                       -- null = sans limite
  reason     text not null check (char_length(reason) between 3 and 300),
  created_at timestamptz not null default now()
);

create table public.admin_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid references public.profiles (id) on delete set null,
  admin_name  text not null,
  target_id   uuid references public.profiles (id) on delete set null,
  target_name text not null,
  action      text not null check (action in ('suspend', 'unsuspend', 'rename', 'coins', 'report', 'admin_grant', 'admin_revoke')),
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index idx_admin_log_recent on public.admin_log (created_at desc);
create index idx_admin_log_target on public.admin_log (target_id, created_at desc);

create table public.player_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index idx_player_blocks_blocked on public.player_blocks (blocked_id);

create table public.player_reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid references public.profiles (id) on delete set null,
  target_id       uuid not null references public.profiles (id) on delete cascade,
  target_username text not null,                -- pseudo au moment du signalement
  reason          text not null check (reason in ('pseudo', 'triche', 'harcelement', 'autre')),
  details         text not null default '' check (char_length(details) <= 500),
  status          text not null default 'open' check (status in ('open', 'handled', 'dismissed')),
  created_at      timestamptz not null default now(),
  closed_at       timestamptz
);
create unique index uq_player_reports_open on public.player_reports (reporter_id, target_id) where status = 'open';
create index idx_player_reports_status on public.player_reports (status, created_at);
create index idx_player_reports_target on public.player_reports (target_id, created_at desc);
create index idx_player_reports_reporter on public.player_reports (reporter_id, created_at desc);

-- Seule sa propre liste de blocage est lisible par un joueur. Le reste : aucun droit.
alter table public.admins         enable row level security;
alter table public.suspensions    enable row level security;
alter table public.admin_log      enable row level security;
alter table public.player_blocks  enable row level security;
alter table public.player_reports enable row level security;
grant select on public.player_blocks to app_user;
create policy player_blocks_select_own on public.player_blocks for select to app_user
  using (blocker_id = (select public.current_uid()));

-- ---------- Contact entre joueurs --------------------------------------------

-- Même erreur pour un blocage (dans les deux sens) et une suspension :
-- on n'apprend pas à un joueur qui l'a bloqué.
create or replace function private.assert_can_contact(p_from uuid, p_to uuid) returns void
language plpgsql as $$
begin
  if exists (
    select 1 from public.player_blocks
     where (blocker_id = p_from and blocked_id = p_to) or (blocker_id = p_to and blocked_id = p_from)
  ) or exists (
    select 1 from public.suspensions where user_id = p_to and (until is null or until > now())
  ) then
    raise exception 'player_unavailable';
  end if;
end $$;

create or replace function private.guard_duel_contact() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.assert_can_contact(new.challenger_id, new.target_id);
  return new;
end $$;
create trigger trg_guard_duel_contact before insert on public.duel_challenges
  for each row execute function private.guard_duel_contact();

create or replace function private.guard_trade_contact() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.assert_can_contact(new.proposer_id, new.recipient_id);
  return new;
end $$;
create trigger trg_guard_trade_contact before insert on public.trade_offers
  for each row execute function private.guard_trade_contact();

-- Annule les demandes en attente d'un joueur, avec un autre joueur ou avec tous (p_other null).
create or replace function private.cancel_pending_contacts(p_user uuid, p_other uuid) returns void
language plpgsql as $$
begin
  update public.duel_challenges set status = 'cancelled', resolved_at = now()
   where status = 'pending'
     and ((challenger_id = p_user and (p_other is null or target_id = p_other))
       or (target_id = p_user and (p_other is null or challenger_id = p_other)));
  update public.trade_offers set status = 'cancelled', resolved_at = now()
   where status = 'pending'
     and ((proposer_id = p_user and (p_other is null or recipient_id = p_other))
       or (recipient_id = p_user and (p_other is null or proposer_id = p_other)));
end $$;

create or replace function private.player_by_name(p_username text) returns public.profiles
language plpgsql as $$
declare v public.profiles%rowtype;
begin
  select * into v from public.profiles where lower(username) = lower(btrim(coalesce(p_username, '')));
  if not found then raise exception 'user_not_found'; end if;
  return v;
end $$;

create or replace function public.block_player(p_user uuid, p_username text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_target public.profiles%rowtype;
begin
  perform private.assert_caller(p_user);
  v_target := private.player_by_name(p_username);
  if v_target.id = p_user then raise exception 'cannot_target_self'; end if;
  if (select count(*) from public.player_blocks where blocker_id = p_user) >= 200 then
    raise exception 'too_many_blocks';
  end if;
  insert into public.player_blocks (blocker_id, blocked_id) values (p_user, v_target.id) on conflict do nothing;
  perform private.cancel_pending_contacts(p_user, v_target.id);
  return v_target.username;
end $$;

create or replace function public.unblock_player(p_user uuid, p_blocked uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.assert_caller(p_user);
  delete from public.player_blocks where blocker_id = p_user and blocked_id = p_blocked;
end $$;

create or replace function public.report_player(p_user uuid, p_username text, p_reason text, p_details text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_target public.profiles%rowtype;
begin
  perform private.assert_caller(p_user);
  v_target := private.player_by_name(p_username);
  if v_target.id = p_user then raise exception 'cannot_target_self'; end if;
  if p_reason is null or p_reason not in ('pseudo', 'triche', 'harcelement', 'autre')
     or char_length(coalesce(p_details, '')) > 500 then
    raise exception 'invalid_report';
  end if;
  if exists (select 1 from public.player_reports
              where reporter_id = p_user and target_id = v_target.id and status = 'open') then
    raise exception 'report_pending';
  end if;
  if (select count(*) from public.player_reports
       where reporter_id = p_user and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'too_many_reports';
  end if;
  delete from public.player_reports where status <> 'open' and closed_at < now() - interval '1 year';
  insert into public.player_reports (reporter_id, target_id, target_username, reason, details)
  values (p_user, v_target.id, v_target.username, p_reason, btrim(coalesce(p_details, '')));
  return v_target.username;
end $$;

grant execute on function public.block_player(uuid, text)                to app_user;
grant execute on function public.unblock_player(uuid, uuid)              to app_user;
grant execute on function public.report_player(uuid, text, text, text)   to app_user;

-- ---------- Actions d'administration ------------------------------------------

create or replace function private.assert_admin(p_admin uuid) returns void
language plpgsql as $$
begin
  if p_admin is null or not exists (
    select 1 from public.admins a
     where a.user_id = p_admin
       and not exists (select 1 from public.suspensions s
                        where s.user_id = a.user_id and (s.until is null or s.until > now()))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create or replace function private.admin_write_log(p_admin uuid, p_target uuid, p_action text, p_details jsonb) returns void
language plpgsql as $$
begin
  delete from public.admin_log where created_at < now() - interval '1 year';
  insert into public.admin_log (admin_id, admin_name, target_id, target_name, action, details)
  select p_admin, coalesce((select username from public.profiles where id = p_admin), 'serveur'), t.id, t.username, p_action, p_details
    from public.profiles t where t.id = p_target;
  if not found then raise exception 'profile_not_found'; end if;
end $$;

create or replace function private.admin_suspend(p_admin uuid, p_target uuid, p_days integer, p_reason text) returns void
language plpgsql as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_until timestamptz := case when p_days is null then null else now() + make_interval(days => p_days) end;
  r record;
begin
  perform private.assert_admin(p_admin);
  if char_length(v_reason) not between 3 and 300 then raise exception 'reason_required'; end if;
  if p_days is not null and p_days not between 1 and 365 then raise exception 'invalid_number'; end if;
  if exists (select 1 from public.admins where user_id = p_target) then raise exception 'admin_protected'; end if;
  perform private.admin_write_log(p_admin, p_target, 'suspend',
    jsonb_build_object('until', v_until, 'reason', v_reason));

  insert into public.suspensions (user_id, until, reason) values (p_target, v_until, v_reason)
  on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, created_at = now();
  delete from public.sessions where user_id = p_target;
  perform private.cancel_pending_contacts(p_target, null);

  -- Ses annonces sont retirées et les mises en attente rendues, dans les deux sens.
  for r in select id, card_id from public.marketplace_listings
            where seller_id = p_target and status = 'active' order by id for update loop
    perform private.refund_pending_offers(r.id);
    update public.user_cards set is_listed = false where id = r.card_id;
    update public.marketplace_listings set status = 'cancelled', closed_at = now() where id = r.id;
  end loop;
  for r in select id, amount from public.marketplace_offers
            where buyer_id = p_target and status = 'pending' order by id for update loop
    perform private.adjust_coins(p_target, r.amount, 'offer_refund', r.id);
    update public.marketplace_offers set status = 'refunded', resolved_at = now() where id = r.id;
  end loop;
end $$;

create or replace function private.admin_unsuspend(p_admin uuid, p_target uuid) returns void
language plpgsql as $$
begin
  perform private.assert_admin(p_admin);
  delete from public.suspensions where user_id = p_target;
  if not found then raise exception 'not_suspended'; end if;
  perform private.admin_write_log(p_admin, p_target, 'unsuspend', '{}'::jsonb);
end $$;

-- Le format du pseudo est validé par le serveur ; l'unicité par l'index existant.
create or replace function private.admin_rename(p_admin uuid, p_target uuid, p_username text, p_reason text) returns void
language plpgsql as $$
declare v_old text; v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.assert_admin(p_admin);
  if char_length(v_reason) not between 3 and 300 then raise exception 'reason_required'; end if;
  select username into v_old from public.profiles where id = p_target for update;
  if not found then raise exception 'profile_not_found'; end if;
  if v_old = p_username then raise exception 'username_unchanged'; end if;
  perform private.admin_write_log(p_admin, p_target, 'rename',
    jsonb_build_object('from', v_old, 'to', p_username, 'reason', v_reason));
  update public.profiles set username = p_username where id = p_target;
end $$;

create or replace function private.admin_adjust_coins(p_admin uuid, p_target uuid, p_amount integer, p_reason text) returns integer
language plpgsql as $$
declare v_reason text := btrim(coalesce(p_reason, '')); v_coins integer;
begin
  perform private.assert_admin(p_admin);
  if char_length(v_reason) not between 3 and 300 then raise exception 'reason_required'; end if;
  if p_amount is null or p_amount = 0 or p_amount not between -1000000 and 1000000 then raise exception 'invalid_amount'; end if;
  perform private.adjust_coins(p_target, p_amount, 'admin');
  select coins into v_coins from public.profiles where id = p_target;
  perform private.admin_write_log(p_admin, p_target, 'coins',
    jsonb_build_object('amount', p_amount, 'balance', v_coins, 'reason', v_reason));
  return v_coins;
end $$;

create or replace function private.admin_close_report(p_admin uuid, p_report uuid, p_status text) returns void
language plpgsql as $$
declare v_target uuid;
begin
  perform private.assert_admin(p_admin);
  if p_status is null or p_status not in ('handled', 'dismissed') then raise exception 'invalid_report'; end if;
  update public.player_reports set status = p_status, closed_at = now()
   where id = p_report and status = 'open' returning target_id into v_target;
  if not found then raise exception 'report_closed'; end if;
  perform private.admin_write_log(p_admin, v_target, 'report', jsonb_build_object('report', p_report, 'status', p_status));
end $$;

-- ---------- Joueur suspendu : ni adversaire, ni classement, ni prime ----------

CREATE OR REPLACE FUNCTION private.pick_opponent(p_attacker uuid)
 RETURNS TABLE(deck_id uuid, owner_id uuid, e_power integer, e_weight numeric, g_weight numeric, g_shift integer, t_gum numeric, t_type tire_type)
 LANGUAGE plpgsql
AS $function$
declare
  c_sample constant integer := 80;
  v_pivot uuid := gen_random_uuid();
begin
  return query
  with sample as (
    (
      select d.id as deck_id, d.owner_id,
             te.power_hp as e_power, te.weight_kg as e_weight,
             tg.weight_kg as g_weight, tg.shift_time_ms as g_shift,
             ct.tire_wear as t_gum, tt.tire_type as t_type
        from public.user_decks d
        join public.user_cards ce on ce.id = d.engine_card_id  join public.card_templates te on te.id = ce.template_id
        join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
        join public.user_cards ct on ct.id = d.tire_card_id    join public.card_templates tt on tt.id = ct.template_id
       where d.id >= v_pivot
         and d.owner_id <> p_attacker
         and not exists (select 1 from public.suspensions su where su.user_id = d.owner_id and (su.until is null or su.until > now()))
         and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
         and not ce.is_listed and not cg.is_listed and not ct.is_listed
       order by d.id
       limit c_sample
    )
    union all
    (
      select d.id, d.owner_id,
             te.power_hp, te.weight_kg,
             tg.weight_kg, tg.shift_time_ms,
             ct.tire_wear, tt.tire_type
        from public.user_decks d
        join public.user_cards ce on ce.id = d.engine_card_id  join public.card_templates te on te.id = ce.template_id
        join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
        join public.user_cards ct on ct.id = d.tire_card_id    join public.card_templates tt on tt.id = ct.template_id
       where d.id < v_pivot
         and d.owner_id <> p_attacker
         and not exists (select 1 from public.suspensions su where su.user_id = d.owner_id and (su.until is null or su.until > now()))
         and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
         and not ce.is_listed and not cg.is_listed and not ct.is_listed
       order by d.id
       limit c_sample
    )
  )
  select s.deck_id, s.owner_id, s.e_power, s.e_weight, s.g_weight, s.g_shift, s.t_gum, s.t_type
    from sample s
   order by random()
   limit 1;
  if found then return; end if;

  return query
  select d.id, d.owner_id, te.power_hp, te.weight_kg, tg.weight_kg, tg.shift_time_ms, ct.tire_wear, tt.tire_type
    from public.user_decks d
    join public.user_cards ce on ce.id = d.engine_card_id  join public.card_templates te on te.id = ce.template_id
    join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
    join public.user_cards ct on ct.id = d.tire_card_id    join public.card_templates tt on tt.id = ct.template_id
   where d.id >= v_pivot
     and d.owner_id <> p_attacker
         and not exists (select 1 from public.suspensions su where su.user_id = d.owner_id and (su.until is null or su.until > now()))
     and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
     and not ce.is_listed and not cg.is_listed and not ct.is_listed
   order by d.id
   limit 1;
  if found then return; end if;

  return query
  select d.id, d.owner_id, te.power_hp, te.weight_kg, tg.weight_kg, tg.shift_time_ms, ct.tire_wear, tt.tire_type
    from public.user_decks d
    join public.user_cards ce on ce.id = d.engine_card_id  join public.card_templates te on te.id = ce.template_id
    join public.user_cards cg on cg.id = d.gearbox_card_id join public.card_templates tg on tg.id = cg.template_id
    join public.user_cards ct on ct.id = d.tire_card_id    join public.card_templates tt on tt.id = ct.template_id
   where d.id < v_pivot
     and d.owner_id <> p_attacker
         and not exists (select 1 from public.suspensions su where su.user_id = d.owner_id and (su.until is null or su.until > now()))
     and not ce.is_destroyed and not cg.is_destroyed and not ct.is_destroyed
     and not ce.is_listed and not cg.is_listed and not ct.is_listed
   order by d.id
   limit 1;
end $function$;

CREATE OR REPLACE FUNCTION public.settle_leaderboard_rewards()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_from timestamptz;
  v_paid integer := 0;
  v_row record;
begin
  perform pg_advisory_xact_lock(hashtext('carsduel_leaderboard_rewards'));

  select value into v_from from public.app_meta where key = 'leaderboard_rewards_from';
  if v_from is null then
    v_from := now();
  end if;

  drop table if exists pg_temp.due_periods;
  drop table if exists pg_temp.due_payouts;

  create temp table due_periods on commit drop as
  select kind, period_start, period_end
    from (
      select 'weekly'::text as kind,
             gs at time zone 'Europe/Paris' as period_start,
             (gs + interval '1 week') at time zone 'Europe/Paris' as period_end
        from generate_series(
          date_trunc('week', v_from at time zone 'Europe/Paris'),
          date_trunc('week', now() at time zone 'Europe/Paris'),
          interval '1 week'
        ) gs
      union all
      select 'monthly'::text,
             gs at time zone 'Europe/Paris',
             (gs + interval '1 month') at time zone 'Europe/Paris'
        from generate_series(
          date_trunc('month', v_from at time zone 'Europe/Paris'),
          date_trunc('month', now() at time zone 'Europe/Paris'),
          interval '1 month'
        ) gs
    ) periods
   where period_end <= now()
     and period_end > v_from
     and not exists (
       select 1 from public.leaderboard_settlements s
        where s.period = periods.kind and s.period_start = periods.period_start
     );

  -- Le coefficient de rang se lit sur l'XP du mois calendaire où la période
  -- se termine (le dernier instant de la période, pour éviter le mois suivant).
  create temp table due_payouts on commit drop as
  select d.kind, d.period_start, q.user_id, q.xp, q.rnk, q.players, q.coins
    from due_periods d
    join lateral (
      select s.user_id, s.xp, s.rnk, s.players,
             public.leaderboard_prize(d.kind, s.rnk::integer, s.players::integer, m.month_xp) as coins
        from (
          select e.user_id,
                 sum(e.amount)::bigint as xp,
                 rank() over (order by sum(e.amount) desc) as rnk,
                 count(*) over () as players
            from public.xp_events e
           where e.created_at >= d.period_start
             and e.created_at < d.period_end
             and not exists (select 1 from public.suspensions su where su.user_id = e.user_id and (su.until is null or su.until > now()))
           group by e.user_id
        ) s
        join lateral (
          select coalesce(sum(e.amount), 0)::bigint as month_xp
            from public.xp_events e
           where e.user_id = s.user_id
             and e.created_at >= date_trunc('month', (d.period_end - interval '1 second') at time zone 'Europe/Paris') at time zone 'Europe/Paris'
             and e.created_at <  (date_trunc('month', (d.period_end - interval '1 second') at time zone 'Europe/Paris') + interval '1 month') at time zone 'Europe/Paris'
        ) m on true
    ) q on true
   where q.coins > 0;

  -- Même ordre de verrou que les duels (id croissant), même si plusieurs périodes sont dues.
  for v_row in
    select * from due_payouts order by user_id, period_start, kind
  loop
    insert into public.leaderboard_payouts (period, period_start, user_id, rank, xp, coins)
    values (v_row.kind, v_row.period_start, v_row.user_id, v_row.rnk::integer, v_row.xp, v_row.coins);
    perform private.adjust_coins(
      v_row.user_id,
      v_row.coins,
      case when v_row.kind = 'weekly' then 'leaderboard_weekly' else 'leaderboard_monthly' end,
      null);
    v_paid := v_paid + 1;
  end loop;

  insert into public.leaderboard_settlements (period, period_start, period_end, player_count, paid_coins)
  select d.kind, d.period_start, d.period_end,
         coalesce(max(p.players), 0)::integer,
         coalesce(sum(p.coins), 0)::integer
    from due_periods d
    left join due_payouts p on p.kind = d.kind and p.period_start = d.period_start
   group by d.kind, d.period_start, d.period_end;

  return v_paid;
end $function$;

create or replace view public.leaderboard_weekly as
 WITH bounds AS (
         SELECT (date_trunc('week'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) AT TIME ZONE 'Europe/Paris'::text) AS period_start,
            ((date_trunc('week'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) + '7 days'::interval) AT TIME ZONE 'Europe/Paris'::text) AS period_end
        ), month_bounds AS (
         SELECT (date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) AT TIME ZONE 'Europe/Paris'::text) AS month_start,
            ((date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) + '1 mon'::interval) AT TIME ZONE 'Europe/Paris'::text) AS month_end
        ), scored AS (
         SELECT p.id AS user_id,
            p.username,
            sum(e.amount) AS xp,
            b.period_start,
            b.period_end
           FROM bounds b
             JOIN xp_events e ON e.created_at >= b.period_start AND e.created_at < b.period_end
             JOIN profiles p ON p.id = e.user_id
          WHERE not exists (select 1 from public.suspensions su where su.user_id = p.id and (su.until is null or su.until > now()))
          GROUP BY p.id, p.username, b.period_start, b.period_end
        ), month_xp AS (
         SELECT e.user_id,
            sum(e.amount) AS xp
           FROM month_bounds b
             JOIN xp_events e ON e.created_at >= b.month_start AND e.created_at < b.month_end
          GROUP BY e.user_id
        ), ranked AS (
         SELECT s.user_id,
            s.username,
            s.xp,
            s.period_start,
            s.period_end,
            rank() OVER (ORDER BY s.xp DESC) AS rank,
            count(*) OVER () AS player_count,
            COALESCE(m.xp, 0::bigint) AS month_xp
           FROM scored s
             LEFT JOIN month_xp m ON m.user_id = s.user_id
        )
 SELECT user_id,
    username,
    xp,
    rank,
    period_start,
    period_end,
    player_count,
    leaderboard_prize('weekly'::text, rank::integer, player_count::integer, month_xp) AS prize
   FROM ranked;

create or replace view public.leaderboard_monthly as
 WITH bounds AS (
         SELECT (date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) AT TIME ZONE 'Europe/Paris'::text) AS period_start,
            ((date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) + '1 mon'::interval) AT TIME ZONE 'Europe/Paris'::text) AS period_end
        ), month_bounds AS (
         SELECT (date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) AT TIME ZONE 'Europe/Paris'::text) AS month_start,
            ((date_trunc('month'::text, (now() AT TIME ZONE 'Europe/Paris'::text)) + '1 mon'::interval) AT TIME ZONE 'Europe/Paris'::text) AS month_end
        ), scored AS (
         SELECT p.id AS user_id,
            p.username,
            sum(e.amount) AS xp,
            b.period_start,
            b.period_end
           FROM bounds b
             JOIN xp_events e ON e.created_at >= b.period_start AND e.created_at < b.period_end
             JOIN profiles p ON p.id = e.user_id
          WHERE not exists (select 1 from public.suspensions su where su.user_id = p.id and (su.until is null or su.until > now()))
          GROUP BY p.id, p.username, b.period_start, b.period_end
        ), month_xp AS (
         SELECT e.user_id,
            sum(e.amount) AS xp
           FROM month_bounds b
             JOIN xp_events e ON e.created_at >= b.month_start AND e.created_at < b.month_end
          GROUP BY e.user_id
        ), ranked AS (
         SELECT s.user_id,
            s.username,
            s.xp,
            s.period_start,
            s.period_end,
            rank() OVER (ORDER BY s.xp DESC) AS rank,
            count(*) OVER () AS player_count,
            COALESCE(m.xp, 0::bigint) AS month_xp
           FROM scored s
             LEFT JOIN month_xp m ON m.user_id = s.user_id
        )
 SELECT user_id,
    username,
    xp,
    rank,
    period_start,
    period_end,
    player_count,
    leaderboard_prize('monthly'::text, rank::integer, player_count::integer, month_xp) AS prize
   FROM ranked;

-- ---------- Échanges : refus dès la recherche du joueur ------------------------

CREATE OR REPLACE FUNCTION public.trade_partner(p_viewer uuid, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_target public.profiles%rowtype;
  v_cards  jsonb;
begin
  perform private.assert_caller(p_viewer);

  select * into v_target
    from public.profiles
   where lower(username) = lower(btrim(p_username))
   limit 1;
  if not found then return null; end if;
  perform private.assert_can_contact(p_viewer, v_target.id);

  select coalesce(jsonb_agg(
           (to_jsonb(uc) || jsonb_build_object('card_templates', to_jsonb(t) - 'manufacturers'))
           order by uc.acquired_at desc
         ), '[]'::jsonb)
    into v_cards
    from public.user_cards uc
    join public.card_templates t on t.id = uc.template_id
   where uc.owner_id = v_target.id
     and not uc.is_destroyed
     and not coalesce(uc.in_recycle_bin, false)
     and t.restricted_to_username is null;

  return jsonb_build_object(
    'user', jsonb_build_object('id', v_target.id, 'username', v_target.username),
    'cards', v_cards
  );
end $function$;

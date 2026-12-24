-- =============================================================================
-- 20261224-01 : durcissement avant ouverture au public
-- Retrait du pack F1 privé, garantie boutique, mises remboursées, limites
-- d'échange, codes e-mail, abonnements push, configuration de départ.
-- =============================================================================

-- ---------- Retrait du pack F1 privé ------------------------------------------

drop trigger if exists trg_grant_restricted_cards on public.profiles;
drop function if exists private.grant_restricted_cards_on_profile();
drop function if exists private.grant_restricted_cards(uuid);

do $$
declare v_card uuid;
begin
  for v_card in
    select uc.id from public.user_cards uc join public.card_templates t on t.id = uc.template_id
     where t.code in ('F116', 'B51')
  loop
    perform private.detach_card(v_card);
    delete from public.user_cards where id = v_card;
  end loop;
end $$;
delete from public.card_templates where code in ('F116', 'B51');

-- ---------- Aucune marque côté joueur -----------------------------------------

-- Les descriptions des moteurs et boîtes citent les modèles réels et ne sont
-- jamais affichées ; elles restent dans db/catalog comme notes de travail.
update public.card_templates set description = null where category in ('moteur', 'boite');
update public.card_templates
   set name = '1.9 Turbo Diesel Injecteurs-Pompes Ibérique 160'
 where code = 'M25C';

CREATE OR REPLACE FUNCTION public.collector_collection(p_user_id uuid, p_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_target_id uuid;
  v_username text;
  v_cards jsonb;
begin
  perform private.assert_caller(p_user_id);

  select p.id, p.username
    into v_target_id, v_username
    from public.profiles p
   where lower(p.username) = lower(btrim(p_username));

  if v_target_id is null then
    raise exception 'user_not_found';
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('card_templates', to_jsonb(t) - 'manufacturers')
             order by t.category, t.code nulls last, t.name
           ),
           '[]'::jsonb
         )
    into v_cards
    from public.card_templates t
   where exists (
           select 1
             from public.collector_obtained co
            where co.owner_id = v_target_id
              and co.template_id = t.id
         )
     and private.can_use_template(t.restricted_to_username, p_user_id);

  return jsonb_build_object('username', v_username, 'cards', v_cards);
end $function$
;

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
end $function$
;

-- ---------- Garantie des cartes achetées en boutique --------------------------

CREATE OR REPLACE FUNCTION public.buy_shop_item(p_buyer_id uuid, p_catalog_id uuid, p_quantity integer)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_max_quantity constant integer := 999;
  v_item  public.shop_catalog%rowtype;
  v_total bigint;
  v_cards uuid[] := '{}';
begin
  perform private.assert_caller(p_buyer_id);
  if p_quantity is null or p_quantity < 1 or p_quantity > c_max_quantity then
    raise exception 'invalid_quantity';
  end if;

  select * into v_item from public.shop_catalog where id = p_catalog_id and is_active for update;
  if not found then raise exception 'item_not_found' using errcode = 'P0002'; end if;
  if v_item.stock is not null and v_item.stock < p_quantity then
    raise exception 'insufficient_stock';
  end if;
  if not exists (
    select 1 from public.card_templates
     where id = v_item.template_id
       and private.can_use_template(restricted_to_username, p_buyer_id)
  ) then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;

  v_total := v_item.price::bigint * p_quantity;
  if v_total > 2147483647 then raise exception 'invalid_quantity'; end if;

  perform private.adjust_coins(p_buyer_id, (-v_total)::integer, 'shop_purchase', v_item.id);
  if v_item.stock is not null then
    update public.shop_catalog set stock = stock - p_quantity where id = v_item.id;
  end if;

  with created as (
    insert into public.user_cards (owner_id, template_id, tire_wear, source, warranty_duels)
    select p_buyer_id, t.id, case when t.category = 'pneus' then 100 end, 'shop', coalesce(t.garantie, 0)
      from public.card_templates t
      cross join generate_series(1, p_quantity)
     where t.id = v_item.template_id
    returning id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into v_cards from created;

  return v_cards;
end $function$
;

-- Cartes vendues sans garantie depuis l'achat en lot (20261105000006).
update public.user_cards uc
   set warranty_duels = t.garantie
  from public.card_templates t
 where t.id = uc.template_id
   and uc.source = 'shop'
   and uc.warranty_duels = 0
   and t.garantie > 0;

-- ---------- Compte supprimé : rembourser les offres reçues --------------------

-- Les annonces du vendeur partent en cascade : les mises en séquestre doivent
-- revenir aux acheteurs avant.
create or replace function private.refund_offers_before_user_delete() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_listing uuid;
begin
  for v_listing in
    select id from public.marketplace_listings
     where seller_id = old.id and status = 'active' order by id for update
  loop
    perform private.refund_pending_offers(v_listing);
  end loop;
  return old;
end $$;

drop trigger if exists trg_refund_offers_before_user_delete on public.users;
create trigger trg_refund_offers_before_user_delete
  before delete on public.users
  for each row execute function private.refund_offers_before_user_delete();

-- ---------- Échanges : plafonds -----------------------------------------------

-- Ventes et échanges directs conclus entre deux joueurs sur 24 h glissantes.
create or replace function private.pair_exchange_count(p_a uuid, p_b uuid) returns integer
language sql stable set search_path = public, pg_temp as $$
  select ((select count(*) from public.marketplace_listings
            where status = 'sold' and closed_at >= now() - interval '24 hours'
              and ((seller_id = p_a and buyer_id = p_b) or (seller_id = p_b and buyer_id = p_a)))
        + (select count(*) from public.trade_offers
            where status = 'accepted' and resolved_at >= now() - interval '24 hours'
              and ((proposer_id = p_a and recipient_id = p_b) or (proposer_id = p_b and recipient_id = p_a)))
         )::integer
$$;

CREATE OR REPLACE FUNCTION public.create_trade_offer(p_proposer_id uuid, p_recipient_id uuid, p_proposer_card_ids uuid[], p_recipient_card_ids uuid[], p_coins integer DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_pending_pair  constant integer := 3;   -- propositions en attente vers un même joueur
  c_pending_total constant integer := 20;  -- propositions en attente au total
  c_daily_pair    constant integer := 10;  -- envois vers un même joueur sur 24 h, même annulés
  v_p      uuid[] := coalesce(p_proposer_card_ids, '{}'::uuid[]);
  v_r      uuid[] := coalesce(p_recipient_card_ids, '{}'::uuid[]);
  v_coins  integer := coalesce(p_coins, 0);
  v_id     uuid;
begin
  perform private.assert_caller(p_proposer_id);

  if p_recipient_id is null or not exists (select 1 from public.profiles where id = p_recipient_id) then
    raise exception 'profile_not_found';
  end if;
  if p_proposer_id = p_recipient_id then
    raise exception 'cannot_trade_self';
  end if;
  if v_coins < 0 then
    raise exception 'invalid_amount';
  end if;
  if v_p && v_r then
    raise exception 'invalid_trade_cards';
  end if;

  perform private.validate_trade_side(p_proposer_id, v_p);
  perform private.validate_trade_side(p_recipient_id, v_r);

  if cardinality(v_p) + cardinality(v_r) = 0 and v_coins = 0 then
    raise exception 'empty_trade';
  end if;

  -- Anti-harcèlement. Le verrou sérialise les envois simultanés d'un même joueur.
  perform pg_advisory_xact_lock(hashtext('carsduel_trade_send'), hashtext(p_proposer_id::text));
  if (select count(*) from public.trade_offers
       where proposer_id = p_proposer_id and recipient_id = p_recipient_id
         and status = 'pending' and expires_at > now()) >= c_pending_pair
     or (select count(*) from public.trade_offers
          where proposer_id = p_proposer_id and status = 'pending' and expires_at > now()) >= c_pending_total
     or (select count(*) from public.trade_offers
          where proposer_id = p_proposer_id and recipient_id = p_recipient_id
            and created_at > now() - interval '24 hours') >= c_daily_pair then
    raise exception 'too_many_trades';
  end if;

  insert into public.trade_offers (proposer_id, recipient_id, proposer_coins, item_count)
  values (p_proposer_id, p_recipient_id, v_coins, cardinality(v_p) + cardinality(v_r))
  returning id into v_id;

  insert into public.trade_offer_items (trade_id, side, card_id)
  select v_id, 'proposer', unnest(v_p);
  insert into public.trade_offer_items (trade_id, side, card_id)
  select v_id, 'recipient', unnest(v_r);

  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.respond_trade_offer(p_user_id uuid, p_trade_id uuid, p_accept boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c_tax      constant integer := 10;
  v_t        public.trade_offers%rowtype;
  v_p        public.profiles%rowtype;
  v_r        public.profiles%rowtype;
  v_card     record;
  v_listing  record;
  v_missing  boolean := false;
begin
  perform private.assert_caller(p_user_id);

  select * into v_t from public.trade_offers where id = p_trade_id for update;
  if not found then raise exception 'trade_not_found'; end if;
  if v_t.recipient_id <> p_user_id then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_t.status <> 'pending' then raise exception 'trade_not_pending'; end if;

  if v_t.expires_at <= now() then
    update public.trade_offers
       set status = 'expired', resolved_at = now()
     where id = v_t.id;
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  if not p_accept then
    update public.trade_offers
       set status = 'declined', resolved_at = now()
     where id = v_t.id;
    return jsonb_build_object('ok', true, 'accepted', false);
  end if;

  -- Annonces actives des cartes échangées d'abord (même ordre que l'achat
  -- marketplace : annonce -> profils -> cartes), pour éviter un interblocage
  -- avec un achat simultané.
  perform 1
     from public.marketplace_listings l
    where l.status = 'active'
      and l.card_id in (select card_id from public.trade_offer_items where trade_id = v_t.id)
    order by l.id
    for update;

  -- Ordre de verrouillage constant : profils (par id), cartes (par id).
  perform 1
     from public.profiles
    where id in (v_t.proposer_id, v_t.recipient_id)
    order by id
    for update;
  select * into v_p from public.profiles where id = v_t.proposer_id;
  select * into v_r from public.profiles where id = v_t.recipient_id;

  -- Même plafond que les ventes, compteur commun : profils déjà verrouillés.
  if private.pair_exchange_count(v_t.proposer_id, v_t.recipient_id) >= 3 then
    raise exception 'trade_limit';
  end if;

  if (select count(*) from public.trade_offer_items where trade_id = v_t.id) <> v_t.item_count then
    v_missing := true;
  end if;

  for v_card in
    select uc.id, uc.owner_id, uc.is_destroyed,
           coalesce(uc.in_recycle_bin, false) as in_bin,
           i.side
      from public.trade_offer_items i
      join public.user_cards uc on uc.id = i.card_id
     where i.trade_id = v_t.id
     order by uc.id
     for update of uc
  loop
    if v_card.is_destroyed or v_card.in_bin then
      v_missing := true;
    end if;
    if v_card.side = 'proposer' and v_card.owner_id <> v_t.proposer_id then
      v_missing := true;
    end if;
    if v_card.side = 'recipient' and v_card.owner_id <> v_t.recipient_id then
      v_missing := true;
    end if;
  end loop;

  if v_missing then
    update public.trade_offers
       set status = 'failed', resolved_at = now()
     where id = v_t.id;
    return jsonb_build_object('ok', false, 'reason', 'cards_unavailable');
  end if;

  -- Chaque partie doit pouvoir payer sa taxe ; l'initiateur paie en plus les
  -- pièces qu'il a promises.
  if v_p.coins < v_t.proposer_coins + c_tax or v_r.coins < c_tax then
    update public.trade_offers
       set status = 'failed', resolved_at = now()
     where id = v_t.id;
    return jsonb_build_object('ok', false, 'reason', 'insufficient_funds');
  end if;

  if v_t.proposer_coins > 0 then
    perform private.adjust_coins(v_t.proposer_id, -v_t.proposer_coins, 'trade_offer', v_t.id);
    perform private.adjust_coins(v_t.recipient_id, v_t.proposer_coins, 'trade_offer', v_t.id);
  end if;
  perform private.adjust_coins(v_t.proposer_id, -c_tax, 'trade_tax', v_t.id);
  perform private.adjust_coins(v_t.recipient_id, -c_tax, 'trade_tax', v_t.id);

  for v_card in
    select card_id, side
      from public.trade_offer_items
     where trade_id = v_t.id
     order by card_id
  loop
    perform private.detach_card(v_card.card_id);

    -- Si la carte était en vente, l'annonce est clôturée proprement (les offres
    -- en attente sont remboursées) avant le changement de propriétaire.
    for v_listing in
      select id from public.marketplace_listings
       where card_id = v_card.card_id and status = 'active'
       order by id
       for update
    loop
      perform private.refund_pending_offers(v_listing.id);
      update public.marketplace_listings
         set status = 'cancelled', closed_at = now()
       where id = v_listing.id;
    end loop;

    update public.user_cards
       set owner_id = case when v_card.side = 'proposer' then v_t.recipient_id else v_t.proposer_id end,
           is_listed = false
     where id = v_card.card_id;
  end loop;

  update public.trade_offers
     set status = 'accepted', resolved_at = now(), updated_at = now()
   where id = v_t.id;

  return jsonb_build_object(
    'ok', true,
    'accepted', true,
    'tax', c_tax,
    'coins_offered', v_t.proposer_coins
  );
end $function$
;

CREATE OR REPLACE FUNCTION private.settle_sale(p_listing marketplace_listings, p_buyer uuid, p_price integer, p_prepaid boolean, p_except_offer uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
declare
  c_trade_cap constant integer := 3;
  v_net  integer := floor(p_price * 0.90)::integer;
  v_tax  integer := p_price - floor(p_price * 0.90)::integer;
  v_pair integer;
begin
  perform 1 from public.profiles where id in (p_listing.seller_id, p_buyer) order by id for update;

  v_pair := private.pair_exchange_count(p_listing.seller_id, p_buyer);
  if v_pair >= c_trade_cap then raise exception 'trade_limit'; end if;

  if not p_prepaid then
    perform private.adjust_coins(p_buyer, -p_price, 'market_purchase', p_listing.id);
  end if;
  perform private.adjust_coins(p_listing.seller_id, v_net, 'market_sale', p_listing.id);

  update public.user_cards set owner_id = p_buyer, is_listed = false where id = p_listing.card_id;
  update public.marketplace_listings
     set status = 'sold', buyer_id = p_buyer, sold_price = p_price,
         tax_amount = v_tax, seller_net = v_net, closed_at = now()
   where id = p_listing.id;
  perform private.refund_pending_offers(p_listing.id, p_except_offer);

  return jsonb_build_object('listing_id', p_listing.id, 'card_id', p_listing.card_id,
                            'price', p_price, 'tax', v_tax, 'seller_net', v_net);
end $function$
;

-- ---------- Notifications push ------------------------------------------------

CREATE OR REPLACE FUNCTION public.upsert_push_subscription(p_user_id uuid, p_endpoint text, p_p256dh text, p_auth text, p_user_agent text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  perform private.assert_caller(p_user_id);
  if coalesce(btrim(p_endpoint), '') = ''
     or coalesce(btrim(p_p256dh), '') = ''
     or coalesce(btrim(p_auth), '') = '' then
    raise exception 'invalid_subscription';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (p_user_id, btrim(p_endpoint), btrim(p_p256dh), btrim(p_auth), left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();

  -- 10 appareils par joueur : les plus anciens sont remplacés.
  delete from public.push_subscriptions
   where endpoint in (
     select endpoint from public.push_subscriptions
      where user_id = p_user_id
      order by (endpoint = btrim(p_endpoint)) desc, updated_at desc
      offset 10);
end $function$
;

-- ---------- Codes e-mail : mot de passe oublié et changement d'adresse --------

alter table public.email_otps drop constraint if exists email_otps_purpose_check;
alter table public.email_otps add constraint email_otps_purpose_check
  check (purpose in ('register', 'login', 'reset', 'email_change'));
comment on column public.auth_attempts.kind is
  'login_ip | login_fail_email | login_fail_pair | signup_ip | otp_send_ip | otp_send_email | otp_verify_ip | password_check';

-- ---------- Kit de départ : configuration montée ------------------------------

CREATE OR REPLACE FUNCTION private.grant_starter_kit(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
declare
  v_id    uuid;
  v_email text;
  i       integer;
  v_engine  uuid;
  v_gearbox uuid;
  v_tire    uuid;
begin
  select lower(email) into v_email from public.users where id = p_user;
  if v_email is null
     or (select count(*) from public.users where lower(email) = v_email) <> 1 then
    return;
  end if;

  for i in 1..2 loop
    select id into v_id from public.card_templates
     where category = 'moteur' and rarity = 'commune' and is_active order by random() limit 1;
    if v_id is not null then perform private.grant_card(p_user, v_id, 'starter'); end if;
  end loop;

  for i in 1..2 loop
    select id into v_id from public.card_templates
     where category = 'boite' and rarity = 'commune' and is_active order by random() limit 1;
    if v_id is not null then perform private.grant_card(p_user, v_id, 'starter'); end if;
  end loop;

  for i in 1..5 loop
    perform private.grant_card(p_user, private.draw_bonus_template(), 'starter');
  end loop;

  for i in 1..5 loop
    select id into v_id from public.card_templates
     where category = 'pneus' and is_active order by random() limit 1;
    if v_id is not null then perform private.grant_card(p_user, v_id, 'starter'); end if;
  end loop;
  -- Première configuration montée d'office : le joueur peut rouler tout de suite.
  if not exists (select 1 from public.user_decks where owner_id = p_user) then
    select uc.id into v_engine from public.user_cards uc join public.card_templates t on t.id = uc.template_id
     where uc.owner_id = p_user and uc.source = 'starter' and t.category = 'moteur'
     order by t.power_hp desc nulls last, uc.id limit 1;
    select uc.id into v_gearbox from public.user_cards uc join public.card_templates t on t.id = uc.template_id
     where uc.owner_id = p_user and uc.source = 'starter' and t.category = 'boite'
     order by t.shift_time_ms nulls last, uc.id limit 1;
    select uc.id into v_tire from public.user_cards uc join public.card_templates t on t.id = uc.template_id
     where uc.owner_id = p_user and uc.source = 'starter' and t.category = 'pneus'
     order by uc.id limit 1;
    if v_engine is not null and v_gearbox is not null and v_tire is not null then
      insert into public.user_decks (owner_id, engine_card_id, gearbox_card_id, tire_card_id)
      values (p_user, v_engine, v_gearbox, v_tire);
    end if;
  end if;
end $function$
;

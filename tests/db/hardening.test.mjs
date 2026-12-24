import assert from "node:assert/strict";
import { before, test } from "node:test";
import { asUser, createPlayer, ensureTemplates, expectError, giveCard, withAdmin } from "./helpers.mjs";

before(async () => {
  await withAdmin(ensureTemplates);
});

const propose = (from, to, cards) =>
  asUser(from, (c) =>
    c.query("select public.create_trade_offer($1::uuid, $2::uuid, $3::uuid[], '{}'::uuid[], 0) as id", [from, to, cards]),
  ).then((r) => r.rows[0].id);

test("boutique : la carte achetée porte la garantie de son modèle", async () => {
  const fx = await withAdmin(async (c) => {
    const buyer = await createPlayer(c, 100_000);
    const { rows } = await c.query(
      `select s.id, t.garantie from shop_catalog s join card_templates t on t.id = s.template_id
        where s.is_active and t.garantie > 0 and (s.stock is null or s.stock > 2) and s.price < 30000 limit 1`,
    );
    return { buyer, item: rows[0] };
  });
  assert.ok(fx.item, "un article garanti est en vente");
  const { rows } = await asUser(fx.buyer, (c) =>
    c.query("select public.buy_shop_item($1::uuid, $2::uuid, 2) as ids", [fx.buyer, fx.item.id]));
  await withAdmin(async (c) => {
    const cards = await c.query("select warranty_duels from user_cards where id = any($1::uuid[])", [rows[0].ids]);
    assert.deepEqual(cards.rows.map((r) => r.warranty_duels), [fx.item.garantie, fx.item.garantie]);
  });
});

test("compte vendeur supprimé : l'acheteur récupère sa mise", async () => {
  const fx = await withAdmin(async (c) => {
    const seller = await createPlayer(c);
    const buyer = await createPlayer(c, 500);
    return { seller, buyer, card: await giveCard(c, seller, "t_eng") };
  });
  const listing = (await asUser(fx.seller, (c) =>
    c.query("select public.create_listing($1::uuid, $2::uuid, null, true) as id", [fx.seller, fx.card]))).rows[0].id;
  await asUser(fx.buyer, (c) => c.query("select public.make_offer($1::uuid, $2::uuid, 400)", [fx.buyer, listing]));
  await withAdmin(async (c) => {
    const coins = async () => (await c.query("select coins from profiles where id = $1", [fx.buyer])).rows[0].coins;
    assert.equal(await coins(), 100);
    await c.query("delete from users where id = $1", [fx.seller]);
    assert.equal(await coins(), 500);
  });
});

test("échanges : 3 propositions en attente au plus vers un même joueur", async () => {
  const fx = await withAdmin(async (c) => {
    const from = await createPlayer(c, 100);
    return { from, to: await createPlayer(c, 100), card: await giveCard(c, from, "t_eng") };
  });
  for (let i = 0; i < 3; i++) await propose(fx.from, fx.to, [fx.card]);
  await expectError(
    fx.from,
    (c) => c.query("select public.create_trade_offer($1::uuid, $2::uuid, $3::uuid[], '{}'::uuid[], 0)", [fx.from, fx.to, [fx.card]]),
    "too_many_trades",
  );
});

test("échanges : 4e échange conclu en 24 h entre les mêmes joueurs refusé", async () => {
  const fx = await withAdmin(async (c) => {
    const from = await createPlayer(c, 200);
    const cards = [];
    for (let i = 0; i < 4; i++) cards.push(await giveCard(c, from, "t_eng"));
    return { from, to: await createPlayer(c, 200), cards };
  });
  const accept = (c, id) => c.query("select public.respond_trade_offer($1::uuid, $2::uuid, true) as r", [fx.to, id]);
  for (let i = 0; i < 3; i++) {
    const id = await propose(fx.from, fx.to, [fx.cards[i]]);
    assert.equal((await asUser(fx.to, (c) => accept(c, id))).rows[0].r.accepted, true);
  }
  const last = await propose(fx.from, fx.to, [fx.cards[3]]);
  await expectError(fx.to, (c) => accept(c, last), "trade_limit");
});

test("push : 10 appareils au plus, le dernier ajouté est conservé", async () => {
  const user = await withAdmin((c) => createPlayer(c));
  for (let i = 0; i < 12; i++) {
    await asUser(user, (c) =>
      c.query("select public.upsert_push_subscription($1::uuid, $2, 'k', 'a', null)", [user, `https://fcm.googleapis.com/${user}/${i}`]));
  }
  await withAdmin(async (c) => {
    const { rows } = await c.query("select endpoint from push_subscriptions where user_id = $1", [user]);
    assert.equal(rows.length, 10);
    assert.ok(rows.some((r) => r.endpoint.endsWith("/11")));
  });
});

test("collection et échanges : la réponse des Configs Constructeur n'est pas exposée", async () => {
  const fx = await withAdmin(async (c) => {
    const viewer = await createPlayer(c);
    const target = await createPlayer(c);
    await giveCard(c, target, "t_eng");
    const { rows } = await c.query("select username from profiles where id = $1", [target]);
    return { viewer, username: rows[0].username };
  });
  for (const fn of ["collector_collection", "trade_partner"]) {
    const { rows } = await asUser(fx.viewer, (c) => c.query(`select public.${fn}($1::uuid, $2::text) as r`, [fx.viewer, fx.username]));
    assert.equal(rows[0].r.cards.length, 1);
    assert.equal("manufacturers" in rows[0].r.cards[0].card_templates, false);
  }
});

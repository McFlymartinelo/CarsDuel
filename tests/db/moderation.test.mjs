import assert from "node:assert/strict";
import { before, test } from "node:test";
import { asUser, createPlayer, ensureTemplates, expectError, giveCard, makeDeck, withAdmin } from "./helpers.mjs";

before(async () => {
  await withAdmin(ensureTemplates);
});

const nameOf = async (c, id) => (await c.query("select username from profiles where id = $1", [id])).rows[0].username;
const coinsOf = async (c, id) => (await c.query("select coins from profiles where id = $1", [id])).rows[0].coins;

async function setup(coins = 0) {
  return withAdmin(async (c) => {
    const admin = await createPlayer(c);
    await c.query("insert into admins (user_id) values ($1)", [admin]);
    const a = await createPlayer(c, coins);
    const b = await createPlayer(c, coins);
    return { admin, a, b, aName: await nameOf(c, a), bName: await nameOf(c, b) };
  });
}
const propose = (from, name) => (c) => c.query("select public.propose_duel($1::uuid, $2::text)", [from, name]);
const trade = (from, to, cards) => (c) =>
  c.query("select public.create_trade_offer($1::uuid, $2::uuid, $3::uuid[], '{}'::uuid[], 0) as id", [from, to, cards]);
const block = (from, name) => asUser(from, (c) => c.query("select public.block_player($1::uuid, $2::text)", [from, name]));
const report = (from, name, reason = "triche") => (c) =>
  c.query("select public.report_player($1::uuid, $2::text, $3::text, 'détail')", [from, name, reason]);

test("blocage : annule les demandes en attente et interdit duels et échanges dans les deux sens", async () => {
  const fx = await setup(100);
  const card = await withAdmin((c) => giveCard(c, fx.a, "t_eng"));
  await asUser(fx.a, propose(fx.a, fx.bName));
  await asUser(fx.a, trade(fx.a, fx.b, [card]));
  await block(fx.b, fx.aName.toUpperCase());

  await withAdmin(async (c) => {
    const duels = await c.query("select status from duel_challenges where challenger_id = $1", [fx.a]);
    const trades = await c.query("select status from trade_offers where proposer_id = $1", [fx.a]);
    assert.deepEqual([duels.rows[0].status, trades.rows[0].status], ["cancelled", "cancelled"]);
  });
  await expectError(fx.a, propose(fx.a, fx.bName), "player_unavailable");
  await expectError(fx.b, propose(fx.b, fx.aName), "player_unavailable");
  await expectError(fx.a, trade(fx.a, fx.b, [card]), "player_unavailable");
  await expectError(fx.a, (c) => c.query("select public.trade_partner($1::uuid, $2::text)", [fx.a, fx.bName]), "player_unavailable");

  // Le joueur bloqué ne peut pas découvrir qui l'a bloqué.
  const seen = await asUser(fx.a, (c) => c.query("select * from player_blocks"));
  assert.equal(seen.rowCount, 0);

  await asUser(fx.b, (c) => c.query("select public.unblock_player($1::uuid, $2::uuid)", [fx.b, fx.a]));
  await asUser(fx.a, propose(fx.a, fx.bName));
});

test("blocage et signalement : au nom d'un autre ou contre soi-même, refusé", async () => {
  const fx = await setup();
  await expectError(fx.a, (c) => c.query("select public.block_player($1::uuid, $2::text)", [fx.b, fx.aName]), "forbidden");
  await expectError(fx.a, (c) => c.query("select public.block_player($1::uuid, $2::text)", [fx.a, fx.aName]), "cannot_target_self");
  await expectError(fx.a, report(fx.b, fx.aName), "forbidden");
  await expectError(fx.a, report(fx.a, fx.aName), "cannot_target_self");
  await expectError(fx.a, report(fx.a, fx.bName, "n'importe"), "invalid_report");
});

test("signalement : un seul ouvert par joueur visé, 10 par jour", async () => {
  const fx = await setup();
  await asUser(fx.a, report(fx.a, fx.bName));
  await expectError(fx.a, report(fx.a, fx.bName), "report_pending");
  const others = await withAdmin(async (c) => {
    const names = [];
    for (let i = 0; i < 10; i++) names.push(await nameOf(c, await createPlayer(c)));
    return names;
  });
  for (const name of others.slice(0, 9)) await asUser(fx.a, report(fx.a, name));
  await expectError(fx.a, report(fx.a, others[9]), "too_many_reports");
});

test("un joueur n'a accès ni aux tables ni aux actions d'administration", async () => {
  const fx = await setup();
  for (const table of ["admins", "suspensions", "admin_log", "player_reports"]) {
    await expectError(fx.admin, (c) => c.query(`select * from ${table}`), "permission denied");
  }
  await expectError(fx.a, (c) => c.query("insert into player_blocks values ($1, $2)", [fx.b, fx.a]), "permission denied");
  await expectError(
    fx.admin,
    (c) => c.query("select private.admin_adjust_coins($1, $2, 5, 'motif')", [fx.admin, fx.a]),
    "permission denied",
  );
});

test("les actions admin exigent un administrateur non suspendu et un motif, sans rien journaliser sinon", async () => {
  const fx = await setup(100);
  await withAdmin(async (c) => {
    const calls = [
      ["select private.admin_suspend($1, $2, 1, 'motif')", [fx.a, fx.b]],
      ["select private.admin_unsuspend($1, $2)", [fx.a, fx.b]],
      ["select private.admin_rename($1, $2, 'NouveauNom', 'motif')", [fx.a, fx.b]],
      ["select private.admin_adjust_coins($1, $2, 5, 'motif')", [fx.a, fx.b]],
      ["select private.admin_close_report($1, $2, 'handled')", [fx.a, fx.b]],
      ["select private.admin_adjust_coins($1, $2, 5, 'motif')", [null, fx.b]],
    ];
    for (const [sql, args] of calls) await assert.rejects(c.query(sql, args), /forbidden/);
    await assert.rejects(c.query("select private.admin_adjust_coins($1, $2, 5, ' ')", [fx.admin, fx.b]), /reason_required/);
    await assert.rejects(c.query("select private.admin_adjust_coins($1, $2, -101, 'motif')", [fx.admin, fx.b]), /insufficient_funds/);
    await assert.rejects(c.query("select private.admin_suspend($1, $1, 1, 'motif')", [fx.admin]), /admin_protected/);
    assert.equal(await coinsOf(c, fx.b), 100);
    assert.equal((await c.query("select 1 from admin_log where target_id = any($1)", [[fx.a, fx.b, fx.admin]])).rowCount, 0);
    await c.query("insert into suspensions (user_id, reason) values ($1, 'test')", [fx.admin]);
    await assert.rejects(c.query("select private.admin_adjust_coins($1, $2, 5, 'motif')", [fx.admin, fx.b]), /forbidden/);
  });
});

test("pièces, pseudo et signalement : appliqués et journalisés", async () => {
  const fx = await setup(100);
  await asUser(fx.a, report(fx.a, fx.bName));
  await withAdmin(async (c) => {
    await c.query("select private.admin_adjust_coins($1, $2, -40, 'gain triché')", [fx.admin, fx.b]);
    assert.equal(await coinsOf(c, fx.b), 60);
    const tx = await c.query("select amount, reason from coin_transactions where user_id = $1", [fx.b]);
    assert.deepEqual(tx.rows, [{ amount: -40, reason: "admin" }]);
    const renamed = `n${fx.bName}`.slice(0, 24);
    await c.query("select private.admin_rename($1, $2, $3, 'pseudo choquant')", [fx.admin, fx.b, renamed]);
    assert.equal(await nameOf(c, fx.b), renamed);
    await assert.rejects(c.query("select private.admin_rename($1, $2, $3, 'motif')", [fx.admin, fx.b, fx.aName]), /username/);
    const { rows } = await c.query("select id from player_reports where target_id = $1", [fx.b]);
    await c.query("select private.admin_close_report($1, $2, 'handled')", [fx.admin, rows[0].id]);
    await assert.rejects(c.query("select private.admin_close_report($1, $2, 'handled')", [fx.admin, rows[0].id]), /report_closed/);
    const log = await c.query("select action from admin_log where target_id = $1 order by id", [fx.b]);
    assert.deepEqual(log.rows.map((r) => r.action), ["coins", "rename", "report"]);
  });
});

test("suspension : sessions fermées, annonces retirées, mises rendues, joueur hors jeu", async () => {
  const fx = await setup(1000);
  const { aCard, bCard } = await withAdmin(async (c) => {
    await c.query("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 day')", [`h-${fx.a}`, fx.a]);
    await c.query("insert into xp_events (user_id, amount, source) values ($1, 500000, 'attack'), ($2, 400000, 'attack')", [fx.a, fx.b]);
    return { aCard: await giveCard(c, fx.a, "t_eng"), bCard: await giveCard(c, fx.b, "t_eng") };
  });
  const list = (who, card) =>
    asUser(who, (c) => c.query("select public.create_listing($1::uuid, $2::uuid, null, true) as id", [who, card])).then((r) => r.rows[0].id);
  const offer = (who, listing) => asUser(who, (c) => c.query("select public.make_offer($1::uuid, $2::uuid, 300)", [who, listing]));
  await offer(fx.b, await list(fx.a, aCard));
  await offer(fx.a, await list(fx.b, bCard));
  await asUser(fx.b, propose(fx.b, fx.aName));

  await withAdmin(async (c) => {
    assert.deepEqual([await coinsOf(c, fx.a), await coinsOf(c, fx.b)], [700, 700]);
    await c.query("select private.admin_suspend($1, $2, 7, 'comptes multiples')", [fx.admin, fx.a]);
    assert.deepEqual([await coinsOf(c, fx.a), await coinsOf(c, fx.b)], [1000, 1000]);
    assert.equal((await c.query("select 1 from sessions where user_id = $1", [fx.a])).rowCount, 0);
    assert.equal((await c.query("select 1 from marketplace_listings where seller_id = $1 and status = 'active'", [fx.a])).rowCount, 0);
    assert.equal((await c.query("select is_listed from user_cards where id = $1", [aCard])).rows[0].is_listed, false);
    assert.equal((await c.query("select 1 from duel_challenges where target_id = $1 and status = 'pending'", [fx.a])).rowCount, 0);
    for (const view of ["leaderboard_weekly", "leaderboard_monthly"]) {
      const { rows } = await c.query(`select user_id, rank from ${view} where user_id = any($1)`, [[fx.a, fx.b]]);
      assert.deepEqual(rows.map((r) => r.user_id), [fx.b]);
    }
  });
  await expectError(fx.b, propose(fx.b, fx.aName), "player_unavailable");

  await withAdmin(async (c) => {
    await c.query("select private.admin_unsuspend($1, $2)", [fx.admin, fx.a]);
    const { rows } = await c.query("select 1 from leaderboard_weekly where user_id = $1", [fx.a]);
    assert.equal(rows.length, 1);
    await c.query("delete from xp_events where user_id = any($1)", [[fx.a, fx.b]]);
  });
  await asUser(fx.b, propose(fx.b, fx.aName));
});

test("adversaire au hasard : jamais un joueur suspendu, à nouveau possible après la fin", async () => {
  const fx = await setup();
  await withAdmin(async (c) => {
    await makeDeck(c, fx.b, "t_eng");
    await c.query("begin");
    await c.query("delete from user_decks where owner_id <> $1", [fx.b]);
    const pick = async () => (await c.query("select owner_id from private.pick_opponent($1)", [fx.a])).rows.map((r) => r.owner_id);
    assert.deepEqual(await pick(), [fx.b]);
    await c.query("insert into suspensions (user_id, until, reason) values ($1, now() + interval '1 day', 'test')", [fx.b]);
    assert.deepEqual(await pick(), []);
    await c.query("update suspensions set until = now() - interval '1 minute' where user_id = $1", [fx.b]);
    assert.deepEqual(await pick(), [fx.b]);
    await c.query("rollback");
  });
});

test("prime de classement : versée au suivant, pas au joueur suspendu", async () => {
  const fx = await setup();
  await withAdmin(async (c) => {
    await c.query("begin");
    await c.query("delete from xp_events");
    await c.query("delete from leaderboard_payouts");
    await c.query("delete from leaderboard_settlements");
    await c.query("update app_meta set value = now() - interval '8 days' where key = 'leaderboard_rewards_from'");
    const week = "(date_trunc('week', now() at time zone 'Europe/Paris') - interval '2 days') at time zone 'Europe/Paris'";
    await c.query(`insert into xp_events (user_id, amount, source, created_at) values ($1, 900, 'attack', ${week}), ($2, 500, 'attack', ${week})`, [fx.a, fx.b]);
    await c.query("insert into suspensions (user_id, reason) values ($1, 'test')", [fx.a]);
    await c.query("select public.settle_leaderboard_rewards()");
    const { rows } = await c.query("select distinct user_id from leaderboard_payouts");
    assert.deepEqual(rows.map((r) => r.user_id), [fx.b]);
    await c.query("rollback");
  });
});

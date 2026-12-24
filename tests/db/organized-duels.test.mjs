import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  asUser,
  createPlayer,
  ensureTemplates,
  expectError,
  makeDeck,
  neutralizeWeather,
  withAdmin,
} from "./helpers.mjs";

before(async () => {
  await withAdmin(async (c) => {
    await neutralizeWeather(c);
    await ensureTemplates(c);
  });
});

async function usernameOf(id) {
  return (await withAdmin((c) => c.query("select username from profiles where id = $1", [id]))).rows[0].username;
}

async function propose(challenger, username) {
  const { rows } = await asUser(challenger, (c) =>
    c.query("select public.propose_duel($1::uuid, $2::text) as r", [challenger, username]));
  return rows[0].r;
}

async function challengeRow(id) {
  return (await withAdmin((c) => c.query(
    "select id, challenger_id, target_id, status, resolved_at from duel_challenges where id = $1",
    [id],
  ))).rows[0];
}

test("propose_duel crée une demande pending et refuse une seconde demande entre les mêmes joueurs", async () => {
  const fx = await withAdmin(async (c) => {
    const challenger = await createPlayer(c);
    const target = await createPlayer(c);
    return { challenger, target };
  });
  const username = await usernameOf(fx.target);

  const created = await propose(fx.challenger, username);
  assert.ok(created.challenge_id);

  const row = await challengeRow(created.challenge_id);
  assert.equal(row.challenger_id, fx.challenger);
  assert.equal(row.target_id, fx.target);
  assert.equal(row.status, "pending");
  assert.equal(row.resolved_at, null);

  await expectError(
    fx.challenger,
    (c) => c.query("select public.propose_duel($1::uuid, $2::text)", [fx.challenger, username]),
    "challenge_pending",
  );
});

test("decline_duel passe la demande à declined", async () => {
  const fx = await withAdmin(async (c) => {
    const challenger = await createPlayer(c);
    const target = await createPlayer(c);
    return { challenger, target };
  });
  const created = await propose(fx.challenger, await usernameOf(fx.target));
  await asUser(fx.target, (c) =>
    c.query("select public.decline_duel($1::uuid, $2::uuid)", [fx.target, created.challenge_id]));

  const row = await challengeRow(created.challenge_id);
  assert.equal(row.status, "declined");
  assert.ok(row.resolved_at);
});

test("cancel_duel passe la demande à cancelled", async () => {
  const fx = await withAdmin(async (c) => {
    const challenger = await createPlayer(c);
    const target = await createPlayer(c);
    return { challenger, target };
  });
  const created = await propose(fx.challenger, await usernameOf(fx.target));
  await asUser(fx.challenger, (c) =>
    c.query("select public.cancel_duel($1::uuid, $2::uuid)", [fx.challenger, created.challenge_id]));

  const row = await challengeRow(created.challenge_id);
  assert.equal(row.status, "cancelled");
  assert.ok(row.resolved_at);
});

test("un autre joueur ne peut pas accepter une demande", async () => {
  const fx = await withAdmin(async (c) => {
    const challenger = await createPlayer(c);
    const target = await createPlayer(c);
    const outsider = await createPlayer(c);
    return { challenger, target, outsider };
  });
  const created = await propose(fx.challenger, await usernameOf(fx.target));

  await expectError(
    fx.outsider,
    (c) => c.query("select public.accept_duel($1::uuid, $2::uuid)", [fx.outsider, created.challenge_id]),
    "challenge_not_found",
  );
});

test("accept_duel enregistre un duel arrangé et verse les récompenses du duel", async () => {
  const fx = await withAdmin(async (c) => {
    const attacker = await createPlayer(c);
    const defender = await createPlayer(c);
    await makeDeck(c, attacker, "t_eng");
    await makeDeck(c, defender, "t_eng");
    return { attacker, defender };
  });
  const created = await propose(fx.attacker, await usernameOf(fx.defender));

  const outcome = (await asUser(fx.defender, (c) =>
    c.query("select public.accept_duel($1::uuid, $2::uuid) as r", [fx.defender, created.challenge_id]))).rows[0].r;
  assert.equal(outcome.forfeit, false);

  const duel = (await withAdmin((c) => c.query(
    "select * from duels_history where id = $1",
    [outcome.duel_id],
  ))).rows[0];
  assert.equal(duel.snapshot.arranged, true);
  assert.equal(duel.snapshot.forfeit, false);
  assert.equal(duel.attacker_id, fx.attacker);
  assert.equal(duel.defender_id, fx.defender);

  const after = await withAdmin(async (c) => {
    const coins = (await c.query(
      "select id, coins from profiles where id = any($1::uuid[])",
      [[fx.attacker, fx.defender]],
    )).rows;
    return new Map(coins.map((r) => [r.id, Number(r.coins)]));
  });
  assert.equal(after.get(fx.attacker), Number(duel.attacker_coins));
  assert.equal(after.get(fx.defender), Number(duel.defender_coins));
});

test("accept_duel crédite aussi les victoires du demandeur", async () => {
  const fx = await withAdmin(async (c) => {
    const attacker = await createPlayer(c);
    const defender = await createPlayer(c);
    const deck = await makeDeck(c, attacker, "t_eng_far");
    await makeDeck(c, defender, "t_eng");
    return { attacker, defender, deck };
  });
  const created = await propose(fx.attacker, await usernameOf(fx.defender));
  const outcome = (await asUser(fx.defender, (c) =>
    c.query("select public.accept_duel($1::uuid, $2::uuid) as r", [fx.defender, created.challenge_id]))).rows[0].r;
  assert.equal(outcome.result, "attacker_win");
  await withAdmin(async (c) => {
    for (const id of [fx.deck.engine, fx.deck.gearbox]) {
      const row = (await c.query("select runs_count, wins_count from user_cards where id = $1", [id])).rows[0];
      assert.equal(row.runs_count, 1);
      assert.equal(row.wins_count, 1);
    }
  });
});

async function accept(target, challengeId) {
  return (await asUser(target, (c) =>
    c.query("select public.accept_duel($1::uuid, $2::uuid) as r", [target, challengeId]))).rows[0].r;
}

async function balance(id) {
  const { rows } = await withAdmin((c) => c.query("select coins, xp_total from profiles where id = $1", [id]));
  return { coins: Number(rows[0].coins), xp: Number(rows[0].xp_total) };
}

test("forfait : la demande est close sans duel ni gain, même répétée", async () => {
  const fx = await withAdmin(async (c) => {
    const attacker = await createPlayer(c);
    const defender = await createPlayer(c);
    await makeDeck(c, defender, "t_eng");
    return { attacker, defender };
  });
  const username = await usernameOf(fx.defender);
  for (let i = 0; i < 3; i++) {
    const created = await propose(fx.attacker, username);
    const outcome = await accept(fx.defender, created.challenge_id);
    assert.equal(outcome.forfeit, true);
    assert.equal(outcome.coins, 0);
    assert.equal((await challengeRow(created.challenge_id)).status, "cancelled");
  }
  assert.deepEqual(await balance(fx.attacker), { coins: 0, xp: 0 });
  assert.deepEqual(await balance(fx.defender), { coins: 0, xp: 0 });
  const { rows } = await withAdmin((c) => c.query("select count(*)::int as n from duels_history where defender_id = $1", [fx.defender]));
  assert.equal(rows[0].n, 0);
});

test("plafond par paire : le 6e duel du jour se court sans gain, dans les deux sens", async () => {
  const fx = await withAdmin(async (c) => {
    const a = await createPlayer(c);
    const b = await createPlayer(c);
    await makeDeck(c, a, "t_eng_far");
    await makeDeck(c, b, "t_eng");
    return { a, b };
  });
  const names = { a: await usernameOf(fx.a), b: await usernameOf(fx.b) };
  for (let i = 0; i < 5; i++) {
    const outcome = await accept(fx.b, (await propose(fx.a, names.b)).challenge_id);
    assert.equal(outcome.capped, false);
    assert.ok(outcome.coins > 0);
  }
  const before = [await balance(fx.a), await balance(fx.b)];
  const sixth = await accept(fx.a, (await propose(fx.b, names.a)).challenge_id);
  assert.equal(sixth.forfeit, false);
  assert.equal(sixth.capped, true);
  assert.equal(sixth.coins, 0);
  assert.deepEqual([await balance(fx.a), await balance(fx.b)], before);

  // Le lendemain, les gains reprennent.
  await withAdmin((c) => c.query("update duels_history set created_at = created_at - interval '1 day' where $1 in (attacker_id, defender_id)", [fx.a]));
  assert.equal((await accept(fx.b, (await propose(fx.a, names.b)).challenge_id)).capped, false);
});

test("plafond quotidien : 20 duels organisés récompensés, l'adversaire garde ses gains", async () => {
  const fx = await withAdmin(async (c) => {
    const hub = await createPlayer(c);
    await makeDeck(c, hub, "t_eng");
    const others = [];
    for (let i = 0; i < 5; i++) {
      const id = await createPlayer(c);
      await makeDeck(c, id, "t_eng_far");
      others.push(id);
    }
    return { hub, others };
  });
  const hubName = await usernameOf(fx.hub);
  for (const other of fx.others.slice(0, 4)) for (let i = 0; i < 5; i++) {
    assert.equal((await accept(fx.hub, (await propose(other, hubName)).challenge_id)).capped, false);
  }
  const outcome = await accept(fx.hub, (await propose(fx.others[4], hubName)).challenge_id);
  assert.equal(outcome.capped, true);
  assert.equal(outcome.coins, 0);
  assert.equal((await balance(fx.others[4])).coins, 10);
});

test("propose_duel : deux demandes simultanées croisées n'en créent qu'une", async () => {
  for (let i = 0; i < 10; i++) {
    const [a, b] = await withAdmin(async (c) => [await createPlayer(c), await createPlayer(c)]);
    const [nameA, nameB] = [await usernameOf(a), await usernameOf(b)];
    const results = await Promise.allSettled([propose(a, nameB), propose(b, nameA)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(results.find((r) => r.status === "rejected").reason.message, /challenge_pending/);
  }
});

test("match nul : scores identiques, 5 pièces et 5 XP chacun, aucune victoire comptée", async () => {
  const fx = await withAdmin(async (c) => {
    const attacker = await createPlayer(c);
    const defender = await createPlayer(c);
    const deck = await makeDeck(c, attacker, "t_eng");
    await makeDeck(c, defender, "t_eng");
    return { attacker, defender, deck };
  });
  const outcome = await accept(fx.defender, (await propose(fx.attacker, await usernameOf(fx.defender))).challenge_id);
  assert.equal(outcome.result, "draw");
  assert.equal(outcome.attacker_sp, outcome.defender_sp);
  assert.deepEqual(await balance(fx.attacker), { coins: 5, xp: 5 });
  assert.deepEqual(await balance(fx.defender), { coins: 5, xp: 5 });
  const wins = await withAdmin((c) => c.query("select wins_count from user_cards where id = $1", [fx.deck.engine]));
  assert.equal(wins.rows[0].wins_count, 0);
  const { rows } = await asUser(fx.defender, (c) => c.query("select public.my_notifications($1) as r", [fx.defender]));
  assert.ok(JSON.stringify(rows[0].r).includes("duel_draw"));
  assert.ok(!JSON.stringify(rows[0].r).includes("duel_won"));
});

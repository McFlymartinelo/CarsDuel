import assert from "node:assert/strict";
import { before, test } from "node:test";
import { asUser, createPlayer, ensureTemplates, expectError, giveCard, withAdmin } from "./helpers.mjs";

before(() => withAdmin((c) => ensureTemplates(c)));

const player = () => withAdmin((c) => createPlayer(c));
const start = async (id, category) => (await asUser(id, (c) =>
  c.query("select public.start_reconditioning($1, $2) as r", [id, category]))).rows[0].r;
const claimSql = (id, category, run) => (c) =>
  c.query("select public.claim_reconditioned_part($1, $2, $3) as r", [id, category, run]);
const claim = async (id, category, run) => (await asUser(id, claimSql(id, category, run))).rows[0].r;
const age = (id, seconds) => withAdmin((c) =>
  c.query("update workshop_runs set started_at = now() - make_interval(secs => $2) where user_id = $1", [id, seconds]));
const drop = (id) => withAdmin((c) => c.query("delete from user_cards where owner_id = $1", [id]));

test("atelier : aucune récompense sans parcours, ni avec celui d'un autre", async () => {
  const [a, b] = [await player(), await player()];
  await expectError(a, claimSql(a, "moteur", null), "workshop_run_not_found");
  const other = await start(b, "moteur");
  await age(b, 60);
  await expectError(a, claimSql(a, "moteur", other), "workshop_run_not_found");
  await expectError(b, claimSql(b, "boite", other), "workshop_run_not_found");
});

test("atelier : un parcours validé trop vite est refusé, puis accepté", async () => {
  const id = await player();
  const run = await start(id, "moteur");
  await expectError(id, claimSql(id, "moteur", run), "workshop_too_fast");
  await age(id, 19);
  assert.equal((await claim(id, "moteur", run)).category, "moteur");
});

test("atelier : une récompense par catégorie et par jour", async () => {
  const id = await player();
  const run = await start(id, "moteur");
  await age(id, 60);
  await claim(id, "moteur", run);
  await drop(id);
  await expectError(id, claimSql(id, "moteur", run), "workshop_run_not_found");

  const second = await start(id, "moteur");
  await age(id, 60);
  await expectError(id, claimSql(id, "moteur", second), "reconditioning_daily_limit");

  const tires = await start(id, "pneus");
  await age(id, 60);
  await claim(id, "pneus", tires);

  await withAdmin((c) => c.query("update workshop_runs set last_reward_day = last_reward_day - 1 where user_id = $1", [id]));
  await claim(id, "moteur", second);
});

test("atelier : deux validations simultanées ne donnent qu'une pièce", async () => {
  const id = await player();
  const run = await start(id, "boite");
  await age(id, 60);
  const results = await Promise.allSettled([claim(id, "boite", run), claim(id, "boite", run)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("atelier : pas de récompense si une pièce est déjà en stock", async () => {
  const id = await player();
  await withAdmin((c) => giveCard(c, id, "t_eng"));
  const run = await start(id, "moteur");
  await age(id, 60);
  await expectError(id, claimSql(id, "moteur", run), "reconditioning_not_needed");
});

test("atelier : un joueur ne peut pas modifier son suivi", async () => {
  const id = await player();
  await start(id, "moteur");
  await expectError(id, (c) => c.query("update workshop_runs set last_reward_day = null"), "permission denied");
});

test("benne : un moteur reconditionné pèse 0 kg, un moteur normal garde son poids", async () => {
  const id = await player();
  const [reco, normal] = await withAdmin(async (c) => {
    const cards = [await giveCard(c, id, "t_eng"), await giveCard(c, id, "t_eng")];
    await c.query("update user_cards set source = 'reconditioned' where id = $1", [cards[0]]);
    return cards;
  });
  const add = (card) => asUser(id, (c) => c.query("select public.recycle_bin_add($1, $2) as r", [id, card]));
  const process = (c) => c.query("select public.recycle_bin_process($1) as r", [id]);
  assert.equal(Number((await add(reco)).rows[0].r.weight_kg), 0);
  await expectError(id, process, "recycle_bin_too_light");
  assert.equal(Number((await add(normal)).rows[0].r.weight_kg), 100);
  assert.equal((await asUser(id, process)).rows[0].r.cubes, 10);
});

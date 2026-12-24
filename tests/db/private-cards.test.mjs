import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlayer, withAdmin } from "./helpers.mjs";

test("pack F1 privé : retiré du catalogue, aucun pseudo ne donne de carte", async () => {
  await withAdmin(async (c) => {
    const { rowCount } = await c.query("select 1 from card_templates where code in ('F116', 'B51') or restricted_to_username is not null");
    assert.equal(rowCount, 0);
    const id = await createPlayer(c);
    await c.query("update profiles set username = 'alexmartinelo' where id = $1", [id]);
    assert.equal((await c.query("select 1 from user_cards where owner_id = $1", [id])).rowCount, 0);
    await c.query("delete from users where id = $1", [id]);
  });
});

test("catalogue : aucune marque dans les noms, aucun modèle réel en description", async () => {
  await withAdmin(async (c) => {
    const { rows } = await c.query(
      `select t.code, t.name from card_templates t
        where exists (select 1 from config_brands b
                       where lower(t.name) ~ ('\\m' || replace(b.slug, '_', ' ') || '\\M')
                          or lower(t.name) ~ ('\\m' || lower(b.label) || '\\M'))`,
    );
    assert.deepEqual(rows, []);
    const described = await c.query(
      "select code from card_templates where category in ('moteur', 'boite') and description is not null",
    );
    assert.deepEqual(described.rows, []);
  });
});

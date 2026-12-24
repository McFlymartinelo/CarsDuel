// Gère les administrateurs, uniquement depuis le serveur :
//   npm run admin -- ajouter <pseudo|email>
//   npm run admin -- retirer <pseudo|email>
//   npm run admin -- liste
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const root = path.resolve(import.meta.dirname, "..");
const envFile = path.join(root, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const [command, who] = process.argv.slice(2);
if (!["ajouter", "retirer", "liste"].includes(command) || (command !== "liste" && !who)) {
  console.error("Usage : npm run admin -- ajouter|retirer <pseudo|email>   ou   npm run admin -- liste");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL manquant (voir env.example → .env.local).");
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  if (command === "liste") {
    const { rows } = await client.query(
      "select p.username, u.email from admins a join profiles p on p.id = a.user_id join users u on u.id = p.id order by lower(p.username)",
    );
    console.log(rows.length ? rows.map((r) => `${r.username} (${r.email})`).join("\n") : "Aucun administrateur.");
  } else {
    await client.query("begin");
    const { rows } = await client.query(
      "select p.id, p.username from profiles p join users u on u.id = p.id where lower(p.username) = lower($1) or lower(u.email) = lower($1)",
      [who],
    );
    if (rows.length !== 1) throw new Error(rows.length ? `Plusieurs joueurs pour « ${who} ».` : `Aucun joueur pour « ${who} ».`);
    const add = command === "ajouter";
    const { rowCount } = await client.query(
      add ? "insert into admins (user_id) values ($1) on conflict do nothing" : "delete from admins where user_id = $1",
      [rows[0].id],
    );
    if (rowCount) {
      await client.query("select private.admin_write_log(null, $1, $2, '{}'::jsonb)", [rows[0].id, add ? "admin_grant" : "admin_revoke"]);
    }
    await client.query("commit");
    console.log(`${rows[0].username} ${add ? "est administrateur" : "n'est plus administrateur"}.`);
  }
} catch (e) {
  await client.query("rollback").catch(() => {});
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}

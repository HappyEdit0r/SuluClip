/** Brings the database up to date: runs each prisma/migrations/<name>/migration.sql once, in order, each in a
 *  transaction. Small on purpose: it needs no download, and a lock keeps two programs from doing it at once. */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { env } from "../core/config.js";

const DIR = fileURLToPath(new URL("../../prisma/migrations/", import.meta.url));

export async function migrate(url = env.databaseUrl): Promise<string[]> {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  const done: string[] = [];
  try {
    await db.query("SELECT pg_advisory_lock(7420183)");
    await db.query('CREATE TABLE IF NOT EXISTS "_migrations" (name TEXT PRIMARY KEY, sum TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now())');
    const had = new Map((await db.query('SELECT name, sum FROM "_migrations"')).rows.map(r => [r.name as string, r.sum as string]));
    for (const name of readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()) {
      const sql = readFileSync(`${DIR}${name}/migration.sql`, "utf8").replace(/\r\n/g, "\n");
      const sum = createHash("sha256").update(sql).digest("hex");
      if (had.has(name)) {
        if (had.get(name) !== sum) throw new Error(`Migration ${name} was changed after it ran. Add a new one instead.`);
        continue;
      }
      await db.query("BEGIN");
      try {
        await db.query(sql);
        await db.query('INSERT INTO "_migrations" (name, sum) VALUES ($1, $2)', [name, sum]);
        await db.query("COMMIT");
      } catch (e) { await db.query("ROLLBACK"); throw e; }
      done.push(name);
    }
  } finally { await db.end(); }
  return done;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  migrate().then(d => console.log(d.length ? `Database updated: ${d.join(", ")}` : "The database is up to date."),
                 e => { console.error(String(e?.message ?? e)); process.exit(1); });

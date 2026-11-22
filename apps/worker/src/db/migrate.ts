import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./client";

export const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations");

/**
 * Aplica, em ordem, os arquivos .sql de supabase/migrations que ainda não rodaram.
 * Registro em `app_migrations` (separado do controle do Supabase CLI: use um ou outro).
 */
export async function migrate(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.exec(
    "create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const { rows } = await db.query<{ name: string }>("select name from app_migrations");
  const done = new Set(rows.map((r) => r.name));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    try {
      await db.exec(`begin;\n${sql}\n;commit;`);
    } catch (error) {
      await db.exec("rollback;").catch(() => undefined);
      throw new Error(`Falha na migration ${file}: ${(error as Error).message}`, { cause: error });
    }
    await db.query("insert into app_migrations (name) values ($1)", [file]);
    applied.push(file);
  }
  return applied;
}

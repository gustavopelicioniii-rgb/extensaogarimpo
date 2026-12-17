// Importa os 5.000 canais auditados (dez/2026) no banco local do Garimpo.
// Roda sozinho antes do `npm run serve` (ver package.json) e também manualmente:
//   node scripts/seed-canais-5000.mjs
// Idempotente: se os canais já estiverem no banco, não faz nada.
/* global console, process */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataPath = process.env.SEED_5000_DATA || path.join(root, "canais-5000-seed.json");
const pgliteDir = process.env.PGLITE_DIR
  ? path.resolve(root, process.env.PGLITE_DIR)
  : path.join(root, ".data", "pglite");
const migrationsDir = path.join(root, "supabase", "migrations");

if (!fs.existsSync(dataPath)) {
  console.log("[seed-5000] canais-5000-seed.json não encontrado; pulando.");
  process.exit(0);
}
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
const channels = data.channels || [];

let PGlite;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
} catch {
  console.log("[seed-5000] @electric-sql/pglite não instalado (rode npm install); pulando.");
  process.exit(0);
}

fs.mkdirSync(pgliteDir, { recursive: true });
const db = new PGlite(pgliteDir);
try {
  // Migrations (mesma regra do worker: app_migrations)
  await db.query(
    "create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())"
  );
  const applied = new Set(
    (await db.query("select name from app_migrations")).rows.map((r) => r.name)
  );
  if (fs.existsSync(migrationsDir)) {
    for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await db.exec(sql);
      await db.query("insert into app_migrations (name) values ($1) on conflict do nothing", [file]);
    }
  }

  const already = (
    await db.query("select count(*)::int as n from channels where discovered_via = 'import-5000'")
  ).rows[0].n;
  if (already >= channels.length) {
    console.log(`[seed-5000] ${already} canais já estão no banco local; nada a importar.`);
    await db.close();
    process.exit(0);
  }

  // Nichos
  const nicheIds = {};
  for (const name of [...new Set(channels.map((c) => c.niche).filter(Boolean))]) {
    const r = await db.query(
      "insert into niches(name) values($1) on conflict (lower(name)) do update set name=excluded.name returning id",
      [name]
    );
    nicheIds[name] = r.rows[0].id;
  }

  // Canais em lotes
  const cols = [
    "channel_id", "title", "handle", "description", "avatar_url", "country",
    "default_language", "created_at_yt", "uploads_playlist_id", "subs",
    "subs_hidden", "total_views", "video_count", "status", "discovered_via",
    "last_refreshed_at", "niche_id", "subniche", "content_format",
  ];
  let inserted = 0;
  await db.query("begin");
  try {
    for (let i = 0; i < channels.length; i += 200) {
      const batch = channels.slice(i, i + 200);
      const values = [];
      const params = [];
      for (const c of batch) {
        const row = {
          channel_id: c.id, title: c.title, handle: c.handle,
          description: c.description || null, avatar_url: c.avatar || null,
          country: c.country || null, default_language: c.language || null,
          created_at_yt: c.created || null, uploads_playlist_id: c.uploads || null,
          subs: c.subs ?? null, subs_hidden: !!c.subs_hidden,
          total_views: c.views ?? null, video_count: c.videos ?? null,
          niche_id: nicheIds[c.niche] || null, subniche: c.subniche || null,
        };
        values.push(
          "(" + cols.map((col) => {
            if (col === "status") return "'active'";
            if (col === "discovered_via") return "'import-5000'";
            if (col === "last_refreshed_at") return "now()";
            if (col === "content_format") return "'longo faceless'";
            params.push(row[col]);
            return `$${params.length}`;
          }).join(",") + ")"
        );
      }
      await db.query(
        `insert into channels(${cols.join(",")}) values ${values.join(",")}
         on conflict(channel_id) do update set
           title=excluded.title, handle=excluded.handle, avatar_url=excluded.avatar_url,
           subs=excluded.subs, total_views=excluded.total_views,
           video_count=excluded.video_count, niche_id=excluded.niche_id,
           subniche=excluded.subniche, discovered_via='import-5000'`,
        params
      );
      inserted += batch.length;
    }
    await db.query("commit");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }

  const total = (await db.query("select count(*)::int as n from channels")).rows[0].n;
  console.log(`[seed-5000] ${inserted} canais importados; banco local agora tem ${total} canais.`);
} finally {
  try { await db.close(); } catch { /* já fechado */ }
}

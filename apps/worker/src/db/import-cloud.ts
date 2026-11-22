import { randomUUID } from "node:crypto";
import { loadConfig } from "../config";
import { openDb } from "./client";
import { migrate } from "./migrate";

const tables = [
  "niches", "channels", "videos", "channel_snapshots", "video_snapshots", "quota_ledger", "youtube_quota_buckets", "rules",
  "discovery_queries", "discovery_runs", "discovery_candidates", "ai_usage", "folders", "folder_channels",
  "channel_notes", "production_transcripts",
  "discovery_bookmarks", "research_saved_keywords", "research_saved_searches", "channel_assessments",
  "opportunity_feedback", "library_study_items", "research_watch_searches", "research_jobs",
  "research_watch_results", "research_job_results", "research_watch_notifications", "studio_projects",
  "thumbnail_versions", "render_jobs", "render_job_thumbnail_refs",
];

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error("Defina DATABASE_URL no .env.");
  const target = new URL(config.databaseUrl);
  const project = "ikkkqbaqfufzqpifbdfq";
  if (target.hostname !== `db.${project}.supabase.co` &&
      !(target.hostname.endsWith(".pooler.supabase.com") && decodeURIComponent(target.username).endsWith(`.${project}`))) {
    throw new Error("DATABASE_URL não aponta para o projeto Supabase deste deploy.");
  }
  const source = await openDb({ pgliteDir: config.pgliteDir });
  try {
    await migrate(source);
    const statements: string[] = [];
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const { rows } = await source.query<{ data: string; count: number }>(
        `select coalesce(json_agg(t), '[]'::json)::text as data, count(*)::int as count from ${table} t`,
      );
      const { data, count } = rows[0]!;
      counts[table] = count;
      const quote = `$import_${randomUUID().replaceAll("-", "")}$`;
      statements.push(`insert into public.${table} select * from json_populate_recordset(null::public.${table}, ${quote}${data}${quote}::json);`);
    }
    const db = await openDb({ databaseUrl: config.databaseUrl });
    try {
      await migrate(db);
      const exists = tables.map((table) => `exists (select 1 from public.${table})`).join(" or ");
      await db.exec(`begin;
        lock table ${tables.map((table) => `public.${table}`).join(", ")} in exclusive mode;
        do $$ begin if ${exists} then raise exception 'O destino já tem dados do Garimpo'; end if; end $$;
        ${statements.join("\n")}
        do $$ declare col record; begin
          for col in select table_name, column_name, pg_get_serial_sequence('public.' || table_name, column_name) as seq
          from information_schema.columns
          where table_schema = 'public' and table_name in (${tables.map((t) => `'${t}'`).join(",")})
          loop
            if col.seq is not null then
              execute format('select setval(%L, coalesce(max(%I), 1), count(*) > 0) from public.%I',
                col.seq, col.column_name, col.table_name);
            end if;
          end loop;
        end $$;
        commit;`);
      console.log(JSON.stringify(counts, null, 2));
    } finally { await db.close(); }
  } finally { await source.close(); }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[conexão omitida]"));
  process.exitCode = 1;
});

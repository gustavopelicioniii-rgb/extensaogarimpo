import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/client";
import { enqueueWatchSearch, parseWatchCriteria, WatchInputError, watchJobView, type WatchClock } from "../jobs/watch-searches";

/** Integration contract (authenticated app/router only):
 * POST /api/watch-searches {savedSearchId, enabled?, mode?, intervalMinutes?,
 *   maxPages?, maxResults?, maxAttempts?, timeoutSeconds?} -> 201 {watch}
 * PATCH /api/watch-searches/:id {same optional configuration} -> {watch}
 * PATCH /api/watch-searches {id,...configuration} is an equivalent alias.
 * GET /api/watch-searches -> {items,notifications,textMatching,generatedAt}
 * POST /api/watch-searches/:id/run {idempotencyKey?}, or Idempotency-Key header
 *   -> 202 {job,deduplicated}; ONLY durable enqueue, never a YouTube call.
 * GET /api/watch-searches/:id/results?unseen=1&kind=video|channel&limit=50&offset=0
 *   -> {items,total,unseenCount,generatedAt}; publishedAt != firstDiscoveredAt.
 * POST /api/watch-searches/:id/seen {before?, ids?:[{kind,entityId}]}
 *   -> {ok,seenCount,before}; cutoff prevents marking concurrently found rows seen.
 * DELETE /api/watch-searches/:id?deleteSavedSearch=1 -> {ok}; cancels active jobs.
 * GET /api/research-jobs?watchId=...&state=queued&limit=50&offset=0 -> {items,total}
 * POST /api/research-jobs/:id/cancel -> {job}.
 * All camelCase. No lease tokens, internal cursors, API keys or provider URLs.
 * Poll jobs/results from UI. For immediate processing the HOST may schedule
 * waitUntil(processWatchQueue(db, clock, factory, {maxJobs:1,maxRuntimeMs:15000}))
 * after enqueue. Cron invokes the same worker; no browser lifetime dependency.
 */
type Row = Record<string, unknown>;
const id = z.string().uuid();
const options = z.object({
  enabled: z.boolean().optional(), mode: z.enum(["base", "youtube"]).optional(),
  intervalMinutes: z.number().int().min(15).max(10080).optional(),
  maxPages: z.number().int().min(1).max(5).optional(), maxResults: z.number().int().min(1).max(500).optional(),
  maxAttempts: z.number().int().min(1).max(5).optional(), timeoutSeconds: z.number().int().min(1).max(90).optional(),
});
const Create = options.extend({ savedSearchId: id }).strict();
const Patch = options.strict().refine(value => Object.keys(value).length > 0);
const Page = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(10000).default(0) });
const iso = (value: unknown) => value == null ? null : new Date(value as string).toISOString();
function watchView(row: Row) {
  return { id: String(row.id), savedSearchId: String(row.saved_search_id), name: String(row.name), criteria: row.criteria,
    enabled: Boolean(row.enabled), mode: row.mode, intervalMinutes: Number(row.interval_minutes),
    maxPages: Number(row.max_pages), maxResults: Number(row.max_results), maxAttempts: Number(row.max_attempts), timeoutSeconds: Number(row.timeout_seconds),
    nextRunAt: iso(row.next_run_at), lastRunAt: iso(row.last_run_at), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    unseenCount: Number(row.unseen_count ?? 0), activeJobId: row.active_job_id ?? null, activeJobState: row.active_job_state ?? null,
    configurationError: row.configuration_error ?? null, textMatching: "literal", externalCollectionRequiresContext: true };
}
const WATCH_SELECT = `select w.*,s.name,s.criteria,
  (select count(*)::int from research_watch_results r where r.watch_id=w.id and r.seen_at is null) as unseen_count,
  (select j.id from research_jobs j where j.watch_id=w.id and j.state in ('queued','running') limit 1) as active_job_id,
  (select j.state from research_jobs j where j.watch_id=w.id and j.state in ('queued','running') limit 1) as active_job_state
  from research_watch_searches w join research_saved_searches s on s.id=w.saved_search_id`;
async function getWatch(db: Db, watchId: string) {
  return (await db.query<Row>(`${WATCH_SELECT} where w.id=$1`, [watchId])).rows[0];
}

export function registerWatchRoutes(app: Hono, db: Db, clock: WatchClock) {
  app.get("/api/watch-searches", async c => {
    const [watches, notices] = await Promise.all([
      db.query<Row>(`${WATCH_SELECT} order by w.created_at desc,w.id limit 100`),
      db.query<Row>("select * from research_watch_notifications where seen_at is null order by created_at desc,id limit 100"),
    ]);
    return c.json({ items: watches.rows.map(watchView), notifications: notices.rows.map(row => ({
      id: String(row.id), jobId: String(row.id), watchId: String(row.watch_id), state: row.state,
      newResults: Number(row.new_results), message: row.message, warnings: row.warnings, createdAt: iso(row.created_at), seenAt: iso(row.seen_at),
    })), generatedAt: clock().toISOString(), textMatching: "literal" });
  });
  app.post("/api/watch-searches", async c => {
    const input = Create.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Configuração de acompanhamento inválida." }, 400);
    const body = input.data;
    const saved = (await db.query<Row>("select criteria from research_saved_searches where id=$1", [body.savedSearchId])).rows[0];
    if (!saved) return c.json({ error: "Busca salva não encontrada." }, 404);
    try { parseWatchCriteria(saved.criteria); } catch (e) {
      if (e instanceof WatchInputError) return c.json({ error: e.message }, 400); throw e;
    }
    const watchId = randomUUID(), now = clock().toISOString();
    const inserted = await db.query(`insert into research_watch_searches
      (id,saved_search_id,enabled,mode,interval_minutes,max_pages,max_results,max_attempts,timeout_seconds,next_run_at,created_at,updated_at)
      select $1,s.id,$3,$4,$5,$6,$7,$8,$9,$10,$10,$10 from research_saved_searches s where s.id=$2
      on conflict(saved_search_id) do nothing returning id`,
    [watchId, body.savedSearchId, body.enabled ?? true, body.mode ?? "base", body.intervalMinutes ?? 1440,
      body.maxPages ?? 1, body.maxResults ?? 100, body.maxAttempts ?? 3, body.timeoutSeconds ?? 25, now]);
    if (!inserted.rows.length) return c.json({ error: "A busca já possui acompanhamento ou foi excluída." }, 409);
    return c.json({ watch: watchView((await getWatch(db, watchId))!) }, 201);
  });
  for (const path of ["/api/watch-searches/:id", "/api/watch-searches"]) app.patch(path, async c => {
    const raw = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    const watchId = c.req.param("id") ?? raw?.id;
    if (!id.safeParse(watchId).success || !raw || Array.isArray(raw)) return c.json({ error: "Acompanhamento inválido." }, 400);
    const data = { ...raw }; if (path === "/api/watch-searches") delete data.id;
    const parsed = Patch.safeParse(data);
    if (!parsed.success) return c.json({ error: "Configuração de acompanhamento inválida." }, 400);
    const current = await getWatch(db, String(watchId));
    if (!current) return c.json({ error: "Acompanhamento não encontrado." }, 404);
    try { parseWatchCriteria(current.criteria); } catch (e) {
      if (e instanceof WatchInputError && parsed.data.enabled !== false) return c.json({ error: e.message }, 400);
    }
    const body = parsed.data, now = clock().toISOString();
    await db.query(`update research_watch_searches set enabled=coalesce($2,enabled),mode=coalesce($3,mode),
      interval_minutes=coalesce($4,interval_minutes),max_pages=coalesce($5,max_pages),max_results=coalesce($6,max_results),
      max_attempts=coalesce($7,max_attempts),timeout_seconds=coalesce($8,timeout_seconds),updated_at=$9,configuration_error=null,
      next_run_at=case when $2::boolean is true and not enabled then $9::timestamptz else next_run_at end where id=$1`,
    [watchId, body.enabled ?? null, body.mode ?? null, body.intervalMinutes ?? null, body.maxPages ?? null,
      body.maxResults ?? null, body.maxAttempts ?? null, body.timeoutSeconds ?? null, now]);
    const updated = await getWatch(db, String(watchId));
    if (!updated) return c.json({ error: "Acompanhamento excluído durante a alteração." }, 404);
    return c.json({ watch: watchView(updated) });
  });
  app.post("/api/watch-searches/:id/run", async c => {
    const watchId = c.req.param("id");
    if (!id.safeParse(watchId).success) return c.json({ error: "Acompanhamento inválido." }, 400);
    const watch = await getWatch(db, watchId);
    if (!watch) return c.json({ error: "Acompanhamento não encontrado." }, 404);
    const text = await c.req.text();
    let raw: unknown = {};
    try { if (text) raw = JSON.parse(text); } catch { return c.json({ error: "JSON inválido." }, 400); }
    const input = z.object({ idempotencyKey: z.string().trim().min(1).max(200).optional() }).strict().safeParse(raw);
    if (!input.success) return c.json({ error: "Chave de idempotência inválida." }, 400);
    try {
      const result = await enqueueWatchSearch(db, clock, watchId, c.req.header("Idempotency-Key") ?? input.data.idempotencyKey);
      return c.json(result, 202);
    } catch (e) { if (e instanceof WatchInputError) return c.json({ error: e.message }, 409); throw e; }
  });
  app.get("/api/watch-searches/:id/results", async c => {
    const watchId = c.req.param("id");
    if (!id.safeParse(watchId).success) return c.json({ error: "Acompanhamento inválido." }, 400);
    const query = Page.extend({ unseen: z.enum(["0", "1"]).optional(), kind: z.enum(["video", "channel"]).optional() }).safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Filtros de resultados inválidos." }, 400);
    if (!await getWatch(db, watchId)) return c.json({ error: "Acompanhamento não encontrado." }, 404);
    const q = query.data, conditions = "watch_id=$1 and ($2::boolean is false or seen_at is null) and ($3::text is null or kind=$3)";
    const args = [watchId, q.unseen === "1", q.kind ?? null];
    const [items, count, unseen] = await Promise.all([
      db.query<Row>(`select * from research_watch_results where ${conditions} order by first_discovered_at desc,kind,entity_id limit $4 offset $5`, [...args, q.limit, q.offset]),
      db.query<Row>(`select count(*)::int as n from research_watch_results where ${conditions}`, args),
      db.query<Row>("select count(*)::int as n from research_watch_results where watch_id=$1 and seen_at is null", [watchId]),
    ]);
    return c.json({ items: items.rows.map(row => ({ kind: row.kind, entityId: row.entity_id, source: row.source, latestSource: row.latest_source,
      publishedAt: iso(row.published_at), firstDiscoveredAt: iso(row.first_discovered_at), lastDiscoveredAt: iso(row.last_discovered_at),
      firstJobId: row.first_job_id, lastJobId: row.last_job_id, data: row.data, seenAt: iso(row.seen_at),
    })), total: Number(count.rows[0]?.n ?? 0), unseenCount: Number(unseen.rows[0]?.n ?? 0), generatedAt: clock().toISOString() });
  });
  app.post("/api/watch-searches/:id/seen", async c => {
    const watchId = c.req.param("id");
    if (!id.safeParse(watchId).success) return c.json({ error: "Acompanhamento inválido." }, 400);
    const text = await c.req.text(); let raw: unknown = {};
    try { if (text) raw = JSON.parse(text); } catch { return c.json({ error: "JSON inválido." }, 400); }
    const input = z.object({ before: z.iso.datetime({ offset: true }).optional(), ids: z.array(z.object({
      kind: z.enum(["video", "channel"]), entityId: z.string().min(1).max(128),
    }).strict()).min(1).max(500).optional() }).strict().safeParse(raw);
    if (!input.success) return c.json({ error: "Marcação de vistos inválida." }, 400);
    if (!await getWatch(db, watchId)) return c.json({ error: "Acompanhamento não encontrado." }, 404);
    const now = clock().toISOString(), before = input.data.before ?? now;
    if (Date.parse(before) > Date.parse(now)) return c.json({ error: "O corte de leitura não pode estar no futuro." }, 400);
    const rows = await db.query<Row>(`with seen as (
      update research_watch_results r set seen_at=$2 where watch_id=$1 and seen_at is null and first_discovered_at<=$3
      and ($4::jsonb is null or exists(select 1 from jsonb_to_recordset($4::jsonb) x(kind text,"entityId" text)
        where x.kind=r.kind and x."entityId"=r.entity_id)) returning entity_id
    ), notices as (
      update research_watch_notifications set seen_at=$2 where watch_id=$1 and created_at<=$3 and $4::jsonb is null returning id
    ) select count(*)::int as n from seen`, [watchId, now, before, input.data.ids ? JSON.stringify(input.data.ids) : null]);
    return c.json({ ok: true, seenCount: Number(rows.rows[0]?.n ?? 0), before });
  });
  app.delete("/api/watch-searches/:id", async c => {
    const watchId = c.req.param("id");
    if (!id.safeParse(watchId).success) return c.json({ error: "Acompanhamento inválido." }, 400);
    const query = z.object({ deleteSavedSearch: z.enum(["0", "1"]).optional() }).safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Opção de exclusão inválida." }, 400);
    const current = await getWatch(db, watchId);
    if (!current) return c.json({ error: "Acompanhamento não encontrado." }, 404);
    // Trigger also protects DELETE through the existing research-saved endpoint.
    if (query.data.deleteSavedSearch === "1") await db.query("delete from research_saved_searches where id=$1", [current.saved_search_id]);
    else await db.query("delete from research_watch_searches where id=$1", [watchId]);
    return c.json({ ok: true });
  });
  app.get("/api/research-jobs", async c => {
    const query = Page.extend({ watchId: id.optional(), state: z.enum(["queued", "running", "done", "partial", "failed", "cancelled"]).optional() }).safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Filtros de jobs inválidos." }, 400);
    const q = query.data, where = "($1::text is null or watch_id=$1) and ($2::text is null or state=$2)", args = [q.watchId ?? null, q.state ?? null];
    const [items, count] = await Promise.all([
      db.query<Row>(`select * from research_jobs where ${where} order by created_at desc,id limit $3 offset $4`, [...args, q.limit, q.offset]),
      db.query<Row>(`select count(*)::int as n from research_jobs where ${where}`, args),
    ]);
    return c.json({ items: items.rows.map(watchJobView), total: Number(count.rows[0]?.n ?? 0), generatedAt: clock().toISOString() });
  });
  app.post("/api/research-jobs/:id/cancel", async c => {
    const jobId = c.req.param("id");
    if (!id.safeParse(jobId).success) return c.json({ error: "Job inválido." }, 400);
    await db.query(`update research_jobs set state='cancelled',lease_token=null,lease_until=null,finished_at=$2,
      error_code='cancelled',error_message='Execução cancelada pelo usuário.' where id=$1 and state in ('queued','running')`, [jobId, clock().toISOString()]);
    const row = (await db.query<Row>("select * from research_jobs where id=$1", [jobId])).rows[0];
    if (!row) return c.json({ error: "Job não encontrado." }, 404);
    return c.json({ job: watchJobView(row) });
  });
}

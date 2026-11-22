import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { RESEARCH_RANK, type Rules } from "@minerador/core";
import type { Db } from "../db/client";
import { CHANNEL_SELECT, VIDEO_SELECT, toChannelCard, toVideoCard } from "../db/panel-repo";
import { getRules } from "../db/repo";
import { toChannelRow, toVideoRow } from "../youtube/mappers";
import type { YouTubeClient, VideoSearchHit } from "../youtube/client";
import { QuotaExceededError, type QuotaManager } from "../youtube/quota";

/** Backend-only queue. HTTP enqueues; cron/CLI call processWatchQueue explicitly.
 * An injected factory is the authorization boundary for external collection.
 * No key is loaded here. Use a fresh QuotaManager/client context for each job.
 */
export type WatchJobState = "queued" | "running" | "done" | "partial" | "failed" | "cancelled";
export type WatchMode = "base" | "youtube";
export type WatchClock = () => Date;
type Row = Record<string, unknown>;
export interface WatchWarning { code: string; message: string }
interface Cursor {
  reservedPage?: boolean;
  pageToken?: string;
  pending?: VideoSearchHit[];
  nextPageToken?: string;
  externalDone?: boolean;
}
export interface WatchJob {
  id: string; watchId: string | null; kind: "watch-search"; state: WatchJobState;
  searchName: string; criteria: Record<string, string>; mode: WatchMode;
  attempts: number; maxAttempts: number; maxPages: number; maxResults: number; timeoutSeconds: number;
  pagesUsed: number; searchCallsUsed: number; generalUnitsUsed: number;
  resultCount: number; newResultCount: number; warnings: WatchWarning[];
  errorCode: string | null; errorMessage: string | null;
  createdAt: string; availableAt: string; startedAt: string | null; finishedAt: string | null;
  leaseUntil: string | null;
}
export interface ClaimedWatchJob extends WatchJob { leaseToken: string; cursor: Cursor }
export interface WatchYoutubeContext {
  yt: Pick<YouTubeClient, "searchVideoPage" | "videosByIds" | "channelsByIds">;
  quota: QuotaManager;
  rules: Rules;
}
export type WatchYoutubeFactory = (input: {
  db: Db; clock: WatchClock; job: WatchJob; signal: AbortSignal; deadline: Date;
}) => WatchYoutubeContext | null | Promise<WatchYoutubeContext | null>;
export interface WatchQueueOptions {
  /** Defaults: two jobs, twenty seconds total; hard caps: ten jobs, ninety seconds. */
  maxJobs?: number;
  maxRuntimeMs?: number;
  enqueueDue?: boolean;
}
export class WatchInputError extends Error {}
class WatchStopped extends Error {}
class WatchTimeout extends Error {}
class WatchIssue extends Error {
  constructor(readonly code: string, message: string, readonly retryable = false) { super(message); }
}
const iso = (value: unknown): string | null => value == null ? null : new Date(value as string).toISOString();
const number = (value: unknown): number | null => value == null ? null : Number(value);
const DAY = 86_400_000;

export function watchJobView(row: Row): WatchJob {
  return {
    id: String(row.id), watchId: row.watch_id == null ? null : String(row.watch_id), kind: "watch-search",
    state: row.state as WatchJobState, searchName: String(row.search_name), criteria: row.criteria as Record<string, string>,
    mode: row.mode as WatchMode, attempts: Number(row.attempts), maxAttempts: Number(row.max_attempts),
    maxPages: Number(row.max_pages), maxResults: Number(row.max_results), timeoutSeconds: Number(row.timeout_seconds),
    pagesUsed: Number(row.pages_used), searchCallsUsed: Number(row.search_calls_used), generalUnitsUsed: Number(row.general_units_used),
    resultCount: Number(row.result_count), newResultCount: Number(row.new_result_count), warnings: row.warnings as WatchWarning[],
    errorCode: row.error_code as string | null, errorMessage: row.error_message as string | null,
    createdAt: iso(row.created_at)!, availableAt: iso(row.available_at)!, startedAt: iso(row.started_at),
    finishedAt: iso(row.finished_at), leaseUntil: iso(row.lease_until),
  };
}

// Keep the saved URL criteria verbatim in the job; validate every supported filter.
// Blank controls mean no constraint. Unknown keys fail visibly instead of disappearing.
const Criteria = z.object({
  q: z.string().max(200).optional(), aba: z.enum(["videos", "shorts", "canais", "miniaturas"]).optional(),
  fonte: z.enum(["base", "youtube"]).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  language: z.string().regex(/^[a-z]{2,3}(?:[-_][a-zA-Z]{2,4})?$/).optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  format: z.enum(["all", "long", "shorts"]).optional(),
  minViews: z.coerce.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  minPace: z.coerce.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  minOutlier: z.coerce.number().finite().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  minSubs: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  maxSubs: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  maxAge: z.coerce.number().int().min(1).max(3650).optional(),
  minVideos: z.coerce.number().int().min(1).max(5000).optional(),
  nicheId: z.coerce.number().int().positive().optional(),
  faceless: z.enum(["1", "0"]).optional(), gems: z.enum(["1", "0"]).optional(), unknown: z.enum(["1", "0"]).optional(),
  since: z.iso.datetime({ offset: true }).optional(),
  sort: z.enum(["views", "pace", "outlier", "recent", "subs", "opportunity"]).optional(),
}).strict();
export function parseWatchCriteria(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new WatchInputError("Critérios de pesquisa inválidos.");
  const original = raw as Record<string, unknown>;
  if (Object.keys(original).length > 30 || Object.values(original).some(v => typeof v !== "string" || v.length > 200)) {
    throw new WatchInputError("Os critérios devem ser os mesmos parâmetros de texto da busca salva.");
  }
  const parsed = Criteria.safeParse(Object.fromEntries(Object.entries(original).filter(([, v]) => v !== "")));
  if (!parsed.success) throw new WatchInputError("Filtro inválido ou ainda não suportado no acompanhamento; nenhum filtro foi descartado.");
  const f = parsed.data;
  if (f.minSubs != null && f.maxSubs != null && f.minSubs > f.maxSubs) throw new WatchInputError("Intervalo de inscritos inválido.");
  if (f.aba === "shorts" && f.format && f.format !== "shorts") throw new WatchInputError("Formato incompatível com a aba Shorts.");
  return { ...f, q: f.q?.trim() ?? "", days: f.days ?? 90, language: f.language?.toLowerCase().replace("_", "-").split("-")[0],
    format: f.format ?? (f.aba === "shorts" ? "shorts" : f.aba === "canais" || f.aba === "miniaturas" ? "all" : "long"),
    minOutlier: Math.max(f.minOutlier ?? 0, f.gems === "1" ? 5 : 0), channels: f.aba === "canais" };
}
type Filters = ReturnType<typeof parseWatchCriteria>;

/** Single-statement insert + scheduling prevents duplicate active jobs on Postgres pools. */
export async function enqueueWatchSearch(db: Db, clock: WatchClock, watchId: string, key: string = randomUUID()) {
  if (!key || key.length > 200) throw new WatchInputError("Chave de idempotência inválida (até 200 caracteres).");
  const watch = (await db.query<Row>(`select w.*, s.criteria, s.name from research_watch_searches w
    join research_saved_searches s on s.id=w.saved_search_id where w.id=$1`, [watchId])).rows[0];
  if (!watch) throw new WatchInputError("Acompanhamento não encontrado.");
  if (!watch.enabled) throw new WatchInputError("Ative o acompanhamento antes de executar.");
  parseWatchCriteria(watch.criteria);
  const id = randomUUID(), now = clock().toISOString();
  const idempotency = createHash("sha256").update(`${watchId}:${key}`).digest("hex");
  const inserted = await db.query<Row>(`with source as materialized (
    select w.*,s.name,s.criteria from research_watch_searches w join research_saved_searches s on s.id=w.saved_search_id
    where w.id=$2 and w.enabled for update of w
  ), inserted as (insert into research_jobs
    (id,watch_id,idempotency_key,search_name,criteria,mode,max_pages,max_results,max_attempts,timeout_seconds,created_at,available_at)
    select $1,w.id,$3,w.name,w.criteria,w.mode,w.max_pages,w.max_results,w.max_attempts,w.timeout_seconds,$4,$4
    from source w on conflict do nothing returning *
  ), scheduled as (
    update research_watch_searches set next_run_at=$4::timestamptz+interval '1 minute'*interval_minutes,updated_at=$4
    where id in (select watch_id from inserted) and next_run_at<=$4 returning id
  ) select * from inserted`, [id, watchId, idempotency, now]);
  let row = inserted.rows[0];
  if (!row) row = (await db.query<Row>(`select * from research_jobs where idempotency_key=$1
    or (watch_id=$2 and state in ('queued','running')) order by (idempotency_key=$1) desc limit 1`, [idempotency, watchId])).rows[0];
  if (!row) throw new WatchInputError("O acompanhamento foi pausado ou excluído durante o agendamento.");
  return { job: watchJobView(row), deduplicated: inserted.rows.length === 0 };
}

/** Also called by processWatchQueue by default. Never calls YouTube. */
export async function enqueueDueWatchSearches(db: Db, clock: WatchClock,
  options: { limit?: number; deadlineMs?: number } = {}): Promise<number> {
  const now = clock().toISOString();
  const limit = options.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new WatchInputError("Limite de agendamentos inválido.");
  const due = await db.query<Row>(`select id,next_run_at from research_watch_searches
    where enabled and next_run_at<=$1 order by next_run_at,id limit $2`, [now, limit]);
  let enqueued = 0;
  for (const row of due.rows) {
    if (options.deadlineMs != null && performance.now() >= options.deadlineMs) break;
    try {
      const result = await enqueueWatchSearch(db, clock, String(row.id), `schedule:${iso(row.next_run_at)}`);
      if (!result.deduplicated) enqueued++;
      await db.query(`update research_watch_searches set next_run_at=$3::timestamptz+interval '1 minute'*interval_minutes,
        updated_at=$3 where id=$1 and next_run_at=$2`, [row.id, iso(row.next_run_at), now]);
    } catch (error) {
      if (!(error instanceof WatchInputError)) throw error;
      // Invalid criteria must be visible and stop the schedule, without consuming quota.
      await db.query(`update research_watch_searches set enabled=false,updated_at=$2,configuration_error=$3 where id=$1`, [row.id, now, error.message]);
    }
  }
  return enqueued;
}

/** Atomic claim, fencing token and expiring lease; safe across Vercel invocations. */
export async function claimWatchJob(db: Db, clock: WatchClock): Promise<ClaimedWatchJob | null> {
  const now = clock().toISOString();
  const token = randomUUID();
  const { rows } = await db.query<Row>(`with candidate as (
    select j.id from research_jobs j join research_watch_searches w on w.id=j.watch_id
    where w.enabled and j.attempts<j.max_attempts and
      ((j.state='queued' and j.available_at<=$1) or (j.state='running' and j.lease_until<=$1))
    order by j.available_at,j.created_at,j.id for update of j skip locked limit 1
  ) update research_jobs j set state='running',attempts=j.attempts+1,lease_token=$2,
    lease_until=$1::timestamptz+interval '1 second'*(j.timeout_seconds+10),
    started_at=coalesce(j.started_at,$1),finished_at=null,
    warnings=case when j.state='running' then j.warnings || '[{"code":"lease_recovered","message":"Worker interrompido recuperado. Chamadas em trânsito podem não constar no custo deste job; a cota diária permanece protegida pelo ledger."}]'::jsonb else j.warnings end
    from candidate where j.id=candidate.id returning j.*`, [now, token]);
  const row = rows[0];
  return row ? { ...watchJobView(row), leaseToken: token, cursor: row.cursor as Cursor } : null;
}

const owned = `id=$1 and state='running' and lease_token=$2 and lease_until>$3::timestamptz`;
async function checkOwned(db: Db, job: ClaimedWatchJob, clock: WatchClock, signal: AbortSignal) {
  if (signal.aborted) throw new WatchTimeout();
  const r = await db.query(`select id from research_jobs where ${owned}`, [job.id, job.leaseToken, clock().toISOString()]);
  if (!r.rows.length) throw new WatchStopped();
  if (signal.aborted) throw new WatchTimeout();
}
async function checkpoint(db: Db, job: ClaimedWatchJob, clock: WatchClock, signal: AbortSignal) {
  if (signal.aborted) throw new WatchTimeout();
  const r = await db.query(`update research_jobs set cursor=$4::jsonb,pages_used=$5,
    search_calls_used=$6,general_units_used=$7,warnings=$8::jsonb where ${owned} returning id`,
  [job.id, job.leaseToken, clock().toISOString(), JSON.stringify(job.cursor), job.pagesUsed,
    job.searchCallsUsed, job.generalUnitsUsed, JSON.stringify(job.warnings)]);
  if (!r.rows.length) throw new WatchStopped();
}
interface Match { kind: "video" | "channel"; entity_id: string; published_at: string | null; data: Row }
async function storeMatches(db: Db, job: ClaimedWatchJob, clock: WatchClock, signal: AbortSignal, matches: Match[]) {
  if (!matches.length) return;
  if (signal.aborted) throw new WatchTimeout();
  const unique = [...new Map(matches.map(m => [`${m.kind}:${m.entity_id}`, m])).values()];
  // Always lock watch before job when a statement also touches watch children.
  // This avoids delete/cancel vs FK-insert deadlocks on pooled PostgreSQL.
  const { rows } = await db.query<Row>(`with guard as materialized (
      select id from research_watch_searches where id=$5 and enabled for key share
    ), owner as (select * from research_jobs where ${owned} and watch_id in (select id from guard) for update),
    stored as (
      insert into research_watch_results(watch_id,kind,entity_id,source,latest_source,published_at,
        first_discovered_at,last_discovered_at,first_job_id,last_job_id,data)
      select o.watch_id,x.kind,x.entity_id,o.mode,o.mode,x.published_at,$3,$3,o.id,o.id,x.data
      from owner o cross join jsonb_to_recordset($4::jsonb) as x(kind text,entity_id text,published_at timestamptz,data jsonb)
      on conflict(watch_id,kind,entity_id) do update set latest_source=excluded.latest_source,
        last_discovered_at=excluded.last_discovered_at,last_job_id=excluded.last_job_id,
        data=excluded.data,published_at=excluded.published_at
      returning kind,entity_id,first_job_id
    ), linked as (
      insert into research_job_results(job_id,kind,entity_id)
      select $1,kind,entity_id from stored on conflict do nothing returning kind,entity_id
    ) update research_jobs set result_count=result_count+(select count(*)::int from linked),
      new_result_count=new_result_count+(select count(*)::int from linked l join stored s using(kind,entity_id) where s.first_job_id=$1)
      where ${owned} returning result_count,new_result_count`,
  [job.id, job.leaseToken, clock().toISOString(), JSON.stringify(unique), job.watchId]);
  if (!rows[0]) throw new WatchStopped();
  job.resultCount = Number(rows[0].result_count); job.newResultCount = Number(rows[0].new_result_count);
}

/** Same literal title/niche/handle terms and metric semantics as /api/research.
 * Extra video constraints on channels are applied to one qualifying video, not
 * to unrelated uploads. Text terms never assert audio language or facelessness.
 */
async function baseMatches(db: Db, f: Filters, reference: Date, max: number): Promise<Match[]> {
  const args: unknown[] = [];
  const conditions = ["c.status='active'"];
  const add = (sql: string, value: unknown, target = conditions) => { args.push(value); target.push(sql.replaceAll("?", `$${args.length}`)); };
  const video = ["v.channel_id=c.channel_id"];
  add("v.published_at>=?", new Date(reference.getTime() - f.days * DAY).toISOString(), video);
  add("v.published_at<=?", reference.toISOString(), video);
  if (f.since) add("v.published_at>?", f.since, video);
  if (f.format !== "all") add("v.is_short=?", f.format === "shorts", video);
  if (f.language) {
    add(`(split_part(replace(lower(v.default_audio_language),'_','-'),'-',1)=?${f.unknown === "1" ? " or nullif(trim(v.default_audio_language),'') is null" : ""})`, f.language, video);
  }
  if (f.country) add("upper(c.country)=?", f.country);
  if (f.faceless) add("c.is_faceless=?", f.faceless === "1");
  if (f.nicheId) add("c.niche_id=?", f.nicheId);
  if (f.minSubs != null) add("c.subs>=?", f.minSubs);
  if (f.maxSubs != null) add("c.subs<=?", f.maxSubs);
  if (f.minSubs != null || f.maxSubs != null) conditions.push("not coalesce(c.subs_hidden,false)");
  if (f.maxAge) add("c.age_days<=?", f.maxAge);
  if (f.minVideos) add("c.video_count>=?", f.minVideos);
  if (f.minPace) add("coalesce(v.vph,v.vph_lifetime)>=?", f.minPace, video);
  if (f.channels) {
    if (f.minViews) add("c.total_views>=?", f.minViews);
    if (f.minOutlier) add("c.max_outlier_30d>=?", f.minOutlier);
  } else {
    if (f.minViews) add("v.views>=?", f.minViews, video);
    if (f.minOutlier) add("v.outlier>=?", f.minOutlier, video);
  }
  for (const word of f.q.split(/\s+/).filter(Boolean)) {
    const negative = word.startsWith("-") && word.length > 1;
    const literal = (negative ? word.slice(1) : word).replace(/[\\%_]/g, "\\$&");
    args.push(`%${literal}%`); const p = `$${args.length}`;
    const match = f.channels ? `(c.title ilike ${p} or coalesce(c.handle,'') ilike ${p} or coalesce(n.name,'') ilike ${p}
      or exists(select 1 from videos topic where topic.channel_id=c.channel_id and topic.title ilike ${p}))`
      : `(v.title ilike ${p} or coalesce(n.name,'') ilike ${p})`;
    conditions.push(negative ? `not ${match}` : match);
  }
  if (f.channels) conditions.push(`exists(select 1 from videos v where ${video.join(" and ")})`);
  else conditions.push(...video);
  let order: string;
  if (f.channels) order = f.sort === "subs" ? "c.subs" : f.sort === "views" ? "c.total_views" : f.sort === "recent" ? "c.last_video_at" : "c.max_outlier_30d";
  else {
    const r = RESEARCH_RANK;
    const baseline = "case when v.is_short then c.median_views_short else c.median_views_long end";
    const sample = "case when v.is_short then c.baseline_sample_short else c.baseline_sample_long end";
    const reliable = `((${sample})>=${r.minSample} and (${baseline})>=${r.minMedian})`;
    args.push(reference.toISOString()); const time = `$${args.length}::timestamptz`;
    const opportunity = `ln(1+greatest(0,coalesce(v.vph,v.vph_lifetime,0))) * sqrt(case when ${reliable} then greatest(1,least(${r.maxOutlier},coalesce(v.outlier,1))) else 1 end)
      / sqrt(1+greatest(0,extract(epoch from (${time}-v.published_at))/3600)/${r.recentHours})
      * (case when ${reliable} then 1 else .5 end) * (case when v.vph is not null then 1 else .7 end)
      * (case when v.last_refreshed_at between ${time}-interval '${r.staleHours} hours' and ${time} then 1 else .5 end)`;
    order = { views: "v.views", pace: "coalesce(v.vph,v.vph_lifetime)", outlier: "v.outlier", recent: "v.published_at", subs: "c.subs", opportunity }[f.sort ?? "opportunity"];
    // All branches must use the time parameter (Postgres rejects untyped unused binds).
    conditions.push(`${time} is not null`);
  }
  args.push(max + 1);
  const rows = (await db.query<Row>(`${f.channels ? CHANNEL_SELECT : VIDEO_SELECT} where ${conditions.join(" and ")}
    order by ${order} desc nulls last,${f.channels ? "c.channel_id" : "v.video_id"} limit $${args.length}`, args)).rows;
  const rules = f.channels ? await getRules(db) : null;
  return rows.map(row => ({ kind: f.channels ? "channel" : "video", entity_id: String(f.channels ? row.channel_id : row.video_id),
    published_at: iso(f.channels ? row.created_at_yt : row.published_at),
    data: f.channels ? { ...toChannelCard(row, rules!), createdAt: iso(row.created_at_yt) }
      : { ...toVideoCard(row), audioLanguage: row.default_audio_language ?? null, country: row.channel_country ?? null } }));
}

function wordsMatch(text: string, q: string) {
  const lower = text.toLocaleLowerCase();
  return q.split(/\s+/).filter(Boolean).every(word => word.startsWith("-") && word.length > 1 ? !lower.includes(word.slice(1).toLocaleLowerCase()) : lower.includes(word.toLocaleLowerCase()));
}
function addWarning(job: ClaimedWatchJob, code: string, message: string) {
  if (!job.warnings.some(w => w.code === code)) job.warnings.push({ code, message });
}
function atLeast(value: number | null, min?: number) { return !min || (value != null && value >= min); }

/** Hydrate only the current page. Results stay in the watch store, without silently
 * adding or reclassifying channels in the shared catalog. Unknown signals fail
 * constrained filters; the API alone does not establish facelessness or revenue.
 */
async function externalMatches(db: Db, job: ClaimedWatchJob, ctx: WatchYoutubeContext, f: Filters,
  clock: WatchClock, signal: AbortSignal, syncUsage: () => void): Promise<Match[]> {
  const hits = job.cursor.pending ?? [];
  if (!hits.length) return [];
  const videoIds = [...new Set(hits.map(h => h.videoId))];
  await checkOwned(db, job, clock, signal);
  const videos = await interruptible(ctx.yt.videosByIds(videoIds), signal);
  syncUsage();
  await checkpoint(db, job, clock, signal);
  await checkOwned(db, job, clock, signal);
  const ids = [...new Set(videos.flatMap(v => v.snippet ? [v.snippet.channelId] : []))];
  const channels = await interruptible(ctx.yt.channelsByIds(ids), signal);
  syncUsage();
  await checkpoint(db, job, clock, signal);
  await checkOwned(db, job, clock, signal);
  const metadata = (await db.query<Row>(`${CHANNEL_SELECT} where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(ids)])).rows;
  const byId = new Map(metadata.map(c => [String(c.channel_id), c]));
  const channelById = new Map(channels.map(c => [c.id, toChannelRow(c)]));
  const measured = (await db.query<Row>(`select video_id,vph,outlier from videos where video_id in (select jsonb_array_elements_text($1::jsonb))`, [JSON.stringify(videoIds)])).rows;
  const byVideo = new Map(measured.map(v => [String(v.video_id), v]));
  const reference = new Date(job.createdAt), matches: Match[] = [];
  if (f.faceless) addWarning(job, "faceless_known_only", "Sem rosto usa apenas classificação já confirmada na base; canais sem classificação ficam fora.");
  if (f.minOutlier) addWarning(job, "outlier_known_only", "Outlier depende de uma mediana disponível na base; vídeos sem referência suficiente ficam fora.");
  for (const item of videos) {
    const v = toVideoRow(item, ctx.rules); if (!v) continue;
    const channel = channelById.get(v.channel_id); if (!channel) continue;
    const known = byId.get(v.channel_id);
    if (known?.status === "gone") continue;
    const published = Date.parse(v.published_at), age = reference.getTime() - published;
    if (!Number.isFinite(published) || age < 0 || age > f.days * DAY || (f.since && published <= Date.parse(f.since))) continue;
    if (f.format !== "all" && (v.duration_sec == null || v.duration_sec <= 0 || v.is_short !== (f.format === "shorts"))) continue;
    const language = v.default_audio_language?.toLowerCase().replace("_", "-").split("-")[0] ?? null;
    if (f.language && language !== f.language && !(f.unknown === "1" && !language)) continue;
    if (f.country && channel.country?.toUpperCase() !== f.country) continue;
    if (f.faceless && known?.is_faceless !== (f.faceless === "1")) continue;
    if (f.nicheId && Number(known?.niche_id) !== f.nicheId) continue;
    const channelAge = number(known?.age_days) ?? (channel.created_at_yt ? (reference.getTime() - Date.parse(channel.created_at_yt)) / DAY : null);
    if (f.maxAge && (channelAge == null || channelAge < 0 || channelAge > f.maxAge)) continue;
    if ((f.minSubs != null || f.maxSubs != null) && (channel.subs_hidden || channel.subs == null)) continue;
    if (!atLeast(channel.subs, f.minSubs) || (f.maxSubs != null && (channel.subs == null || channel.subs > f.maxSubs))) continue;
    if (!atLeast(channel.video_count, f.minVideos)) continue;
    const median = number(v.is_short ? known?.median_views_short : known?.median_views_long);
    const outlier = number(byVideo.get(v.video_id)?.outlier) ?? (median != null && median > 0 && v.views != null ? v.views / median : null);
    const pace = number(byVideo.get(v.video_id)?.vph);
    const lifetime = v.views == null ? null : v.views / Math.max(age / 3_600_000, 1);
    if (!atLeast(pace ?? lifetime, f.minPace)) continue;
    if (!atLeast(f.channels ? channel.total_views : v.views, f.minViews)) continue;
    if (!atLeast(f.channels ? number(known?.max_outlier_30d) : outlier, f.minOutlier)) continue;
    const text = f.channels ? `${channel.title} ${channel.handle ?? ""} ${known?.niche_name ?? ""} ${v.title}` : `${v.title} ${known?.niche_name ?? ""}`;
    if (!wordsMatch(text, f.q)) continue;
    const row = { ...known, ...channel, ...v, channel_title: channel.title, channel_avatar_url: channel.avatar_url,
      subs: channel.subs, subs_hidden: channel.subs_hidden, is_faceless: known?.is_faceless ?? null,
      collected_at: clock().toISOString(), outlier, vph: pace, vph_lifetime: lifetime,
      baseline_views: median, baseline_sample: number(v.is_short ? known?.baseline_sample_short : known?.baseline_sample_long) };
    matches.push(f.channels ? { kind: "channel", entity_id: channel.channel_id, published_at: iso(channel.created_at_yt),
      data: { ...toChannelCard({ ...known, ...channel, age_days: channelAge }, ctx.rules), createdAt: iso(channel.created_at_yt) } }
      : { kind: "video", entity_id: v.video_id, published_at: iso(v.published_at),
        data: { ...toVideoCard(row), audioLanguage: language, country: channel.country, paceBasis: pace == null ? "lifetime" : "measured" } });
  }
  return [...new Map(matches.map(m => [m.entity_id, m])).values()];
}

/** Detaches only the already-started read on timeout. No subsequent network call
 * or write can start without checking AbortSignal and the database fencing token.
 */
async function interruptible<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void promise.catch(() => undefined); throw new WatchTimeout(); }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new WatchTimeout());
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort)).catch(() => undefined);
  });
}

async function executeJob(db: Db, job: ClaimedWatchJob, clock: WatchClock, signal: AbortSignal,
  factory: WatchYoutubeFactory | undefined, deadline: Date) {
  const f = parseWatchCriteria(job.criteria);
  if (job.mode === "base") {
    await checkOwned(db, job, clock, signal);
    const rows = await interruptible(baseMatches(db, f, new Date(job.createdAt), job.maxResults), signal);
    await storeMatches(db, job, clock, signal, rows.slice(0, job.maxResults));
    if (rows.length > job.maxResults) addWarning(job, "result_limit", "Limite de resultados desta execução atingido; refine os filtros ou aumente maxResults.");
    return rows.length > job.maxResults ? "partial" : "done";
  }
  if (!factory) throw new WatchIssue("external_context_required", "Coleta externa não executada: contexto YouTube autorizado não fornecido.");
  await checkOwned(db, job, clock, signal);
  const ctx = await interruptible(Promise.resolve(factory({ db, clock, job: watchJobViewForFactory(job), signal, deadline })), signal);
  if (!ctx) throw new WatchIssue("external_context_required", "Coleta externa não executada: contexto YouTube autorizado não fornecido.");
  const before = ctx.quota.consumed(), initial = { search: job.searchCallsUsed, general: job.generalUnitsUsed };
  const syncUsage = () => {
    const spent = ctx.quota.consumed();
    job.searchCallsUsed = initial.search + spent.search - before.search;
    job.generalUnitsUsed = initial.general + spent.general - before.general;
  };
  try {
    if (f.country) addWarning(job, "country_is_channel_metadata", "A região orienta a busca; o filtro de país exige o país declarado pelo canal.");
    while (!job.cursor.externalDone) {
      await checkOwned(db, job, clock, signal);
      if (!job.cursor.pending) {
        if (job.pagesUsed >= job.maxPages && !job.cursor.reservedPage) {
          addWarning(job, "page_limit", "Orçamento de páginas atingido; os resultados já encontrados foram preservados.");
          return "partial";
        }
        // Reserve distinct pages durably; retries of an interrupted page reuse the
        // reservation and remain limited by attempts and the actual QuotaManager.
        if (!job.cursor.reservedPage) { job.pagesUsed++; job.cursor.reservedPage = true; }
        await checkpoint(db, job, clock, signal);
        await checkOwned(db, job, clock, signal);
        const page = await interruptible(ctx.yt.searchVideoPage({ q: f.q,
          publishedAfter: new Date(Math.max(new Date(job.createdAt).getTime() - f.days * DAY, f.since ? Date.parse(f.since) : 0)),
          publishedBefore: new Date(job.createdAt), relevanceLanguage: f.language, regionCode: f.country,
          // YouTube's duration=long means >20 minutes, not "not a Short". Filter exact duration after hydration.
          videoDuration: "any", order: f.sort === "recent" ? "date" : "viewCount", pages: 1,
        }, job.cursor.pageToken), signal);
        job.cursor.pending = page.hits.slice(0, 50);
        job.cursor.nextPageToken = page.nextPageToken;
        delete job.cursor.reservedPage;
        syncUsage();
        await checkpoint(db, job, clock, signal);
      }
      const rows = await externalMatches(db, job, ctx, f, clock, signal, syncUsage);
      const knownIds = new Set((await db.query<{ entity_id: string }>("select entity_id from research_job_results where job_id=$1", [job.id])).rows.map(r => r.entity_id));
      const remaining = Math.max(0, job.maxResults - job.resultCount);
      const unseen = rows.filter(row => !knownIds.has(row.entity_id));
      await storeMatches(db, job, clock, signal, unseen.slice(0, remaining));
      job.cursor.externalDone = !job.cursor.nextPageToken;
      job.cursor.pageToken = job.cursor.nextPageToken;
      delete job.cursor.pending; delete job.cursor.nextPageToken;
      syncUsage();
      await checkpoint(db, job, clock, signal);
      if (unseen.length > remaining || (job.resultCount >= job.maxResults && !job.cursor.externalDone)) {
        addWarning(job, "result_limit", "Limite de resultados desta execução atingido; os resultados foram preservados.");
        return "partial";
      }
    }
    return "done";
  } finally {
    syncUsage();
  }
}
function watchJobViewForFactory(job: ClaimedWatchJob): WatchJob {
  return Object.fromEntries(Object.entries(job).filter(([key]) => key !== "leaseToken" && key !== "cursor")) as unknown as WatchJob;
}

async function finish(db: Db, job: ClaimedWatchJob, clock: WatchClock, state: WatchJobState,
  errorCode: string | null = null, errorMessage: string | null = null) {
  const now = clock().toISOString();
  const retryAt = new Date(clock().getTime() + Math.min(300, 15 * 2 ** Math.max(0, job.attempts - 1)) * 1000).toISOString();
  const message = errorMessage ?? (job.warnings.length ? job.warnings.map(w => w.message).join(" ") : `${job.newResultCount} novos resultados encontrados.`);
  const { rows } = await db.query<Row>(`with guard as materialized (
    select id from research_watch_searches where id=$14 for update
  ), finished as (
    update research_jobs set state=$4,lease_token=null,lease_until=null,
      finished_at=case when $4='queued' then null else $3::timestamptz end,available_at=case when $4='queued' then $5::timestamptz else available_at end,
      error_code=$6,error_message=$7,warnings=$8::jsonb,cursor=$9::jsonb,
      pages_used=$10,search_calls_used=$11,general_units_used=$12 where ${owned} and watch_id in (select id from guard) returning *
  ), notice as (
    insert into research_watch_notifications(id,watch_id,state,new_results,message,warnings,created_at)
    select id,watch_id,state,new_result_count,$13,warnings,$3 from finished
      where watch_id is not null and (new_result_count>0 or state in ('partial','failed') or error_code is not null)
    on conflict(id) do update set state=excluded.state,new_results=excluded.new_results,
      message=excluded.message,warnings=excluded.warnings,created_at=excluded.created_at,seen_at=null
    returning id
  ), advanced as (
    update research_watch_searches set last_run_at=$3,updated_at=$3
    where id in (select watch_id from finished where state<>'queued') returning id
  ) select * from finished`,
  [job.id, job.leaseToken, now, state, retryAt, errorCode, errorMessage, JSON.stringify(job.warnings), JSON.stringify(job.cursor),
    job.pagesUsed, job.searchCallsUsed, job.generalUnitsUsed, message, job.watchId]);
  return rows[0] ? watchJobView(rows[0]) : null;
}

/** Bounded recovery of workers killed on their last attempt. Partial rows survive. */
async function expireFinalAttempts(db: Db, clock: WatchClock) {
  const now = clock().toISOString();
  await db.query(`with guard as materialized (
    select w.id from research_watch_searches w where exists(select 1 from research_jobs j
      where j.watch_id=w.id and j.attempts>=j.max_attempts and ((j.state='running' and j.lease_until<=$1) or j.state='queued'))
      order by w.id for key share
  ), ended as (
    update research_jobs set state=case when result_count>0 then 'partial' else 'failed' end,
      lease_token=null,lease_until=null,finished_at=$1,error_code='attempt_limit',
      error_message='Execução interrompida; limite de tentativas atingido. Resultados parciais preservados.'
    where id in (select id from research_jobs where watch_id in (select id from guard) and attempts>=max_attempts and
      ((state='running' and lease_until<=$1) or state='queued') order by created_at limit 100 for update skip locked)
    returning *
  ) insert into research_watch_notifications(id,watch_id,state,new_results,message,warnings,created_at)
    select id,watch_id,state,new_result_count,error_message,warnings,$1 from ended where watch_id is not null
    on conflict(id) do update set state=excluded.state,message=excluded.message,seen_at=null`, [now]);
}

export async function processWatchQueue(db: Db, clock: WatchClock = () => new Date(), optionalYoutubeFactory?: WatchYoutubeFactory,
  options: WatchQueueOptions = {}): Promise<{ enqueued: number; processed: number; jobs: WatchJob[]; deadlineReached: boolean }> {
  const maxJobs = options.maxJobs ?? 2, maxRuntimeMs = options.maxRuntimeMs ?? 20_000;
  if (!Number.isInteger(maxJobs) || maxJobs < 1 || maxJobs > 10 || !Number.isInteger(maxRuntimeMs) || maxRuntimeMs < 100 || maxRuntimeMs > 90_000) {
    throw new WatchInputError("Use maxJobs de 1 a 10 e maxRuntimeMs de 100 a 90000.");
  }
  const started = performance.now(), deadline = new Date(clock().getTime() + maxRuntimeMs);
  let enqueued = 0;
  if (options.enqueueDue !== false) enqueued = await enqueueDueWatchSearches(db, clock, { deadlineMs: started + Math.min(5000, maxRuntimeMs / 4) });
  await expireFinalAttempts(db, clock);
  const jobs: WatchJob[] = [];
  for (let i = 0; i < maxJobs; i++) {
    const remaining = maxRuntimeMs - (performance.now() - started) - 50;
    if (remaining < 50) break;
    const job = await claimWatchJob(db, clock); if (!job) break;
    const controller = new AbortController();
    const remainingAfterClaim = Math.max(1, maxRuntimeMs - (performance.now() - started) - 50);
    const timer = setTimeout(() => controller.abort(), Math.min(remainingAfterClaim, job.timeoutSeconds * 1000));
    let state: WatchJobState, code: string | null = null, message: string | null = null;
    try {
      state = await executeJob(db, job, clock, controller.signal, optionalYoutubeFactory, deadline);
    } catch (error) {
      if (error instanceof WatchStopped) { continue; }
      if (error instanceof QuotaExceededError) {
        state = "partial"; code = "quota_exceeded";
        message = `Cota ${error.bucket === "search" ? "de buscas" : "geral"} indisponível. Resultados e progresso preservados.`;
      } else {
        const retryable = error instanceof WatchTimeout || !(error instanceof WatchInputError || error instanceof WatchIssue) || (error instanceof WatchIssue && error.retryable);
        state = retryable && job.attempts < job.maxAttempts ? "queued" : job.resultCount > 0 ? "partial" : "failed";
        code = error instanceof WatchTimeout ? "timeout" : error instanceof WatchInputError ? "invalid_criteria" : error instanceof WatchIssue ? error.code : "collection_failed";
        // Never persist provider errors/URLs: they may contain credentials.
        message = error instanceof WatchTimeout ? "Prazo da execução atingido; o progresso foi preservado."
          : error instanceof WatchInputError || error instanceof WatchIssue ? error.message : "Falha temporária na coleta; o progresso foi preservado.";
      }
      addWarning(job, code, message);
    } finally { clearTimeout(timer); }
    const finished = await finish(db, job, clock, state, code, message);
    if (finished) jobs.push(finished);
  }
  return { enqueued, processed: jobs.length, jobs, deadlineReached: performance.now() - started >= maxRuntimeMs - 100 };
}

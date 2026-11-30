import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Db } from "../db/client";

const MICROS = 1_000_000;
const UUID = z.uuid();
const ProjectId = z.number().int().min(1).max(2_147_483_647);
const STATES = ["queued", "leased", "succeeded", "failed", "cancelled"] as const;
const State = z.enum(STATES);
const Money = z.number().finite().min(0).max(1000).refine(n => Math.abs(n * MICROS - Math.round(n * MICROS)) < 0.000001);
const secretOrBinary = /data:[^\s]*;base64|\bbase64\s*[:,]|\bBearer\s+[\w.-]{16,}|\bsk-[\w-]{16,}|\b(?:api[_ -]?key|authorization|password|secret|token)\s*[:=]\s*\S+/i;
const Text = (max: number) => z.string().trim().min(1).max(max).refine(v => !secretOrBinary.test(v));
const Label = Text(100).refine(v => /^[\p{L}\p{N} ._:/-]+$/u.test(v));
const Ref = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("thumbnail-version"), id: UUID }).strict(),
  z.object({ kind: z.literal("scene-media"), id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/) }).strict(),
]);
export type CreationRef = z.infer<typeof Ref>;

const Thumbnail = z.object({
  projectId: ProjectId.optional(),
  videoId: z.string().regex(/^[\w-]{11}$/).optional(),
  parentId: UUID.optional(),
  variant: Label,
  url: z.string().max(2000),
  prompt: Text(6000).optional(),
  brief: Text(2000).optional(),
  provider: Label,
  model: Label,
  status: z.enum(["draft", "ready", "failed", "archived"]),
}).strict().refine(v => v.projectId !== undefined || v.videoId !== undefined)
  .refine(v => v.prompt !== undefined || v.brief !== undefined);

const Enqueue = z.object({
  projectId: ProjectId,
  refs: z.array(Ref).max(200),
  budget: z.object({ currency: z.literal("USD"), maxCostUsd: Money, estimatedCostUsd: Money }).strict()
    .refine(v => v.estimatedCostUsd <= v.maxCostUsd),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
}).strict();
const Worker = z.object({ workerId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/) }).strict();
const Completion = z.discriminatedUnion("status", [
  z.object({ status: z.literal("succeeded"), costUsd: Money, mediaUrl: z.string().max(2000),
    mimeType: z.literal("video/mp4"), bytes: z.number().int().min(1).max(10_000_000_000) }).strict(),
  z.object({ status: z.literal("failed"), costUsd: Money,
    errorCode: z.enum(["render_failed", "storage_failed", "budget_exceeded", "input_unavailable"]) }).strict(),
]);

interface Config {
  mode: "disabled" | "queue-only" | "worker";
  token: string | null;
  storagePrefixes: string[];
  maxCostUsd: number;
  leaseSeconds: number;
  jobTimeoutSeconds: number;
  maxAttempts: number;
  errors: string[];
}
interface ThumbnailRow {
  id: string; project_id: number | null; video_id: string | null; parent_id: string | null;
  variant: string; url: string; prompt: string | null; brief: string | null;
  provider: string; model: string; status: string; created_at: string | Date;
}
interface JobRow {
  id: string; project_id: number; project_revision: string;
  payload: { projectId: number; refs: CreationRef[] };
  max_cost_microusd: number; estimated_cost_microusd: number; actual_cost_microusd: number | null;
  status: typeof STATES[number]; idempotency_key: string; request_hash: string;
  attempts: number; max_attempts: number; worker_id: string | null; lease_token_hash: string | null;
  lease_expires_at: string | Date | null; attempt_deadline_at: string | Date | null;
  completion_hash: string | null; media_url: string | null; media_bytes: number | null;
  error_code: string | null; created_at: string | Date; updated_at: string | Date; completed_at: string | Date | null;
}
interface ProjectRow {
  id: number; title: string; script: string; settings: Record<string, unknown>;
  scenes: Record<string, unknown>[]; revision: string;
}
class CreationError extends Error {
  constructor(message: string, readonly status: 400 | 401 | 404 | 409 | 503 = 400) { super(message); }
}
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const hasControl = (v: string) => [...v].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const sameSecret = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a), "hex"), Buffer.from(hash(b), "hex"));
const iso = (v: string | Date | null) => v === null ? null : new Date(v).toISOString();
const revision = (alias: string) => `md5(jsonb_build_array(${alias}.title,${alias}.script,${alias}.settings,${alias}.scenes)::text)`;

/** Somente endereços estáveis: query strings podem carregar assinaturas/chaves. Não fazemos fetch. */
function publicHttps(value: string): URL | null {
  try {
    if (value !== value.trim() || /[\s\\]/u.test(value) || hasControl(value)) return null;
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.search || u.hash || isIP(host) ||
      host.includes(":") || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example|home|lan|onion)$/.test(host)) return null;
    // Rejeita também caminhos codificados que poderiam sair do prefixo no storage/adapter.
    const rawPath = value.slice(value.indexOf("/", value.indexOf("://") + 3));
    for (const part of rawPath.split("/")) {
      const decoded = decodeURIComponent(part);
      if (decoded === "." || decoded === ".." || /[%\\/?#]/u.test(decoded) || hasControl(decoded)) return null;
    }
    return u;
  } catch { return null; }
}

function config(): Config {
  const errors: string[] = [];
  const mode = process.env.GARIMPO_RENDER_MODE ?? "queue-only";
  if (!["disabled", "queue-only", "worker"].includes(mode)) errors.push("GARIMPO_RENDER_MODE");
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const n = process.env[name] === undefined ? fallback : Number(process.env[name]);
    if (!Number.isInteger(n) || n < min || n > max) { errors.push(name); return fallback; }
    return n;
  };
  const max = Money.safeParse(Number(process.env.GARIMPO_RENDER_MAX_COST_USD ?? "0"));
  if (!max.success) errors.push("GARIMPO_RENDER_MAX_COST_USD");
  const storagePrefixes = (process.env.GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES ?? "").split(",").filter(Boolean).flatMap(value => {
    const url = publicHttps(value.trim());
    if (!url || url.pathname === "/" || !url.pathname.endsWith("/")) { errors.push("GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES"); return []; }
    return [url.href];
  });
  const token = process.env.GARIMPO_RENDER_WORKER_TOKEN?.trim();
  if (token && (token.length < 32 || token.length > 256 || !/^[A-Za-z0-9_-]+$/.test(token))) errors.push("GARIMPO_RENDER_WORKER_TOKEN");
  return {
    mode: ["disabled", "queue-only", "worker"].includes(mode) ? mode as Config["mode"] : "disabled",
    token: token && !errors.includes("GARIMPO_RENDER_WORKER_TOKEN") ? token : null,
    storagePrefixes: [...new Set(storagePrefixes)], maxCostUsd: max.success ? max.data : 0,
    leaseSeconds: integer("GARIMPO_RENDER_LEASE_SECONDS", 120, 30, 600),
    jobTimeoutSeconds: integer("GARIMPO_RENDER_JOB_TIMEOUT_SECONDS", 3600, 60, 86_400),
    maxAttempts: integer("GARIMPO_RENDER_MAX_ATTEMPTS", 3, 1, 5), errors,
  };
}
function storageUrl(value: string, cfg: Config): boolean {
  const u = publicHttps(value);
  return Boolean(u && cfg.storagePrefixes.some(prefix => u.href.startsWith(prefix)));
}
function thumbnailUrl(value: string, cfg: Config): boolean {
  const u = publicHttps(value);
  return Boolean(u && ((u.hostname === "i.ytimg.com" && /^\/vi(?:_webp)?\/[\w-]{11}\/[\w.-]+$/.test(u.pathname)) ||
    ["yt3.ggpht.com", "yt3.googleusercontent.com"].includes(u.hostname) || storageUrl(value, cfg)));
}
function toThumbnail(r: ThumbnailRow) {
  return { id: r.id, projectId: r.project_id, videoId: r.video_id, parentId: r.parent_id, variant: r.variant,
    url: r.url, prompt: r.prompt, brief: r.brief, provider: r.provider, model: r.model, status: r.status, createdAt: iso(r.created_at) };
}
function toJob(r: JobRow) {
  return { id: r.id, projectId: r.project_id, projectRevision: r.project_revision, payload: r.payload,
    budget: { currency: "USD", maxCostUsd: r.max_cost_microusd / MICROS, estimatedCostUsd: r.estimated_cost_microusd / MICROS },
    actualCostUsd: r.actual_cost_microusd === null ? null : r.actual_cost_microusd / MICROS,
    status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts, leaseExpiresAt: iso(r.lease_expires_at),
    attemptDeadlineAt: iso(r.attempt_deadline_at), mediaUrl: r.media_url, mediaBytes: r.media_bytes,
    // Um callback é declaração do worker autenticado, não uma inspeção do arquivo ou da cobrança.
    mediaVerified: false, costSource: "worker-declared", errorCode: r.error_code,
    createdAt: iso(r.created_at), updatedAt: iso(r.updated_at), completedAt: iso(r.completed_at) };
}
export type ThumbnailVersionContract = ReturnType<typeof toThumbnail>;
export type RenderJobContract = ReturnType<typeof toJob>;
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new CreationError("Dados inválidos para o contrato de criação.");
  return result.data;
}
const json = (c: Context) => c.req.json().catch(() => null) as Promise<unknown>;
const route = (fn: (c: Context) => Promise<Response>) => async (c: Context) => {
  c.header("Cache-Control", "private, no-store");
  try { return await fn(c); } catch (error) {
    if (error instanceof CreationError) return c.json({ error: error.message }, error.status);
    if (["23503", "23001"].includes((error as { code?: string }).code ?? "")) return c.json({ error: "Há referências em uso ou o contexto foi removido. Atualize a lista." }, 409);
    // Nunca retorna mensagens do driver (SQL/URLs/segredos podem estar nos detalhes).
    return c.json({ error: "Não foi possível persistir a operação de criação." }, 500);
  }
};

async function readProject(db: Db, id: number): Promise<ProjectRow> {
  const r = (await db.query<ProjectRow>(`select p.id,p.title,p.script,p.settings,p.scenes,${revision("p")} as revision from studio_projects p where p.id=$1`, [id])).rows[0];
  if (!r) throw new CreationError("Projeto não encontrado.", 404);
  return r;
}

/** Resolve IDs já pertencentes ao projeto. URLs só aparecem no manifesto autenticado, nunca no payload. */
async function resolveRefs(db: Db, p: ProjectRow, refs: CreationRef[], cfg: Config) {
  const thumbnails = refs.filter(r => r.kind === "thumbnail-version").map(r => r.id);
  const versions = thumbnails.length ? (await db.query<ThumbnailRow>("select * from thumbnail_versions where id=any($1::uuid[]) and project_id=$2 and status='ready'", [thumbnails, p.id])).rows : [];
  return refs.map(ref => {
    let url: unknown;
    if (ref.kind === "thumbnail-version") url = versions.find(v => v.id === ref.id)?.url;
    else {
      const scene = Array.isArray(p.scenes) ? p.scenes.find(s => s.id === ref.id) : undefined;
      const media = scene?.media as Record<string, unknown> | undefined;
      url = media?.downloadUrl;
    }
    if (typeof url !== "string" || !(ref.kind === "thumbnail-version" ? thumbnailUrl(url, cfg) : storageUrl(url, cfg))) {
      throw new CreationError("Referência indisponível: use uma versão pronta do projeto ou mídia do projeto em storage público aprovado.", 409);
    }
    return { ...ref, url };
  });
}

/**
 * Montar em app protegido pela autenticação do painel. Os endpoints de worker exigem TAMBÉM
 * GARIMPO_RENDER_WORKER_TOKEN; Basic/MCP/CRON nunca substituem esse token.
 * Não instala middleware global, não executa provedores e não altera o estúdio existente.
 */
export function registerThumbnailHistoryRoutes(app: Hono, db: Db, clock: () => Date) {
  const limited = bodyLimit({ maxSize: 32_768, onError: c => c.json({ error: "Conteúdo acima do limite." }, 413) });
  const id = (c: Context) => parse(UUID, c.req.param("id"));

  app.get("/api/thumbnail-versions", route(async c => {
    const filter = parse(z.object({ projectId: z.coerce.number().pipe(ProjectId).optional(), videoId: z.string().regex(/^[\w-]{11}$/).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50) }).strict(), c.req.query());
    const rows = (await db.query<ThumbnailRow>(`select * from thumbnail_versions where ($1::int is null or project_id=$1)
      and ($2::text is null or video_id=$2) order by created_at desc,id desc limit $3`, [filter.projectId ?? null, filter.videoId ?? null, filter.limit])).rows;
    return c.json({ items: rows.map(toThumbnail) });
  }));
  app.post("/api/thumbnail-versions", limited, route(async c => {
    const data = parse(Thumbnail, await json(c));
    if (!thumbnailUrl(data.url, config())) throw new CreationError("URL de thumb inválida. Use HTTPS público do YouTube ou de um prefixo de storage aprovado, sem query/credenciais.");
    if (data.projectId) await readProject(db, data.projectId);
    if (data.videoId && !(await db.query(`select 1 from videos where video_id=$1 union all select 1 from discovery_bookmarks where kind='video' and id=$1 limit 1`, [data.videoId])).rows.length) {
      throw new CreationError("Vídeo não pertence às referências salvas ou analisadas.", 404);
    }
    if (data.parentId && !(await db.query(`select 1 from thumbnail_versions where id=$1 and project_id is not distinct from $2::int
      and video_id is not distinct from $3::text`, [data.parentId, data.projectId ?? null, data.videoId ?? null])).rows.length) {
      throw new CreationError("A versão de origem deve pertencer ao mesmo projeto/vídeo.", 409);
    }
    const rows = (await db.query<ThumbnailRow>(`insert into thumbnail_versions(id,project_id,video_id,parent_id,variant,url,prompt,brief,provider,model,status,created_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, [randomUUID(), data.projectId ?? null, data.videoId ?? null,
      data.parentId ?? null, data.variant, new URL(data.url).href, data.prompt ?? null, data.brief ?? null, data.provider, data.model, data.status, clock().toISOString()])).rows;
    return c.json({ version: toThumbnail(rows[0]!), generated: false }, 201);
  }));
  app.delete("/api/thumbnail-versions/:id", route(async c => {
    const rows = (await db.query("delete from thumbnail_versions where id=$1 returning id", [id(c)])).rows;
    if (!rows.length) throw new CreationError("Versão não encontrada.", 404);
    return c.json({ removed: true, remoteObjectDeleted: false });
  }));
}

/** Legacy worker contract, exercised in isolation for archived projects. */
export function registerArchivedRenderRoutes(app: Hono, db: Db, clock: () => Date) {
  const limited = bodyLimit({ maxSize: 32_768, onError: c => c.json({ error: "Conteúdo acima do limite." }, 413) });
  const workerAuth = (c: Context): Config => {
    const cfg = config();
    const header = c.req.header("X-Garimpo-Render-Token");
    const bearer = c.req.header("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
    if (!cfg.token || !(header || bearer) || (header && bearer && header !== bearer) || !sameSecret(header ?? bearer!, cfg.token)) {
      c.header("WWW-Authenticate", "Bearer");
      throw new CreationError("Token do worker necessário.", 401);
    }
    if (cfg.errors.length) throw new CreationError("Configuração do worker inválida. Consulte o status de criação.", 503);
    return cfg;
  };
  const id = (c: Context) => parse(UUID, c.req.param("id"));
  const leaseHash = (c: Context) => {
    const lease = c.req.header("X-Garimpo-Render-Lease");
    if (!lease || !/^[A-Za-z0-9_-]{43}$/.test(lease)) throw new CreationError("Lease necessário.", 409);
    return hash(lease);
  };
  const readJob = async (jobId: string) => {
    const job = (await db.query<JobRow>("select * from render_jobs where id=$1", [jobId])).rows[0];
    if (!job) throw new CreationError("Job não encontrado.", 404);
    return job;
  };
  const activeJob = async (c: Context) => {
    const job = await readJob(id(c));
    if (job.status !== "leased" || job.lease_token_hash !== leaseHash(c) ||
      new Date(job.lease_expires_at!).getTime() <= clock().getTime() || new Date(job.attempt_deadline_at!).getTime() <= clock().getTime()) {
      throw new CreationError("Lease expirado, substituído ou job finalizado.", 409);
    }
    return job;
  };

  app.get("/api/creation/status", route(async c => {
    const cfg = config();
    const missingDependencies = ["worker_runtime_not_verified", "storage_upload_adapter_not_verified"];
    if (!cfg.token) missingDependencies.push("render_worker_token");
    if (!cfg.storagePrefixes.length) missingDependencies.push("public_storage_prefix");
    if (cfg.mode !== "worker") missingDependencies.push("worker_mode_not_enabled");
    if (cfg.errors.length) missingDependencies.push("invalid_configuration");
    return c.json({
      capabilities: { thumbnailHistory: true, renderQueue: true, workerContract: true, providerExecution: false, cloudRender: false },
      missingDependencies,
      configuration: { mode: cfg.mode, enqueueEnabled: cfg.mode !== "disabled" && !cfg.errors.length,
        workerTokenConfigured: Boolean(cfg.token), storagePrefixesConfigured: cfg.storagePrefixes.length,
        workerDeploymentVerified: false, storageUploadVerified: false, errors: [...new Set(cfg.errors)] },
      limits: { currency: "USD", maxCostUsdPerJob: cfg.maxCostUsd, defaultMaxCostUsd: 0, budgetSource: "declared-not-provider-billing",
        leaseSeconds: cfg.leaseSeconds, jobTimeoutSeconds: cfg.jobTimeoutSeconds, maxAttempts: cfg.maxAttempts, paidJobMaxAttempts: 1 },
      persistence: { database: db.kind, requiresMigrations: true },
      notes: ["Registrar uma referência não gera uma imagem.", "Fila persistida não comprova worker contratado nem storage conectado.",
        "Zero por padrão; o worker deve recusar qualquer execução acima do orçamento declarado."] });
  }));

  app.get("/api/render-jobs", route(async c => {
    const filter = parse(z.object({ projectId: z.coerce.number().pipe(ProjectId).optional(), status: State.optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50) }).strict(), c.req.query());
    const rows = (await db.query<JobRow>(`select * from render_jobs where ($1::int is null or project_id=$1)
      and ($2::text is null or status=$2) order by created_at desc,id desc limit $3`, [filter.projectId ?? null, filter.status ?? null, filter.limit])).rows;
    return c.json({ items: rows.map(toJob) });
  }));
  app.post("/api/render-jobs", limited, route(async c => {
    const data = parse(Enqueue, await json(c));
    data.refs.sort((a, b) => (a.kind + a.id).localeCompare(b.kind + b.id));
    if (new Set(data.refs.map(r => r.kind + ":" + r.id)).size !== data.refs.length) throw new CreationError("Referências repetidas.");
    const requestHash = hash(JSON.stringify({ projectId: data.projectId, refs: data.refs, budget: data.budget }));
    const existing = async () => {
      const r = (await db.query<JobRow>("select * from render_jobs where idempotency_key=$1", [data.idempotencyKey])).rows[0];
      if (r && r.request_hash !== requestHash) throw new CreationError("Chave de idempotência já usada por outro pedido.", 409);
      return r;
    };
    const prior = await existing();
    if (prior) return c.json({ job: toJob(prior), replayed: true, executionAvailable: false });
    const cfg = config();
    if (cfg.mode === "disabled" || cfg.errors.length) throw new CreationError("Fila desativada ou configuração inválida.", 503);
    if (data.budget.maxCostUsd > cfg.maxCostUsd) throw new CreationError("Orçamento maior que o teto configurado por job.", 409);
    const project = await readProject(db, data.projectId);
    await resolveRefs(db, project, data.refs, cfg);
    const thumbnailIds = data.refs.filter(r => r.kind === "thumbnail-version").map(r => r.id);
    const rows = (await db.query<JobRow>(`with inserted as (
      insert into render_jobs(id,project_id,project_revision,payload,max_cost_microusd,estimated_cost_microusd,idempotency_key,request_hash,max_attempts,created_at,updated_at)
      select $1,p.id,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$9 from studio_projects p where p.id=$10 and ${revision("p")}=$2
      on conflict(idempotency_key) do nothing returning *
    ), linked as (
      insert into render_job_thumbnail_refs(job_id,version_id) select inserted.id,ref from inserted cross join unnest($11::uuid[]) ref returning job_id
    ) select inserted.* from inserted`, [randomUUID(), project.revision, JSON.stringify({ projectId: data.projectId, refs: data.refs }),
      Math.round(data.budget.maxCostUsd * MICROS), Math.round(data.budget.estimatedCostUsd * MICROS), data.idempotencyKey, requestHash,
      data.budget.maxCostUsd > 0 ? 1 : cfg.maxAttempts, clock().toISOString(), project.id, thumbnailIds])).rows;
    const job = rows[0] ?? await existing();
    if (!job) throw new CreationError("Projeto mudou durante o pedido. Atualize antes de tentar novamente.", 409);
    return c.json({ job: toJob(job), replayed: !rows.length, executionAvailable: false }, rows.length ? 202 : 200);
  }));

  app.post("/api/render-jobs/claim", limited, route(async c => {
    const cfg = workerAuth(c); // Antes de qualquer consulta ou mutação da fila.
    const data = parse(Worker, await json(c));
    if (cfg.mode !== "worker" || !cfg.storagePrefixes.length) throw new CreationError("Ative modo worker e configure storage público antes de assumir jobs.", 503);
    const now = clock().toISOString();
    // Jobs com possível custo não são repetidos após perda de lease: custo anterior é desconhecido.
    await db.query(`update render_jobs set status='failed',error_code=case when max_cost_microusd>0 then 'lease_expired_cost_unknown' else 'attempts_exhausted' end,
      updated_at=$1,completed_at=$1 where status='leased' and (lease_expires_at<=$1 or attempt_deadline_at<=$1) and (attempts>=max_attempts or max_cost_microusd>0)`, [now]);
    await db.query(`update render_jobs j set status='failed',error_code='project_changed',updated_at=$1,completed_at=$1
      from studio_projects p where j.project_id=p.id and j.project_revision<>${revision("p")}
      and (j.status='queued' or (j.status='leased' and (j.lease_expires_at<=$1 or j.attempt_deadline_at<=$1)))`, [now]);
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(clock().getTime() + Math.min(cfg.leaseSeconds, cfg.jobTimeoutSeconds) * 1000).toISOString();
    const deadline = new Date(clock().getTime() + cfg.jobTimeoutSeconds * 1000).toISOString();
    const rows = (await db.query<JobRow>(`with candidate as (
      select j.id from render_jobs j join studio_projects p on p.id=j.project_id
      where (j.status='queued' or (j.status='leased' and (j.lease_expires_at<=$1 or j.attempt_deadline_at<=$1)))
      and j.attempts<j.max_attempts and (j.max_cost_microusd=0 or j.attempts=0)
      and j.max_cost_microusd<=$6 and j.project_revision=${revision("p")}
      order by j.created_at,j.id limit 1 for update of j skip locked
    ) update render_jobs j set status='leased',attempts=j.attempts+1,worker_id=$2,lease_token_hash=$3,
      lease_expires_at=$4,attempt_deadline_at=$5,updated_at=$1 from candidate where j.id=candidate.id returning j.*`,
    [now, data.workerId, hash(token), expires, deadline, Math.round(cfg.maxCostUsd * MICROS)])).rows;
    const job = rows[0];
    return c.json(job ? { job: toJob(job), lease: { token, expiresAt: iso(job.lease_expires_at), heartbeatAfterSeconds: Math.floor(cfg.leaseSeconds / 3) } } : { job: null });
  }));

  app.get("/api/render-jobs/:id/input", route(async c => {
    const cfg = workerAuth(c);
    const job = await activeJob(c);
    const project = await readProject(db, job.project_id);
    if (project.revision !== job.project_revision) throw new CreationError("Projeto mudou após o enqueue. Crie um novo job.", 409);
    const refs = await resolveRefs(db, project, job.payload.refs, cfg);
    // Não exporta settings arbitrários, URLs de outras mídias nem nomes/caminhos de arquivos locais.
    return c.json({ projectId: project.id, projectRevision: project.revision,
      project: { id: project.id, title: project.title, script: project.script,
        format: project.settings.format, quality: project.settings.quality, language: project.settings.language,
        captions: project.settings.captions, aiLabel: project.settings.aiLabel,
        scenes: (Array.isArray(project.scenes) ? project.scenes : []).map(s => ({ id: s.id, text: s.text, headline: s.headline, kind: s.kind, durationSec: s.durationSec })) }, refs });
  }));
  app.post("/api/render-jobs/:id/heartbeat", limited, route(async c => {
    const cfg = workerAuth(c);
    const jobId = id(c), lease = leaseHash(c), now = clock().toISOString();
    parse(z.object({}).strict(), await json(c));
    const rows = (await db.query<JobRow>(`update render_jobs set lease_expires_at=least($4::timestamptz,attempt_deadline_at),updated_at=$3
      where id=$1 and status='leased' and lease_token_hash=$2 and lease_expires_at>$3 and attempt_deadline_at>$3 returning *`,
    [jobId, lease, now, new Date(clock().getTime() + cfg.leaseSeconds * 1000).toISOString()])).rows;
    if (!rows[0]) throw new CreationError("Lease expirado, substituído ou job finalizado.", 409);
    return c.json({ leaseExpiresAt: iso(rows[0].lease_expires_at), attemptDeadlineAt: iso(rows[0].attempt_deadline_at) });
  }));
  app.post("/api/render-jobs/:id/callback", limited, route(async c => {
    const cfg = workerAuth(c);
    const jobId = id(c), lease = leaseHash(c);
    const data = parse(Completion, await json(c));
    if (data.status === "succeeded") {
      const u = publicHttps(data.mediaUrl);
      if (!u || !storageUrl(data.mediaUrl, cfg) || !cfg.storagePrefixes.some(prefix => u.href.startsWith(`${prefix}renders/${jobId}/`)) || !/\.mp4$/i.test(u.pathname)) {
        throw new CreationError("Resultado deve ser MP4 no prefixo de storage aprovado, dentro de renders/<jobId>/.");
      }
      data.mediaUrl = u.href;
    }
    const digest = hash(JSON.stringify(data));
    const job = await readJob(jobId);
    if (job.lease_token_hash !== lease) throw new CreationError("Lease substituído ou inválido.", 409);
    if (job.completion_hash) {
      if (job.completion_hash !== digest) throw new CreationError("Job já finalizado com outro resultado.", 409);
      return c.json({ job: toJob(job), replayed: true });
    }
    const cost = Math.round(data.costUsd * MICROS);
    if (cost > job.max_cost_microusd) throw new CreationError("Custo declarado excede o orçamento do job.", 409);
    const project = await readProject(db, job.project_id);
    if (project.revision !== job.project_revision) throw new CreationError("Projeto mudou após o enqueue.", 409);
    const now = clock().toISOString();
    const rows = (await db.query<JobRow>(`update render_jobs set status=$4,actual_cost_microusd=$5,media_url=$6,media_bytes=$7,error_code=$8,
      completion_hash=$9,updated_at=$3,completed_at=$3 where id=$1 and status='leased' and lease_token_hash=$2
      and lease_expires_at>$3 and attempt_deadline_at>$3
      and exists(select 1 from studio_projects p where p.id=render_jobs.project_id and render_jobs.project_revision=${revision("p")}) returning *`, [jobId, lease, now, data.status, cost,
      data.status === "succeeded" ? data.mediaUrl : null, data.status === "succeeded" ? data.bytes : null,
      data.status === "failed" ? data.errorCode : null, digest])).rows;
    if (!rows[0]) {
      const current = await readJob(jobId);
      if (current.lease_token_hash === lease && current.completion_hash === digest) return c.json({ job: toJob(current), replayed: true });
      throw new CreationError("Lease expirado, substituído ou job finalizado.", 409);
    }
    return c.json({ job: toJob(rows[0]), replayed: false });
  }));
  app.get("/api/render-jobs/:id", route(async c => c.json({ job: toJob(await readJob(id(c))) })));
  app.post("/api/render-jobs/:id/cancel", limited, route(async c => {
    parse(z.object({}).strict(), await json(c));
    const rows = (await db.query<JobRow>(`update render_jobs set status='cancelled',updated_at=$2,completed_at=$2 where id=$1 and status='queued' returning *`, [id(c), clock().toISOString()])).rows;
    if (!rows[0]) throw new CreationError("Só é possível cancelar um job aguardando execução.", 409);
    return c.json({ job: toJob(rows[0]) });
  }));
  app.delete("/api/render-jobs/:id", route(async c => {
    // Não remove um lease vencido: antes ele deve ser reconciliado por um claim autenticado.
    const rows = (await db.query("delete from render_jobs where id=$1 and status<>'leased' returning id", [id(c)])).rows;
    if (!rows.length) throw new CreationError("Job inexistente ou ainda em execução.", 409);
    return c.json({ removed: true, remoteObjectDeleted: false });
  }));
}

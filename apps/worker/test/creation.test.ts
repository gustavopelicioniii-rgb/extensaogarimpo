import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createProject } from "../src/studio/repo";
import { registerArchivedRenderRoutes, registerThumbnailHistoryRoutes, type RenderJobContract, type ThumbnailVersionContract } from "../src/server/creation";

let db: Db, app: Hono, now: Date, projectId: number;
const TOKEN = "worker_test_secret_".repeat(3);
const PREFIX = "https://media.garimpo.dev/assets/";
const THUMB = "https://i.ytimg.com/vi/example1234/hqdefault.jpg";
const envNames = ["GARIMPO_RENDER_MODE", "GARIMPO_RENDER_WORKER_TOKEN", "GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES",
  "GARIMPO_RENDER_MAX_COST_USD", "GARIMPO_RENDER_LEASE_SECONDS", "GARIMPO_RENDER_JOB_TIMEOUT_SECONDS", "GARIMPO_RENDER_MAX_ATTEMPTS"];
const worker = { "X-Garimpo-Render-Token": TOKEN };
type Claim = { job: RenderJobContract; lease: { token: string; expiresAt: string } };
const read = <T>(response: Response) => response.json() as Promise<T>;
function freshApp() { const a = new Hono(); registerThumbnailHistoryRoutes(a, db, () => now); registerArchivedRenderRoutes(a, db, () => now); return a; }
const request = (path: string, body?: unknown, method = "POST", headers: Record<string, string> = {}) => app.request(`http://localhost${path}`, {
  method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const get = (path: string, headers: Record<string, string> = {}) => request(path, undefined, "GET", headers);
const thumbnail = (extra: Record<string, unknown> = {}) => ({ projectId, url: THUMB, brief: "Nova composição para meu canal", variant: "A", provider: "manual", model: "reference", status: "ready", ...extra });
async function version(extra: Record<string, unknown> = {}) {
  const r = await request("/api/thumbnail-versions", thumbnail(extra));
  expect(r.status).toBe(201);
  return (await read<{ version: ThumbnailVersionContract }>(r)).version;
}
const enqueueData = (extra: Record<string, unknown> = {}) => ({ projectId, refs: [],
  budget: { currency: "USD", maxCostUsd: 0, estimatedCostUsd: 0 }, idempotencyKey: randomUUID(), ...extra });
async function enqueue(extra: Record<string, unknown> = {}) {
  const r = await request("/api/render-jobs", enqueueData(extra));
  expect(r.status).toBe(202);
  return (await read<{ job: RenderJobContract }>(r)).job;
}
async function claim() {
  const r = await request("/api/render-jobs/claim", { workerId: "worker-1" }, "POST", worker);
  expect(r.status).toBe(200);
  const data = await read<Claim>(r);
  expect(data.job).not.toBeNull();
  return data;
}
const leaseHeaders = (lease: Claim["lease"]) => ({ ...worker, "X-Garimpo-Render-Lease": lease.token });
const completion = (job: RenderJobContract, extra: Record<string, unknown> = {}) => ({ status: "succeeded", costUsd: 0,
  mediaUrl: `${PREFIX}renders/${job.id}/result.mp4`, mimeType: "video/mp4", bytes: 5000, ...extra });

beforeAll(async () => { db = await openMemoryDb(); await migrate(db); }, 45_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  envNames.forEach(name => vi.stubEnv(name, undefined));
  vi.stubEnv("GARIMPO_RENDER_MODE", "worker");
  vi.stubEnv("GARIMPO_RENDER_WORKER_TOKEN", TOKEN);
  vi.stubEnv("GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES", PREFIX);
  now = new Date("2026-11-18T12:00:00.000Z");
  await db.exec("truncate render_job_thumbnail_refs, render_jobs, thumbnail_versions, studio_projects cascade");
  projectId = (await createProject(db, "Meu documentário")).id;
  app = freshApp();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("informa capacidades reais sem expor tokens, URLs de storage, chaves ou alegar nuvem pronta", async () => {
  vi.stubEnv("OPENAI_API_KEY", "sk-THIS_MUST_NOT_APPEAR_IN_STATUS");
  vi.stubEnv("GARIMPO_MCP_TOKEN", "mcp-does-not-authorize-worker");
  vi.stubEnv("GARIMPO_RENDER_MODE", undefined);
  vi.stubEnv("GARIMPO_RENDER_WORKER_TOKEN", undefined);
  vi.stubEnv("GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES", undefined);
  let r = await get("/api/creation/status");
  expect(r.headers.get("cache-control")).toContain("no-store");
  expect(await r.json()).toMatchObject({ capabilities: { thumbnailHistory: true, renderQueue: true, cloudRender: false, providerExecution: false },
    configuration: { mode: "queue-only", enqueueEnabled: true, workerTokenConfigured: false, storageUploadVerified: false },
    limits: { maxCostUsdPerJob: 0, paidJobMaxAttempts: 1 }, missingDependencies: expect.arrayContaining(["render_worker_token", "public_storage_prefix", "worker_runtime_not_verified"]) });
  vi.stubEnv("GARIMPO_RENDER_WORKER_TOKEN", TOKEN);
  vi.stubEnv("GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES", PREFIX);
  vi.stubEnv("GARIMPO_RENDER_MODE", "worker");
  r = await get("/api/creation/status");
  const text = await r.text();
  expect(text).toContain('"cloudRender":false');
  for (const secret of [TOKEN, PREFIX, "sk-THIS_MUST_NOT_APPEAR_IN_STATUS", "mcp-does-not-authorize-worker"]) expect(text).not.toContain(secret);
});

it("persiste versões entre registros de rotas, filtra contexto, preserva linhagem e protege pais", async () => {
  const parent = await version({ prompt: "Uma estrada iluminada", variant: "original" });
  now = new Date(now.getTime() + 1000);
  const child = await version({ parentId: parent.id, variant: "B", provider: "openai", model: "imported-result", url: PREFIX + "thumbs/new.png" });
  app = freshApp();
  const items = (await read<{ items: ThumbnailVersionContract[] }>(await get(`/api/thumbnail-versions?projectId=${projectId}`))).items;
  expect(items.map(v => v.id)).toEqual([child.id, parent.id]);
  expect(items[0]).toMatchObject({ parentId: parent.id, brief: "Nova composição para meu canal", variant: "B", status: "ready" });
  expect((await get("/api/thumbnail-versions?limit=101")).status).toBe(400);
  expect((await request(`/api/thumbnail-versions/${parent.id}`, undefined, "DELETE")).status).toBe(409);
  expect(await (await request(`/api/thumbnail-versions/${child.id}`, undefined, "DELETE")).json()).toEqual({ removed: true, remoteObjectDeleted: false });
  expect((await request(`/api/thumbnail-versions/${parent.id}`, undefined, "DELETE")).status).toBe(200);
  expect((await request(`/api/thumbnail-versions/${parent.id}`, undefined, "DELETE")).status).toBe(404);
});

it("recusa URLs privadas, assinadas, hosts/caminhos falsos, binários e campos de segredo", async () => {
  const urls = ["http://i.ytimg.com/vi/example1234/hqdefault.jpg", "https://127.0.0.1/a.png", "https://2130706433/a.png", "https://[::1]/a.png",
    "https://localhost/a.png", "https://metadata.google.internal/a.png", "https://user:password@i.ytimg.com/vi/example1234/hqdefault.jpg",
    "https://i.ytimg.com.evil.dev/vi/example1234/hqdefault.jpg", "https://public-but-unapproved.dev/a.png", PREFIX + "../private/a.png",
    PREFIX + "%2e%2e/private/a.png", PREFIX + "%252e%252e/private/a.png", PREFIX + "thumb.png?token=secret", PREFIX + "thumb.png#secret",
    "data:image/png;base64,aW1hZ2U=", "https://media.garimpo.dev/assets-elsewhere/a.png", "https://media.garimpo.dev:444/assets/a.png"];
  for (const url of urls) expect((await request("/api/thumbnail-versions", thumbnail({ url }))).status, url).toBe(400);
  for (const extra of [{ imageBase64: "aW1hZ2U=" }, { apiKey: "private" }, { prompt: "data:image/png;base64,aW1hZ2U=" }, { brief: "api_key=private" }]) {
    expect((await request("/api/thumbnail-versions", thumbnail(extra))).status).toBe(400);
  }
  expect((await db.query("select * from thumbnail_versions")).rows).toHaveLength(0);
});

it("exige contexto existente, origem compatível e limita o tamanho do corpo", async () => {
  expect((await request("/api/thumbnail-versions", thumbnail({ projectId: 2_147_483_647 }))).status).toBe(404);
  expect((await request("/api/thumbnail-versions", { ...thumbnail(), projectId: undefined, videoId: "unknown1234" })).status).toBe(404);
  await db.query("insert into discovery_bookmarks(kind,id,data) values('video','example1234','{}'::jsonb)");
  expect((await request("/api/thumbnail-versions", { ...thumbnail(), projectId: undefined, videoId: "example1234" })).status).toBe(201);
  const parent = await version();
  const other = (await createProject(db, "Outro")).id;
  expect((await request("/api/thumbnail-versions", thumbnail({ projectId: other, parentId: parent.id }))).status).toBe(409);
  expect((await request("/api/thumbnail-versions", thumbnail({ prompt: "x".repeat(40_000) }))).status).toBe(413);
});

it("enqueue idempotente e concorrente guarda apenas IDs/refs autorizadas e mantém FKs", async () => {
  const thumb = await version();
  const data = enqueueData({ refs: [{ kind: "thumbnail-version", id: thumb.id }] });
  const responses = await Promise.all(Array.from({ length: 6 }, () => request("/api/render-jobs", data)));
  expect(responses.map(r => r.status).sort()).toEqual([200, 200, 200, 200, 200, 202]);
  const jobs = await Promise.all(responses.map(r => read<{ job: RenderJobContract }>(r)));
  expect(new Set(jobs.map(r => r.job.id)).size).toBe(1);
  const job = jobs[0]!.job;
  expect(job.payload).toEqual({ projectId, refs: [{ kind: "thumbnail-version", id: thumb.id }] });
  expect(job.budget).toEqual({ currency: "USD", maxCostUsd: 0, estimatedCostUsd: 0 });
  expect((await request("/api/render-jobs", { ...data, refs: [] })).status).toBe(409);
  expect((await request(`/api/thumbnail-versions/${thumb.id}`, undefined, "DELETE")).status).toBe(409);
  expect((await request(`/api/render-jobs/${job.id}/cancel`, {})).status).toBe(200);
  expect((await request(`/api/render-jobs/${job.id}`, undefined, "DELETE")).status).toBe(200);
  expect((await request(`/api/thumbnail-versions/${thumb.id}`, undefined, "DELETE")).status).toBe(200);
});

it("recusa referências alheias, URLs soltas, atributos extras e custos fora dos tetos", async () => {
  const other = (await createProject(db, "Outro")).id;
  const thumb = await version({ projectId: other });
  expect((await request("/api/render-jobs", enqueueData({ refs: [{ kind: "thumbnail-version", id: thumb.id }] }))).status).toBe(409);
  expect((await request("/api/render-jobs", enqueueData({ refs: [{ kind: "scene-media", id: "absent" }] }))).status).toBe(409);
  for (const extra of [{ command: "ffmpeg" }, { refs: [{ kind: "url", id: "https://127.0.0.1/video" }] },
    { budget: { currency: "BRL", maxCostUsd: 0, estimatedCostUsd: 0 } },
    { budget: { currency: "USD", maxCostUsd: 0, estimatedCostUsd: 1 } },
    { budget: { currency: "USD", maxCostUsd: 0.0000001, estimatedCostUsd: 0 } }]) {
    expect((await request("/api/render-jobs", enqueueData(extra))).status).toBe(400);
  }
  expect((await request("/api/render-jobs", enqueueData({ budget: { currency: "USD", maxCostUsd: 0.01, estimatedCostUsd: 0 } }))).status).toBe(409);
  vi.stubEnv("GARIMPO_RENDER_MAX_COST_USD", "0.02");
  const job = await enqueue({ budget: { currency: "USD", maxCostUsd: 0.02, estimatedCostUsd: 0.015 } });
  expect(job.maxAttempts).toBe(1);
  expect(job.budget).toMatchObject({ maxCostUsd: 0.02, estimatedCostUsd: 0.015 });
});

it("exige token dedicado antes de tocar o banco e não aceita Basic/MCP como autorização", async () => {
  const spy = vi.spyOn(db, "query");
  const headersList: Record<string, string>[] = [{}, { Authorization: "Bearer mcp-does-not-authorize-worker" }, { Authorization: "Basic irrelevant" },
    { "X-Garimpo-Render-Token": "wrong" }, { ...worker, Authorization: "Bearer wrong" }];
  for (const headers of headersList) {
    expect((await request("/api/render-jobs/claim", { workerId: "w" }, "POST", headers)).status).toBe(401);
    expect((await request(`/api/render-jobs/${randomUUID()}/callback`, {}, "POST", headers)).status).toBe(401);
  }
  expect(spy).not.toHaveBeenCalled();
  vi.stubEnv("GARIMPO_RENDER_WORKER_TOKEN", undefined);
  expect((await request("/api/render-jobs/claim", { workerId: "w" }, "POST", worker)).status).toBe(401);
  expect(spy).not.toHaveBeenCalled();
});

it("claim é atômico, persiste entre apps e nunca expõe o hash ou token na listagem", async () => {
  const job = await enqueue();
  app = freshApp();
  const attempts = await Promise.all(Array.from({ length: 8 }, (_, i) => request("/api/render-jobs/claim", { workerId: `w${i}` }, "POST", worker)));
  const result = await Promise.all(attempts.map(r => read<Claim | { job: null }>(r)));
  expect(result.filter(r => r.job)).toHaveLength(1);
  const taken = result.find(r => r.job) as Claim;
  expect(taken.job.id).toBe(job.id);
  expect(taken.job).toMatchObject({ status: "leased", attempts: 1 });
  const list = await (await get("/api/render-jobs")).text();
  expect(list).not.toContain(taken.lease.token);
  expect(list).not.toContain("lease_token_hash");
  expect(list).not.toContain("request_hash");
  expect((await request(`/api/render-jobs/${job.id}`, undefined, "DELETE")).status).toBe(409);
  expect((await request(`/api/render-jobs/${job.id}/cancel`, {})).status).toBe(409);
});

it("heartbeat renova somente lease ativo e respeita deadline; lease antigo não finaliza job retomado", async () => {
  vi.stubEnv("GARIMPO_RENDER_LEASE_SECONDS", "30");
  vi.stubEnv("GARIMPO_RENDER_JOB_TIMEOUT_SECONDS", "60");
  await enqueue();
  const first = await claim();
  now = new Date(now.getTime() + 20_000);
  expect(await (await request(`/api/render-jobs/${first.job.id}/heartbeat`, {}, "POST", leaseHeaders(first.lease))).json())
    .toMatchObject({ leaseExpiresAt: "2026-11-18T12:00:50.000Z" });
  now = new Date(now.getTime() + 20_000);
  expect(await (await request(`/api/render-jobs/${first.job.id}/heartbeat`, {}, "POST", leaseHeaders(first.lease))).json())
    .toMatchObject({ leaseExpiresAt: "2026-11-18T12:01:00.000Z" });
  now = new Date(now.getTime() + 21_000);
  expect((await request(`/api/render-jobs/${first.job.id}/heartbeat`, {}, "POST", leaseHeaders(first.lease))).status).toBe(409);
  expect((await request(`/api/render-jobs/${first.job.id}/callback`, completion(first.job), "POST", leaseHeaders(first.lease))).status).toBe(409);
  const second = await claim();
  expect(second.job).toMatchObject({ id: first.job.id, attempts: 2 });
  expect((await request(`/api/render-jobs/${first.job.id}/callback`, completion(first.job), "POST", leaseHeaders(first.lease))).status).toBe(409);
  expect((await request(`/api/render-jobs/${second.job.id}/callback`, completion(second.job), "POST", leaseHeaders(second.lease))).status).toBe(200);
});

it("callback requer auth/lease, valida storage/custo e é idempotente inclusive em concorrência", async () => {
  await enqueue();
  const { job, lease } = await claim();
  expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job))).status).toBe(401);
  expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job), "POST", worker)).status).toBe(409);
  for (const mediaUrl of ["https://127.0.0.1/a.mp4", `${PREFIX}renders/${randomUUID()}/result.mp4`, `${PREFIX}renders/${job.id}/result.mp4?token=secret`,
    `${PREFIX}renders/${job.id}/%2e%2e/result.mp4`, `https://media.garimpo.dev/private/renders/${job.id}/result.mp4`]) {
    expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job, { mediaUrl }), "POST", leaseHeaders(lease))).status).toBe(400);
  }
  expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job, { costUsd: 0.01 }), "POST", leaseHeaders(lease))).status).toBe(409);
  const callbacks = await Promise.all(Array.from({ length: 4 }, () => request(`/api/render-jobs/${job.id}/callback`, completion(job), "POST", leaseHeaders(lease))));
  expect(callbacks.every(r => r.status === 200)).toBe(true);
  const data = await Promise.all(callbacks.map(r => read<{ replayed: boolean; job: RenderJobContract }>(r)));
  expect(data.filter(d => !d.replayed)).toHaveLength(1);
  expect(data[0]?.job).toMatchObject({ status: "succeeded", mediaVerified: false, actualCostUsd: 0 });
  now = new Date(now.getTime() + 10_000_000);
  expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job), "POST", leaseHeaders(lease))).status).toBe(200);
  expect((await request(`/api/render-jobs/${job.id}/callback`, completion(job, { bytes: 6000 }), "POST", leaseHeaders(lease))).status).toBe(409);
});

it("não repete execução com possível custo; encerra tentativas gratuitas esgotadas", async () => {
  vi.stubEnv("GARIMPO_RENDER_MAX_COST_USD", "1");
  const paid = await enqueue({ budget: { currency: "USD", maxCostUsd: 1, estimatedCostUsd: 0.5 } });
  await claim();
  now = new Date(now.getTime() + 121_000);
  expect(await (await request("/api/render-jobs/claim", { workerId: "w" }, "POST", worker)).json()).toEqual({ job: null });
  expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${paid.id}`))).job).toMatchObject({ status: "failed", errorCode: "lease_expired_cost_unknown" });
  vi.stubEnv("GARIMPO_RENDER_MAX_ATTEMPTS", "1");
  const free = await enqueue();
  await claim();
  now = new Date(now.getTime() + 121_000);
  await request("/api/render-jobs/claim", { workerId: "w" }, "POST", worker);
  expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${free.id}`))).job).toMatchObject({ status: "failed", errorCode: "attempts_exhausted" });
});

it("fornece manifesto só para lease válido, com refs aprovadas e sem arquivos/campos arbitrários", async () => {
  await db.query("update studio_projects set scenes=$2::jsonb,settings=settings || $3::jsonb where id=$1", [projectId,
    JSON.stringify([{ id: "s1", text: "Estrada", headline: "Carros", kind: "video", durationSec: 10,
      media: { downloadUrl: PREFIX + "inputs/car.mp4", file: "local-private.mp4" }, hiddenKey: "DO_NOT_EXPORT" }]),
    JSON.stringify({ token: "DO_NOT_EXPORT", music: { file: "secret.wav" } })]);
  const thumb = await version();
  await enqueue({ refs: [{ kind: "scene-media", id: "s1" }, { kind: "thumbnail-version", id: thumb.id }] });
  const taken = await claim();
  const path = `/api/render-jobs/${taken.job.id}/input`;
  expect((await get(path)).status).toBe(401);
  expect((await get(path, worker)).status).toBe(409);
  const r = await get(path, leaseHeaders(taken.lease));
  expect(r.status).toBe(200);
  const text = await r.text();
  expect(text).toContain(PREFIX + "inputs/car.mp4");
  for (const secret of ["local-private.mp4", "secret.wav", "DO_NOT_EXPORT", "hiddenKey"]) expect(text).not.toContain(secret);
  await db.query("update studio_projects set script='Alterado' where id=$1", [projectId]);
  expect((await get(path, leaseHeaders(taken.lease))).status).toBe(409);
  expect((await request(`/api/render-jobs/${taken.job.id}/callback`, completion(taken.job), "POST", leaseHeaders(taken.lease))).status).toBe(409);
  now = new Date(now.getTime() + 121_000);
  await request("/api/render-jobs/claim", { workerId: "w" }, "POST", worker);
  expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${taken.job.id}`))).job).toMatchObject({ status: "failed", errorCode: "project_changed" });
});

it("falha autenticada persiste sem erro externo; configuração inválida e modo fila falham fechados", async () => {
  await enqueue();
  const { job, lease } = await claim();
  const failed = { status: "failed", costUsd: 0, errorCode: "storage_failed" };
  expect((await request(`/api/render-jobs/${job.id}/callback`, { ...failed, error: "provider secret" }, "POST", leaseHeaders(lease))).status).toBe(400);
  expect((await request(`/api/render-jobs/${job.id}/callback`, failed, "POST", leaseHeaders(lease))).status).toBe(200);
  app = freshApp();
  expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${job.id}`))).job).toMatchObject({ status: "failed", errorCode: "storage_failed" });
  vi.stubEnv("GARIMPO_RENDER_MODE", "queue-only");
  expect((await request("/api/render-jobs/claim", { workerId: "w" }, "POST", worker)).status).toBe(503);
  vi.stubEnv("GARIMPO_RENDER_STORAGE_PUBLIC_PREFIXES", "https://localhost:8443/private/");
  vi.stubEnv("GARIMPO_RENDER_MAX_COST_USD", "NaN");
  expect((await request("/api/render-jobs", enqueueData())).status).toBe(503);
  const status = await (await get("/api/creation/status")).text();
  expect(status).not.toContain("localhost:8443");
  expect(status).toContain("invalid_configuration");
  vi.stubEnv("GARIMPO_RENDER_MODE", "disabled");
  expect((await request("/api/render-jobs", enqueueData())).status).toBe(503);
});

it("não devolve detalhes SQL, paths ou senhas em erros de persistência", async () => {
  vi.spyOn(db, "query").mockRejectedValueOnce(new Error("postgres://user:secret@private-host/database"));
  const r = await get("/api/thumbnail-versions");
  expect(r.status).toBe(500);
  expect(await r.text()).not.toMatch(/secret|postgres|private-host/);
});

it("cliente opcional recusa ausência de adaptador e processa contrato com adaptador sintético local", async () => {
  now = new Date();
  const job = await enqueue();
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Porta de teste indisponível");
  const dir = await mkdtemp(join(tmpdir(), "garimpo-creation-test-"));
  try {
    const run = promisify(execFile);
    const env = { ...process.env, GARIMPO_RENDER_BASE_URL: `http://127.0.0.1:${address.port}`,
      GARIMPO_RENDER_WORKER_TOKEN: TOKEN, GARIMPO_RENDER_ADAPTER_MODULE: "", GARIMPO_WEB_PASSWORD: "" };
    await expect(run(process.execPath, ["scripts/cloud-worker.mjs", "--once"], { env, timeout: 15_000 })).rejects.toMatchObject({
      stderr: expect.stringContaining("absolute_adapter_module_required"),
    });
    expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${job.id}`))).job.status).toBe("queued");
    const filePath = join(dir, "synthetic.mp4");
    await writeFile(filePath, "synthetic fixture - no media provider");
    const modulePath = join(dir, "adapter.mjs");
    await writeFile(modulePath, `import { stat } from 'node:fs/promises';
      export async function preflight(){ await stat(${JSON.stringify(filePath)}); }
      export async function render({job,input,signal}) {
        if(signal.aborted || job.budget.maxCostUsd !== 0 || input.project.id !== job.projectId) throw new Error('invalid fixture');
        return {filePath:${JSON.stringify(filePath)},costUsd:0};
      }
      export async function publish({jobId,filePath}) {
        return {url:${JSON.stringify(PREFIX)}+'renders/'+jobId+'/fixture.mp4',bytes:(await stat(filePath)).size};
      }`);
    env.GARIMPO_RENDER_ADAPTER_MODULE = modulePath;
    const check = await run(process.execPath, ["scripts/cloud-worker.mjs", "--check"], { env, timeout: 15_000 });
    expect(check.stdout).toContain("nenhum claim ou render executado");
    expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${job.id}`))).job.status).toBe("queued");
    const result = await run(process.execPath, ["scripts/cloud-worker.mjs", "--once"], { env, timeout: 15_000 });
    expect(result.stdout).toContain("callback confirmado");
    expect(result.stderr).toBe("");
    expect(result.stdout).not.toContain(TOKEN);
    expect((await read<{ job: RenderJobContract }>(await get(`/api/render-jobs/${job.id}`))).job).toMatchObject({ status: "succeeded", actualCostUsd: 0, mediaVerified: false });
  } finally {
    await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()));
    const target = resolve(dir), parent = resolve(tmpdir()) + sep;
    if (target.startsWith(parent) && target.includes("garimpo-creation-test-")) await rm(target, { recursive: true, force: true });
  }
});

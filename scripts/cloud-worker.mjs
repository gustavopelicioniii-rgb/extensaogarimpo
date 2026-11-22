// Cliente opcional do contrato. Nenhum renderer/storage fictício é incluído.
import process from "node:process";
import { Buffer } from "node:buffer";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pathToFileURL, URL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

class WorkerError extends Error {
  constructor(code, status = 0) { super(code); this.status = status; }
}
const money = n => Number.isFinite(n) && n >= 0 && Math.abs(n * 1e6 - Math.round(n * 1e6)) < 0.000001;

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    process.stdout.write("Garimpo worker: --check | --once | --poll\nRequer GARIMPO_RENDER_BASE_URL, GARIMPO_RENDER_WORKER_TOKEN, GARIMPO_RENDER_ADAPTER_MODULE (absoluto).\nO módulo deve exportar preflight(), render({job,input,signal}) e publish({jobId,filePath,signal}).\nConsulte docs/guides/worker-nuvem.md. Sem adaptador real nenhum job é assumido.\n");
    return;
  }
  if (args.length !== 1 || !["--check", "--once", "--poll"].includes(args[0])) throw new WorkerError("choose_check_once_or_poll");
  const base = new URL(process.env.GARIMPO_RENDER_BASE_URL ?? "http://localhost:0");
  if (base.username || base.password || base.search || base.hash || base.pathname !== "/" ||
    (base.protocol !== "https:" && !(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))) || base.port === "0") {
    throw new WorkerError("invalid_base_url");
  }
  const token = process.env.GARIMPO_RENDER_WORKER_TOKEN ?? "";
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new WorkerError("worker_token_missing_or_invalid");
  const modulePath = process.env.GARIMPO_RENDER_ADAPTER_MODULE ?? "";
  if (!isAbsolute(modulePath)) throw new WorkerError("absolute_adapter_module_required");
  const adapter = await import(pathToFileURL(modulePath).href).catch(() => { throw new WorkerError("adapter_could_not_load"); });
  if (!["preflight", "render", "publish"].every(k => typeof adapter[k] === "function")) throw new WorkerError("adapter_exports_missing");
  await adapter.preflight().catch(() => { throw new WorkerError("adapter_preflight_failed"); });
  const workerId = process.env.GARIMPO_RENDER_WORKER_ID ?? "garimpo-worker";
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(workerId)) throw new WorkerError("invalid_worker_id");
  const shutdown = new globalThis.AbortController();
  process.once("SIGINT", () => shutdown.abort());
  process.once("SIGTERM", () => shutdown.abort());
  const headers = { "Content-Type": "application/json", "X-Garimpo-Render-Token": token };
  // Compatível com Basic do painel, sem usar essa senha como token do worker.
  if (process.env.GARIMPO_WEB_PASSWORD) headers.Authorization = "Basic " + Buffer.from(`garimpo:${process.env.GARIMPO_WEB_PASSWORD}`).toString("base64");
  const api = async (path, body, lease) => {
    let response;
    try {
      response = await globalThis.fetch(new URL(path, base), { method: body === undefined ? "GET" : "POST",
        headers: { ...headers, ...(lease ? { "X-Garimpo-Render-Lease": lease } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: "error", signal: globalThis.AbortSignal.timeout(20_000) });
    } catch { throw new WorkerError("api_transport_failed"); }
    if (!response.ok) { await response.body?.cancel(); throw new WorkerError("api_request_rejected", response.status); }
    return response.json().catch(() => { throw new WorkerError("api_invalid_json"); });
  };
  const status = await api("/api/creation/status");
  if (status.configuration?.mode !== "worker" || !status.configuration.workerTokenConfigured ||
    !status.configuration.storagePrefixesConfigured || status.configuration.errors?.length) throw new WorkerError("server_worker_configuration_incomplete");
  if (args[0] === "--check") { process.stdout.write("Configuração e preflight do adaptador conferidos; nenhum claim ou render executado.\n"); return; }

  async function runOne() {
    const claimed = await api("/api/render-jobs/claim", { workerId });
    if (!claimed.job) return false;
    const { job, lease } = claimed;
    if (!/^[a-f\d-]{36}$/i.test(job.id) || !money(job.budget?.maxCostUsd) || job.budget.currency !== "USD" || !lease?.token) throw new WorkerError("invalid_job_contract");
    const controller = new globalThis.AbortController();
    const deadline = Date.parse(job.attemptDeadlineAt);
    if (!Number.isFinite(deadline) || deadline <= Date.now()) throw new WorkerError("invalid_attempt_deadline");
    const signal = globalThis.AbortSignal.any([controller.signal, shutdown.signal, globalThis.AbortSignal.timeout(deadline - Date.now())]);
    let heartbeating = false, lostLease = false, costUsd = null, failureCode = "render_failed";
    const heartbeat = globalThis.setInterval(async () => {
      if (heartbeating || signal.aborted) return;
      heartbeating = true;
      try { await api(`/api/render-jobs/${job.id}/heartbeat`, {}, lease.token); }
      catch { lostLease = true; controller.abort(); }
      finally { heartbeating = false; }
    }, Math.max(1000, Math.min(30, claimed.lease.heartbeatAfterSeconds) * 1000));
    const finish = async body => {
      // Apenas o callback é repetido; nunca repete render/publicação após resposta perdida.
      for (let attempt = 0; ; attempt++) {
        try { return await api(`/api/render-jobs/${job.id}/callback`, body, lease.token); }
        catch (error) {
          if (attempt >= 2 || (error.status > 0 && error.status < 500)) throw error;
          await sleep(500 * 2 ** attempt);
        }
      }
    };
    try {
      const input = await api(`/api/render-jobs/${job.id}/input`, undefined, lease.token);
      const rendered = await adapter.render({ job, input, signal });
      if (signal.aborted) throw new WorkerError("render_aborted");
      if (!rendered || !isAbsolute(rendered.filePath ?? "") || !money(rendered.costUsd) || rendered.costUsd > job.budget.maxCostUsd) {
        failureCode = "budget_exceeded"; throw new WorkerError("renderer_contract_invalid");
      }
      costUsd = rendered.costUsd;
      const file = await stat(rendered.filePath);
      if (!file.isFile() || file.size < 1 || file.size > 10_000_000_000) throw new WorkerError("renderer_file_invalid");
      failureCode = "storage_failed";
      const published = await adapter.publish({ jobId: job.id, filePath: rendered.filePath, signal });
      if (signal.aborted) throw new WorkerError("publish_aborted");
      if (typeof published?.url !== "string" || published.bytes !== file.size) throw new WorkerError("storage_contract_invalid");
      await finish({ status: "succeeded", costUsd, mediaUrl: published.url, bytes: published.bytes, mimeType: "video/mp4" });
      process.stdout.write(`Job ${job.id}: callback confirmado.\n`);
    } catch {
      // Em jobs com possível custo e erro desconhecido, não inventa custo zero.
      if (!lostLease && !signal.aborted && (costUsd !== null || job.budget.maxCostUsd === 0)) {
        await finish({ status: "failed", costUsd: costUsd ?? 0, errorCode: failureCode }).catch(() => undefined);
      }
      throw new WorkerError("job_not_completed_review_server_state");
    } finally { globalThis.clearInterval(heartbeat); controller.abort(); }
    return true;
  }
  do {
    const found = await runOne();
    if (args[0] !== "--poll" || shutdown.signal.aborted) break;
    if (!found) await sleep(5000, undefined, { signal: shutdown.signal }).catch(() => undefined);
  } while (!shutdown.signal.aborted);
}

main().catch(error => {
  // Não imprime erros de adaptadores/drivers, requests nem variáveis de ambiente.
  process.stderr.write(`Worker interrompido: ${error instanceof WorkerError ? error.message : "configuration_or_runtime_failed"}.\n`);
  process.exitCode = 1;
});

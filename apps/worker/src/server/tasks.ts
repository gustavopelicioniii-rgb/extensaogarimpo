import type { ChannelSearch, TaskApi, TaskKind } from "@minerador/core";
import { channelsToClassify } from "../db/ai-repo";
import type { Db } from "../db/client";
import { getRules, listDueChannels } from "../db/repo";
import { classifyChannels, type AiContext } from "../jobs/classify";
import { runAlerts } from "../jobs/alerts";
import { discoverFiltered, runQueries, type DiscoverContext } from "../jobs/discover";
import { refreshChannels } from "../jobs/refresh";
import { expandLookalike, lookalikeCost, parseLookalikeExpand } from "../jobs/lookalike";
import { LOOKALIKE_REJECTION_PREFIX } from "@minerador/core";
import { runRadar } from "../jobs/radar";
import { analyzeTitles } from "../jobs/titles";
import { analyzeLocalTitles } from "../jobs/local-titles";
import type { StudioRunner } from "../studio/runner";

const MAX_TASKS = 50;
const MAX_LOG = 400;

export interface TaskDeps {
  db: Db;
  /** Contexto do YouTube; lança se não houver YOUTUBE_API_KEY. */
  youtube: () => Promise<DiscoverContext>;
  /** Contexto do Claude; null quando não há credencial configurada. */
  ai: () => Promise<AiContext | null>;
  hasYoutubeKey: boolean;
  clock?: () => Date;
  persist?: (task: TaskApi) => Promise<void>;
  /** Estúdio de vídeo (só no painel local). */
  studio?: Pick<StudioRunner, "run">;
}

type Log = (msg: string) => void;
type TaskOptions = { channelId?: string; via?: string; search?: ChannelSearch; projectId?: number; payload?: Record<string, unknown>; label?: string };

const isStudio = (kind: TaskKind) => kind.startsWith("studio-");

/**
 * Fila de tarefas em segundo plano. Roda UMA por vez em cada trilha: as do YouTube e da IA usam a mesma
 * cota e o mesmo banco (o PGlite não gosta de escritas concorrentes longas). O Estúdio tem trilha própria:
 * uma renderização longa não segura a coleta, e a coleta não segura a renderização.
 */
export class TaskManager {
  private tasks: TaskApi[] = [];
  private nextId = 1;
  private readonly chains = new Map<string, Promise<void>>();

  constructor(private readonly deps: TaskDeps) {}

  list(): TaskApi[] {
    return [...this.tasks].reverse();
  }

  get(id: number): TaskApi | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  /** Há tarefa desse tipo (e rótulo) esperando ou rodando? */
  pending(kind: TaskKind, label?: string): TaskApi | undefined {
    return this.tasks.find((t) => t.kind === kind && (label === undefined || t.label === label) && (t.status === "queued" || t.status === "running"));
  }

  /** Espera a fila esvaziar (testes e desligamento). */
  idle(): Promise<void> {
    return Promise.all([...this.chains.values()]).then(() => undefined);
  }

  enqueue(kind: TaskKind, opts: TaskOptions = {}, reservedId?: number): TaskApi {
    const label = opts.label ?? this.labelOf(kind, opts.channelId);
    const ref = opts.projectId ? `studio:${opts.projectId}` : null;
    const existing = ref
      ? this.tasks.find((t) => t.kind === kind && t.ref === ref && (t.status === "queued" || t.status === "running"))
      : this.pending(kind, label);
    if (existing) return existing;
    const now = (this.deps.clock ?? (() => new Date()))().toISOString();
    const task: TaskApi = {
      id: reservedId ?? this.nextId++, kind, label, status: "queued", createdAt: now, startedAt: null, finishedAt: null, log: [], error: null,
      ...(ref ? { ref, progress: null } : {}),
    };
    this.tasks.push(task);
    if (this.tasks.length > MAX_TASKS) this.tasks.splice(0, this.tasks.length - MAX_TASKS);
    const log: Log = (msg) => {
      task.log.push(msg);
      if (task.log.length > MAX_LOG) task.log.splice(0, task.log.length - MAX_LOG);
    };
    const lane = isStudio(kind) ? "studio" : "main";
    const next = (this.chains.get(lane) ?? Promise.resolve()).then(async () => {
      task.status = "running";
      task.startedAt = new Date().toISOString();
      try {
        await this.deps.persist?.(task);
        await this.run(task, opts, log);
        task.status = "done";
      } catch (error) {
        task.status = "error";
        task.error = error instanceof Error ? error.message : String(error);
        log(`Erro: ${task.error}`);
      } finally {
        task.finishedAt = new Date().toISOString();
        await this.deps.persist?.(task);
      }
    });
    this.chains.set(lane, next);
    return task;
  }

  private labelOf(kind: TaskKind, channelId?: string): string {
    switch (kind) {
      case "refresh-due":
        return "Atualizar canais vencidos";
      case "refresh-channel":
        return `Atualizar canal ${channelId}`;
      case "discover":
        return "Rodar buscas salvas";
      case "discover-filtered":
        return "Buscar canais por filtros";
      case "lookalike-expand":
        return "Achar canais parecidos no YouTube";
      case "classify":
        return "Classificar canais com IA";
      case "titles":
        return "Extrair moldes de título";
      case "cycle":
        return "Ciclo automático";
      case "radar":
        return "Varredura para modelagem";
      case "studio-produce":
        return "Produzir vídeo no Estúdio";
      case "studio-media":
        return "Mídia automática do Estúdio";
      case "studio-voice":
        return "Narração por IA do Estúdio";
      case "studio-keywords":
        return "Buscas com IA do Estúdio";
      case "studio-script":
        return "Roteiro com IA do Estúdio";
      case "studio-render":
        return "Renderizar vídeo do Estúdio";
    }
  }

  private async withYoutube(log: Log): Promise<DiscoverContext> {
    if (!this.deps.hasYoutubeKey) throw new Error("YOUTUBE_API_KEY não configurada no .env.");
    return { ...(await this.deps.youtube()), log };
  }

  private async withAi(log: Log): Promise<AiContext> {
    const ai = await this.deps.ai();
    if (!ai) throw new Error("Configure OPENROUTER_API_KEY para usar os modelos gratuitos.");
    return { ...ai, log };
  }

  private async run(task: TaskApi, opts: TaskOptions, log: Log): Promise<void> {
    if (isStudio(task.kind)) {
      if (!this.deps.studio) throw new Error("O Estúdio funciona no painel local (npm run serve).");
      return this.deps.studio.run(task, { projectId: opts.projectId, payload: opts.payload }, log);
    }
    switch (task.kind) {
      case "radar": {
        const result = await runRadar(await this.withYoutube(log), true);
        log(result ? `${result.scanned} canais analisados · ${result.videos} vídeos recomendados.` : "Já há uma varredura em andamento.");
        return;
      }
      case "refresh-channel": {
        const ctx = await this.withYoutube(log);
        const r = await refreshChannels(ctx, [opts.channelId!], { fullVideoList: true, discoveredVia: opts.via });
        log(`Atualizado: ${r.videos} vídeos${r.quotaExhausted ? ` · parado por cota: ${r.quotaMessage}` : ""}`);
        return;
      }
      case "refresh-due":
        return this.refreshDue(await this.withYoutube(log), log);
      case "discover":
        return this.discover(await this.withYoutube(log), log);
      case "discover-filtered": {
        if (!opts.search) throw new Error("Filtros da busca ausentes.");
        const result = await discoverFiltered(await this.withYoutube(log), opts.search);
        task.runId = result.runId;
        log(`${result.added.length} novos · ${result.known} já na base · ${result.rejected} fora dos filtros · ${result.unitsUsed} unidades.`);
        if (result.quotaExhausted) throw new Error(result.quotaMessage ?? "Cota esgotada.");
        return;
      }
      case "lookalike-expand": {
        const req = parseLookalikeExpand(opts.payload);
        log(`Procurando parecidos com ${req.ids.length} ${req.ids.length === 1 ? "canal" : "canais"} · estimativa de ${lookalikeCost(req)} unidades.`);
        const r = await expandLookalike(await this.withYoutube(log), req);
        if (r.runIds[0] !== undefined) task.runId = r.runIds[0];
        for (const x of r.rejections.slice(0, 30)) log(`${LOOKALIKE_REJECTION_PREFIX}${x.title}: ${x.reason}`);
        log(`${r.added.length} canais novos entraram na base · ${r.rejections.length || r.rejected} fora dos filtros · ${r.unitsUsed} unidades.`);
        if (r.quotaExhausted) throw new Error(r.quotaMessage ?? "Cota esgotada.");
        return;
      }
      case "classify":
        return this.classify(await this.withAi(log), log);
      case "titles": {
        const ai = await this.deps.ai();
        if (!ai) {
          const rules = await getRules(this.deps.db);
          const r = await analyzeLocalTitles(this.deps.db, { limit: 200, minOutlier: rules.aiTitleMinOutlier, now: (this.deps.clock ?? (() => new Date()))() });
          log(`Modo local: ${r.analyzed} moldes extraídos de ${r.scanned} títulos.`);
          return;
        }
        const r = await analyzeTitles(ai, { limit: 200, minOutlier: ai.rules.aiTitleMinOutlier });
        if (!r.analyzed && r.errors.length) throw new Error(r.errors[0]);
        log(`Moldes extraídos de ${r.analyzed} títulos.`);
        if (r.stoppedByBudget) log("Pausado pelo orçamento diário da IA.");
        return;
      }
      case "cycle": {
        // Cada etapa só roda se a credencial existir; uma etapa falhar não impede as outras.
        const steps: [string, () => Promise<void>][] = [];
        if (this.deps.hasYoutubeKey) {
          steps.push(["recomendações", async () => { await runRadar(await this.withYoutube(log)); }]);
          steps.push(["refresh", async () => this.refreshDue(await this.withYoutube(log), log)]);
          steps.push(["descoberta", async () => this.discover(await this.withYoutube(log), log)]);
        } else log("Sem YOUTUBE_API_KEY: coleta e descoberta puladas.");
        const ai = await this.deps.ai();
        if (ai) {
          steps.push(["classificação", async () => this.classify({ ...ai, log }, log)]);
          steps.push(["moldes", async () => void (await analyzeTitles({ ...ai, log }, { limit: 100, minOutlier: ai.rules.aiTitleMinOutlier }))]);
        } else log("Sem credencial de IA: classificação pulada.");
        steps.push(["alertas", async () => {
          const r = await runAlerts(this.deps.db, await getRules(this.deps.db), new Date());
          log(`${r.outliers} alertas de outlier${r.weekly ? " + resumo semanal" : ""}${r.sent || r.failed ? ` · ${r.sent} enviados, ${r.failed} com erro` : ""}.`);
        }]);
        for (const [name, step] of steps) {
          log(`— ${name}`);
          try {
            await step();
          } catch (error) {
            log(`  ${name} falhou: ${(error as Error).message}`);
          }
        }
        return;
      }
    }
  }

  private async refreshDue(ctx: DiscoverContext, log: Log) {
    const rules = await getRules(this.deps.db);
    const ids = await listDueChannels(this.deps.db, new Date(), rules.refreshIntervalHours, 5_000);
    if (!ids.length) {
      log("Nenhum canal vencido.");
      return;
    }
    const r = await refreshChannels(ctx, ids);
    log(`Atualizados ${r.refreshed}/${r.requested} canais, ${r.videos} vídeos${r.quotaExhausted ? " · parado por cota" : ""}.`);
  }

  private async discover(ctx: DiscoverContext, log: Log) {
    const results = await runQueries(ctx);
    if (!results.length) log("Nenhuma busca salva vencida.");
    for (const r of results) log(`"${r.source}": ${r.added.length} novos, ${r.rejected} rejeitados · ${r.unitsUsed} unidades`);
  }

  private async classify(ai: AiContext, log: Log) {
    const ids = await channelsToClassify(this.deps.db, ai.rules.aiMaxChannelsPerRun, false);
    if (!ids.length) {
      log("Nenhum canal para classificar.");
      return;
    }
    const r = await classifyChannels(ai, ids);
    log(`Classificados ${r.classified} (${r.faceless} sem rosto), ${r.errors.length} erros · US$ ${r.costUsd.toFixed(4)}`);
  }
}

/** Agendador do `serve --scheduler`: enfileira um ciclo a cada N minutos (sem empilhar ciclos). */
export function startScheduler(tasks: TaskManager, db: Db, log: (msg: string) => void): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    if (!tasks.pending("cycle")) {
      log("Agendador: iniciando ciclo automático.");
      tasks.enqueue("cycle");
    }
    const minutes = Math.max(5, (await getRules(db)).schedulerIntervalMinutes);
    timer = setTimeout(() => void tick(), minutes * 60_000);
  };
  void tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}


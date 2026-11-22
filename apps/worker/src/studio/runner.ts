import { createHash } from "node:crypto";
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import {
  MAX_SCENE_SEC,
  SCENE_GAP_SEC,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  STOCK_NAMES,
  alignToAudio,
  buildRenderProps,
  cleanScript,
  distributeReferences,
  creditsText,
  localKeywords,
  orderStudioStyleSources,
  scenesFromScript,
  stockToMedia,
  studioStyleDefaults,
  studioStyleMediaMatches,
  studioStyleQueries,
  vehicleMediaMatch,
  voiceKey,
  wordCount,
  type StockItem,
  type StockSource,
  type StudioMedia,
  type StudioProduction,
  type StudioProject,
  type StudioRenderProps,
  type StudioScene,
  type StudioVehicle,
  type TaskApi,
} from "@minerador/core";
import { z } from "zod";
import type { Db } from "../db/client";
import type { AiContext } from "../jobs/classify";
import { improveScenes, writeScript } from "./ai";
import { StudioError, downloadTo, type StudioFiles } from "./files";
import { parseOrThrow, patchScenes, requireProject, updateProject } from "./repo";
import type { StockClient } from "./stock";
import type { LocalTts } from "./piper";
import { parseWav, type TtsClient } from "./tts";

export interface StudioRenderer {
  render(opts: { props: StudioRenderProps; output: string; log: (msg: string) => void; progress: (p: number) => void; signal: AbortSignal }): Promise<void>;
}

export interface StudioDeps {
  db: Db;
  files: StudioFiles;
  stock: StockClient;
  tts: TtsClient;
  /** Voz grátis no computador (Piper); ausente nos testes que não precisam. */
  localTts?: LocalTts;
  ai: () => Promise<AiContext | null>;
  /** Endereço do próprio painel: o Chrome da renderização lê os arquivos por ele. */
  mediaBase: string;
  renderer: () => Promise<StudioRenderer>;
  fetcher?: typeof fetch;
}

export interface StudioTaskOptions {
  projectId?: number;
  payload?: Record<string, unknown>;
}

type Log = (msg: string) => void;
type Progress = (p: number) => void;

const round2 = (v: number) => Math.round(v * 100) / 100;

export const RenderPayload = z.object({
  quality: z.enum(["1080p", "720p"]).optional(),
  captions: z.boolean().optional(),
  aiLabel: z.boolean().optional(),
});

export const ProducePayload = z.object({
  style: z.enum(STUDIO_STYLE_IDS).optional(),
  clean: z.boolean().optional(),
  replaceCards: z.boolean().optional(),
  vehicle: z.object({
    model: z.string().trim().min(2).max(70).regex(/[\p{L}\p{N}]/u),
    year: z.number().int().min(1886).max(2099),
  }).nullable().optional(),
});

export const ScriptPayload = z.object({
  topic: z.string().trim().min(3).max(300),
  minutes: z.number().min(1).max(30),
  notes: z.string().max(2000).optional(),
  reference: z.string().max(60_000).optional(),
});

/** Arquivo local de uma mídia de banco (o mesmo arquivo serve para vários projetos). */
export function mediaFileName(media: StudioMedia): string {
  const path = (() => {
    try {
      return new URL(media.downloadUrl ?? "").pathname;
    } catch {
      return "";
    }
  })();
  const ext = path.match(/\.(mp4|m4v|webm|mov|jpe?g|png|webp)$/i)?.[1]?.toLowerCase() ?? (media.type === "video" ? "mp4" : "jpg");
  const id = media.source === "commons" || media.source === "archive"
    ? createHash("sha256").update(media.downloadUrl ?? media.id).digest("hex").slice(0, 24)
    : media.id.replace(/[^A-Za-z0-9_-]/g, "");
  return `${media.source}-${media.type}-${id}.${ext}`;
}

/** Primeiro resultado ainda não usado no projeto; para vídeo, de preferência um clipe que cubra a cena inteira. */
export function pickStock(items: StockItem[], used: Set<string>, durationSec: number): StockItem | null {
  const fresh = items.filter((i) => i.license?.code !== "cc-by-sa" && !used.has(`${i.source}:${i.id}`));
  return fresh.find((i) => i.type !== "video" || (i.durationSec ?? 0) >= durationSec) ?? fresh[0] ?? null;
}

export function voiceIsCurrent(scene: StudioScene, project: StudioProject, model: string, files: StudioFiles): boolean {
  return !scene.text.trim() || Boolean(scene.audio && scene.audio.key === voiceKey(scene.text, project.settings.narration, model) && files.exists("voice", scene.audio.file));
}

/** O processo pode ter gravado a voz completa antes de salvar a cena no banco. */
function completeVoiceDuration(file: string): number | null {
  try {
    const wav = readFileSync(file);
    if (wav.length < 44 || wav.readUInt32LE(4) + 8 !== wav.length) return null;
    const { durationSec } = parseWav(wav);
    return Number.isFinite(durationSec) && durationSec >= 0.05 && durationSec <= 600 ? Math.round(durationSec * 1000) / 1000 : null;
  } catch {
    return null;
  }
}

export class StudioRunner {
  private readonly cancels = new Map<number, AbortController>();

  constructor(readonly deps: StudioDeps) {}

  /** Pede para pausar a produção ou cancelar a renderização em andamento. */
  cancel(projectId: number): boolean {
    const controller = this.cancels.get(projectId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async run(task: TaskApi, opts: StudioTaskOptions, log: Log): Promise<void> {
    const id = opts.projectId;
    if (!id) throw new StudioError("Projeto não informado.");
    const progress: Progress = (p) => {
      task.progress = Math.max(0, Math.min(1, Math.round(p * 1000) / 1000));
    };
    progress(0);
    switch (task.kind) {
      case "studio-produce":
        return this.produce(id, opts.payload, log, progress);
      case "studio-media":
        return this.fillMedia(id, log, progress);
      case "studio-voice":
        return this.voice(id, opts.payload, log, progress);
      case "studio-keywords":
        return this.keywords(id, log, progress);
      case "studio-script":
        return this.script(id, opts.payload, log, progress);
      case "studio-render":
        return this.render(id, opts.payload, log, progress);
      default:
        throw new StudioError(`Tarefa do Estúdio desconhecida: ${task.kind}`);
    }
  }

  private async produce(id: number, payload: Record<string, unknown> | undefined, log: Log, progress: Progress) {
    const { db, files, stock } = this.deps;
    const options = parseOrThrow(ProducePayload, payload ?? {});
    let project = await requireProject(db, id);
    const script = options.clean === false ? project.script.trim() : cleanScript(project.script);
    if (!script) throw new StudioError("Cole um roteiro com texto para narrar.");
    const scriptKey = createHash("sha256").update(script).digest("hex");
    const vehicle = options.vehicle === undefined ? project.production?.vehicle ?? null : options.vehicle;
    const style = options.style ?? project.settings.style ?? "classic";
    const settings = options.style && options.style !== (project.settings.style ?? "classic")
      ? { ...project.settings, ...studioStyleDefaults(style, project.settings.format), style }
      : undefined;
    const previous = project.production;
    const resumeVoice = previous?.status !== "ready" && previous?.phase === "voice" && previous.scriptKey === scriptKey &&
      (previous.style ?? "classic") === style &&
      (previous.vehicle?.year ?? null) === (vehicle?.year ?? null) &&
      (previous.vehicle?.model ?? null) === (vehicle?.model ?? null) && project.scenes.length > 0;
    const controller = new AbortController();
    const signal = controller.signal;
    this.cancels.set(id, controller);
    let state: StudioProduction = { status: "running", phase: resumeVoice ? "voice" : "scenes", scriptKey, vehicle, style, error: null };
    const checkpoint = async (next: Partial<StudioProduction>, scenes?: StudioScene[]) => {
      state = { ...state, ...next };
      project = await updateProject(db, id, { production: state, ...(scenes === undefined ? {} : { scenes }) });
    };
    try {
      project = await updateProject(db, id, { production: state, settings });
      signal.throwIfAborted();
      if (!resumeVoice) {
        log("Preparando as cenas do roteiro…");
        if (!project.scenes.length) {
          const split = scenesFromScript(script, project.settings);
          if (!split.length) throw new StudioError("Não encontrei frases para narrar.");
          if (split.length > 1500) throw new StudioError("O roteiro gera mais de 1.500 cenas. Divida o vídeo em capítulos ou aumente a duração das cenas.");
          const { scenes } = distributeReferences(split, project.settings.references, project.settings.language, {
            replaceCards: options.replaceCards || project.settings.mix.card === 100,
          });
          await checkpoint({ phase: "media" }, scenes);
        } else {
          log(`Aproveitando as ${project.scenes.length} cenas do projeto.`);
          await checkpoint({ phase: "media" });
        }
        progress(0.15);
        signal.throwIfAborted();
        if (project.settings.sources.some((source) => stock.has(source))) {
          await this.fillMedia(id, log, (value) => progress(0.15 + value * 0.45), { vehicle, signal });
        } else {
          log("Sem bancos de mídia ativos. As cenas vazias podem ser revisadas na prévia.");
        }
        signal.throwIfAborted();
        await checkpoint({ phase: "voice" });
      } else {
        log("Cenas e mídia recuperadas. Retomando a narração.");
      }
      progress(0.6);
      const narration = project.settings.narration;
      if (narration.mode === "tts") {
        await this.voice(id, undefined, log, (value) => progress(0.6 + value * 0.39), signal);
      } else if (narration.mode === "upload") {
        if (!narration.upload || !files.exists("uploads", narration.upload.file)) {
          throw new StudioError("Envie o arquivo de narração na etapa Narração ou escolha outro tipo de voz.", 409);
        }
        const durations = alignToAudio(project.scenes.map((scene) => scene.text), narration.upload.durationSec);
        const scenes = project.scenes.map((scene, i): StudioScene => ({
          ...scene, durationSec: Math.min(MAX_SCENE_SEC, Math.max(0.5, durations[i]!)), durationSource: "audio",
        }));
        await checkpoint({}, scenes);
      }
      signal.throwIfAborted();
      await checkpoint({ phase: "review", status: "ready" });
      progress(1);
      log("Primeiro corte pronto. Abra a prévia e revise as cenas.");
    } catch (error) {
      const cause = signal.aborted ? new StudioError("Produção pausada. Você pode retomar com o progresso salvo.", 409) : error;
      await checkpoint({ status: "failed", error: cause instanceof Error ? cause.message : String(cause) });
      throw cause;
    } finally {
      this.cancels.delete(id);
    }
  }

  /* ---------------------------------------------------------- mídia automática */

  private async fillMedia(id: number, log: Log, progress: Progress, production?: { vehicle: StudioVehicle | null; signal: AbortSignal }) {
    const { db, stock } = this.deps;
    const project = await requireProject(db, id);
    const style = project.settings.style ?? "classic";
    const sources = orderStudioStyleSources(style, project.settings.sources.filter((s) => stock.has(s)));
    if (!sources.length) throw new StudioError("Ative um banco de mídia em Cenas antes de preencher automaticamente.", 503);
    const pending = project.scenes.filter((s) => s.kind !== "card" && !s.media);
    if (!pending.length) {
      log("Todas as cenas de vídeo e imagem já têm mídia.");
      progress(1);
      return;
    }
    log(`Procurando mídia para ${pending.length} cenas em ${sources.map((s) => STOCK_NAMES[s]).join(" e ")}…`);
    if (style !== "classic") log(`Direção de mídia: ${STUDIO_STYLES[style].name}.`);
    const used = new Set(project.scenes.flatMap((s) => (s.media ? [`${s.media.source}:${s.media.id}`] : [])));
    const limited = new Set<StockSource>();
    const patches = new Map<string, Partial<StudioScene>>();
    let filled = 0;
    let missing = 0;
    for (const [i, scene] of pending.entries()) {
      production?.signal.throwIfAborted();
      const vehicle = production ? production.vehicle : project.production?.vehicle;
      const query = vehicle ? `${vehicle.year} ${vehicle.model}` : (
        scene.query.trim() || localKeywords(scene.text, project.settings.language) || localKeywords(project.title, project.settings.language) || project.title
      ).slice(0, 100);
      const queries = vehicle ? [query] : studioStyleQueries(style, project.settings.language, query);
      // O modo clássico alterna o banco inicial para dividir os limites de API.
      const order = style === "classic" && i % 2 !== 0 ? [...sources].reverse() : sources;
      let chosen: StockItem | null = null;
      sourceLoop: for (const source of order) {
        if (limited.has(source)) continue;
        try {
          for (const search of queries) {
            production?.signal.throwIfAborted();
            const page = await stock.search({ source, type: scene.kind as "video" | "image", query: search, format: project.settings.format, language: project.settings.language });
            if (vehicle) {
              const exact = pickStock(page.items.filter((item) => vehicleMediaMatch(item, vehicle) === "match"), used, scene.durationSec);
              if (exact) {
                chosen = exact;
                break sourceLoop;
              }
              chosen ??= pickStock(page.items.filter((item) => vehicleMediaMatch(item, vehicle) === "uncertain"), used, scene.durationSec);
            } else {
              chosen = pickStock(page.items.filter((item) => studioStyleMediaMatches(style, item)), used, scene.durationSec);
              if (chosen) break sourceLoop;
            }
          }
        } catch (error) {
          if (error instanceof StudioError && (error.status === 429 || error.status === 502)) {
            limited.add(source);
            log(`  ${error.message}`);
            continue;
          }
          throw error;
        }
      }
      if (chosen) {
        used.add(`${chosen.source}:${chosen.id}`);
        patches.set(scene.id, { media: stockToMedia(chosen), query });
        filled += 1;
      } else {
        missing += 1;
        log(`  Cena ${project.scenes.indexOf(scene) + 1}: nada encontrado para "${query}".`);
      }
      progress((i + 1) / pending.length);
      if (patches.size >= (production ? 1 : 8)) {
        await patchScenes(db, id, patches);
        patches.clear();
      }
      if (limited.size === sources.length) {
        if (production && missing) throw new StudioError("Os bancos selecionados estão temporariamente indisponíveis. Retome a produção para continuar.", 502);
        log("Os bancos de mídia pediram uma pausa. O que já foi encontrado ficou salvo; rode de novo mais tarde.");
        break;
      }
    }
    if (patches.size) await patchScenes(db, id, patches);
    log(`${filled} cenas preenchidas${missing ? ` · ${missing} sem resultado (mude a busca dessas cenas)` : ""}.`);
  }

  /* ---------------------------------------------------------- voz */

  private async voice(id: number, payload: Record<string, unknown> | undefined, log: Log, progress: Progress, signal?: AbortSignal) {
    const { db, tts, files, localTts } = this.deps;
    const project = await requireProject(db, id);
    const narration = project.settings.narration;
    if (narration.mode !== "tts") throw new StudioError("A narração deste projeto não está como voz por IA.");
    const local = narration.engine === "piper";
    if (!local && !tts.enabled) throw new StudioError("Configure OPENAI_API_KEY no .env e reinicie o Garimpo, ou use a voz grátis.", 503);
    if (local && !localTts) throw new StudioError("A voz grátis não está disponível neste painel.", 503);
    if (payload?.setup === true) {
      if (!local) throw new StudioError("Escolha a voz grátis para prepará-la.");
      await localTts!.speak([], narration.localVoice, narration.speed, log);
      progress(1);
      log("Voz grátis pronta. Use Ouvir amostra ou Gerar narração.");
      return;
    }
    const todo = project.scenes.filter((s) => !voiceIsCurrent(s, project, tts.model, files));
    if (!todo.length) {
      log("A narração já está em dia.");
      progress(1);
      return;
    }
    log(`Gerando a voz de ${todo.length} cenas (${local ? `Piper, voz ${narration.localVoice}` : `${tts.model}, voz ${narration.voice}`})…`);
    const apply = (scene: StudioScene, key: string, durationSec: number) => {
      const file = `p${id}-${scene.id}-${key}.wav`;
      return [scene.id, {
        audio: { file, durationSec, key },
        durationSec: Math.min(MAX_SCENE_SEC, Math.max(0.5, round2(durationSec + SCENE_GAP_SEC))),
        durationSource: "audio" as const,
      }] as const;
    };
    let done = 0;
    let seconds = 0;
    // Piper: lotes maiores num processo só (o modelo carrega uma vez por lote); OpenAI: 4 pedidos em paralelo.
    const size = local ? 12 : 4;
    for (let i = 0; i < todo.length; i += size) {
      signal?.throwIfAborted();
      const chunk = todo.slice(i, i + size).map((scene) => {
        const key = voiceKey(scene.text, narration, tts.model);
        return { scene, key, out: files.path("voice", `p${id}-${scene.id}-${key}.wav`) };
      });
      const results: ReturnType<typeof apply>[] = [];
      const pending = chunk.filter(({ scene, key, out }) => {
        const duration = completeVoiceDuration(out);
        if (duration === null) return true;
        results.push(apply(scene, key, duration));
        return false;
      });
      let failure: PromiseRejectedResult | undefined;
      if (local && pending.length) {
        const durations = await localTts!.speak(
          pending.map(({ scene, out }) => ({ text: scene.text, out })),
          narration.localVoice, narration.speed, log, (n) => progress((done + results.length + n) / todo.length),
        );
        pending.forEach(({ scene, key }, n) => results.push(apply(scene, key, durations[n]!)));
      } else if (!local && pending.length) {
        const generated = await Promise.allSettled(pending.map(async ({ scene, key, out }) => {
          const { wav, durationSec } = await tts.speak(scene.text, narration);
          writeFileSync(out, wav);
          return apply(scene, key, durationSec);
        }));
        for (const item of generated) {
          if (item.status === "fulfilled") results.push(item.value);
          else failure ??= item;
        }
      }
      if (results.length) {
        const patches = new Map(results);
        await patchScenes(db, id, patches);
        for (const { scene } of chunk) {
          const audio = patches.get(scene.id)?.audio;
          if (audio && scene.audio && scene.audio.file !== audio.file) files.remove("voice", scene.audio.file);
        }
      }
      if (failure) throw failure.reason;
      done += chunk.length;
      seconds += results.reduce((sum, [, r]) => sum + r.audio.durationSec, 0);
      progress(done / todo.length);
      log(`  ${done}/${todo.length} cenas`);
    }
    log(`Narração pronta: ${Math.round(seconds)} s de fala gerada.`);
  }

  /* ---------------------------------------------------------- Claude */

  private async keywords(id: number, log: Log, progress: Progress) {
    const ai = await this.deps.ai();
    if (!ai) throw new StudioError("Configure OPENROUTER_API_KEY no servidor para revisar as buscas com a IA gratuita.", 503);
    const project = await requireProject(this.deps.db, id);
    if (!project.scenes.length) throw new StudioError("Divida o roteiro em cenas primeiro.");
    log(`Revisando buscas e frases de ${project.scenes.length} cenas com o Claude…`);
    const result = await improveScenes({ ...ai, log }, project.scenes, { title: project.title, language: project.settings.language, log, progress });
    await patchScenes(this.deps.db, id, new Map(result));
    log(`Buscas revistas em ${result.size} cenas. A mídia já escolhida continua; use "Trocar" se quiser outra.`);
  }

  private async script(id: number, payload: Record<string, unknown> | undefined, log: Log, progress: Progress) {
    const ai = await this.deps.ai();
    if (!ai) throw new StudioError("Configure a IA grátis (AI_PROVIDER=ollama ou OPENROUTER_API_KEY) no servidor para escrever o roteiro.", 503);
    const req = parseOrThrow(ScriptPayload, payload ?? {});
    const project = await requireProject(this.deps.db, id);
    log("A IA está escrevendo o roteiro…");
    const { title, script } = await writeScript({ ...ai, log }, { ...req, language: project.settings.language });
    await updateProject(this.deps.db, id, { script });
    progress(1);
    log(`Roteiro pronto: ${wordCount(script)} palavras.${title ? ` Título sugerido: ${title}` : ""}`);
  }

  /* ---------------------------------------------------------- renderização */

  private async render(id: number, payload: Record<string, unknown> | undefined, log: Log, progress: Progress) {
    const { db, files, tts } = this.deps;
    const options = parseOrThrow(RenderPayload, payload ?? {});
    let project = await requireProject(db, id);
    if (!project.scenes.length) throw new StudioError("O projeto ainda não tem cenas.");
    const narration = project.settings.narration;
    if (narration.mode === "tts") {
      const stale = project.scenes.filter((s) => !voiceIsCurrent(s, project, tts.model, files)).length;
      if (stale) throw new StudioError(`Falta gerar a voz de ${stale} cena(s): abra Narração e clique em Gerar narração.`, 409);
    }
    if (narration.mode === "upload" && !(narration.upload && files.exists("uploads", narration.upload.file))) {
      throw new StudioError("Envie o áudio da narração (ou mude para outro tipo de narração).", 409);
    }
    if (project.settings.music && !files.exists("uploads", project.settings.music.file)) throw new StudioError("A trilha sonora sumiu do disco: envie de novo ou remova.", 409);
    const lostUploads = project.scenes.filter((s) => s.kind !== "card" && s.media?.source === "upload" && !files.exists("uploads", s.media.file)).length;
    if (lostUploads) throw new StudioError(`${lostUploads} arquivo(s) enviados não estão mais no disco. Envie de novo.`, 409);

    const controller = new AbortController();
    this.cancels.set(id, controller);
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const file = `p${id}-${stamp}.mp4`;
    const output = files.path("renders", file);
    try {
      // 1. Baixa a mídia escolhida (fica em cache para as próximas renderizações).
      const toFetch = project.scenes.filter((s) => s.kind !== "card" && s.media && s.media.source !== "upload");
      const patches = new Map<string, Partial<StudioScene>>();
      let fetched = 0;
      const downloads = new Map<string, Promise<number>>();
      for (let i = 0; i < toFetch.length; i += 4) {
        if (controller.signal.aborted) throw new StudioError("Renderização cancelada.", 409);
        await Promise.all(toFetch.slice(i, i + 4).map(async (scene) => {
          const media = scene.media!;
          const name = mediaFileName(media);
          if (!files.exists("media", name)) {
            if (!media.downloadUrl) throw new StudioError("Mídia sem endereço de download.", 409);
            let pending = downloads.get(name);
            if (!pending) {
              pending = downloadTo(media.downloadUrl, files.path("media", name), {
                fetcher: this.deps.fetcher,
                maxBytes: media.type === "video" ? 400_000_000 : 40_000_000,
                accept: media.type === "video" ? /^(video\/|application\/octet-stream|binary\/octet-stream)/ : /^image\//,
              });
              downloads.set(name, pending);
              fetched += 1;
            }
            await pending;
          }
          if (media.file !== name) patches.set(scene.id, { media: { ...media, file: name } });
        }));
        progress(0.08 * Math.min(1, (i + 4) / toFetch.length));
      }
      if (fetched) log(`${fetched} arquivos baixados dos bancos de mídia.`);
      if (patches.size) project = await patchScenes(db, id, patches);
      const withoutMedia = project.scenes.filter((s) => s.kind !== "card" && !s.media).length;
      if (withoutMedia) log(`Aviso: ${withoutMedia} cena(s) sem mídia saem como cartão de texto.`);

      // 2. Monta a composição com os arquivos locais, servidos pelo próprio painel.
      const base = this.deps.mediaBase.replace(/\/$/, "");
      const props = buildRenderProps(project, {
        media: (m) => (m.file ? `${base}/api/studio/files/${m.source === "upload" ? "uploads" : "media"}/${m.file}` : null),
        file: (dir, name) => `${base}/api/studio/files/${dir}/${name}`,
      }, options);

      // 3. Renderiza.
      const renderer = await this.deps.renderer();
      const started = Date.now();
      await renderer.render({ props, output, log, progress: (p) => progress(0.08 + 0.92 * p), signal: controller.signal });
      const sizeBytes = statSync(output).size;
      const credits = creditsText(project);
      writeFileSync(files.path("renders", file.replace(/\.mp4$/, "-creditos.txt")), `${credits}\n`);
      const previous = project.render;
      await updateProject(db, id, {
        render: { file, at: new Date().toISOString(), durationSec: round2(props.durationInFrames / props.fps), sizeBytes, quality: options.quality ?? project.settings.quality, credits },
      });
      // Guarda só o último MP4 de cada projeto: o disco é limitado.
      if (previous && previous.file !== file) {
        files.remove("renders", previous.file);
        files.remove("renders", previous.file.replace(/\.mp4$/, "-creditos.txt"));
      }
      progress(1);
      const minutes = (Date.now() - started) / 60_000;
      log(`Vídeo pronto em ${minutes < 1 ? `${Math.round(minutes * 60)} s` : `${minutes.toFixed(1).replace(".", ",")} min`} · ${(sizeBytes / 1_000_000).toFixed(1).replace(".", ",")} MB.`);
    } catch (error) {
      try {
        unlinkSync(output);
      } catch {
        /* nada foi escrito */
      }
      if (controller.signal.aborted) throw new StudioError("Renderização cancelada.", 409);
      throw error;
    } finally {
      this.cancels.delete(id);
    }
  }
}

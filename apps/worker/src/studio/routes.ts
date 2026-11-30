import { extname } from "node:path";
import { cleanScript, LOCAL_VOICES, STOCK_SOURCES, STUDIO_LANGUAGES, TTS_VOICES, type StockSource, type StudioLanguage, type StudioProject, type StudioStatus, type TaskApi, type TaskKind } from "@minerador/core";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Db } from "../db/client";
import { AUDIO_EXTENSIONS, MEDIA_EXTENSIONS, STUDIO_DIRS, StudioError, fileResponse, isSafeName, isStudioDir, saveStream, type StudioFiles } from "./files";
import { CreateSchema, UpdateSchema, createProject, deleteProject, listProjects, parseOrThrow, referencedFiles, requireProject, updateProject } from "./repo";
import { ProducePayload, RenderPayload, ScriptPayload, type StudioRunner } from "./runner";
import type { LocalTts } from "./piper";
import type { StockClient } from "./stock";
import { DEFAULT_TTS_MODEL, type TtsClient } from "./tts";

/** O que o Estúdio precisa para funcionar; ausente no painel da nuvem. */
export interface StudioServices {
  files: StudioFiles;
  stock: StockClient;
  tts: TtsClient;
  runner: StudioRunner;
  localTts?: LocalTts;
}

interface TaskQueue {
  list(): TaskApi[] | Promise<TaskApi[]>;
  enqueue(kind: TaskKind, opts: { projectId?: number; payload?: Record<string, unknown>; label?: string }): TaskApi | Promise<TaskApi>;
}

export interface StudioRouteDeps {
  db: Db;
  tasks: TaskQueue;
  studio: StudioServices | null;
  claudeKey: boolean;
}

const MB = 1_000_000;
const KINDS: Record<string, { kind: TaskKind; label: string }> = {
  produce: { kind: "studio-produce", label: "Produzir vídeo" },
  media: { kind: "studio-media", label: "Mídia automática" },
  voice: { kind: "studio-voice", label: "Narração por IA" },
  keywords: { kind: "studio-keywords", label: "Buscas com IA" },
  script: { kind: "studio-script", label: "Roteiro com IA" },
  render: { kind: "studio-render", label: "Renderizar MP4" },
};

export const studioRef = (id: number) => `studio:${id}`;

/** Mount the archived Studio contract on an isolated app for its fixture and smoke tests. */
export function registerStudioRoutes(app: Hono, deps: StudioRouteDeps) {
  app.onError((error, c) => {
    if (error instanceof StudioError) return c.json({ error: error.message }, error.status);
    throw error;
  });
  const { db, tasks } = deps;
  const limited = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: "Conteúdo acima do limite." }, 413) });
  const projectId = (c: Context) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id) || id <= 0) throw new StudioError("Projeto inválido.", 404);
    return id;
  };
  const json = async (c: Context): Promise<unknown> => {
    try {
      return await c.req.json();
    } catch {
      throw new StudioError("Corpo JSON inválido.");
    }
  };
  const services = (): StudioServices => {
    if (!deps.studio) throw new StudioError("O Estúdio funciona no painel local (npm run serve): a renderização usa o seu computador.", 503);
    return deps.studio;
  };
  const busy = async (id: number) => (await tasks.list()).find((t) => t.ref === studioRef(id) && (t.status === "queued" || t.status === "running"));

  app.get("/api/studio", (c) => {
    const s = deps.studio;
    const status: StudioStatus = {
      enabled: Boolean(s),
      reason: s ? null : "O Estúdio renderiza no seu computador: abra o painel local (npm run serve).",
      keys: { pexels: s?.stock.has("pexels") ?? false, pixabay: s?.stock.has("pixabay") ?? false, commons: s?.stock.has("commons") ?? false, archive: s?.stock.has("archive") ?? false, openai: s?.tts.enabled ?? false, claude: deps.claudeKey },
      localTts: s?.localTts?.status() ?? { python: false, ready: false },
      ttsModel: s?.tts.model ?? DEFAULT_TTS_MODEL,
      voices: TTS_VOICES,
      storage: s ? s.files.usage() : null,
    };
    return c.json(status);
  });

  /* ---------------------------------------------------------- projetos */

  app.get("/api/studio/projects", async (c) => {
    return c.json({ items: await listProjects(db) });
  });

  app.post("/api/studio/projects", limited(200_000), async (c) => {
    const body = parseOrThrow(CreateSchema, await json(c));
    return c.json(await createProject(db, body.title, body.settings));
  });

  app.get("/api/studio/projects/:id", async (c) => {
    return c.json(await requireProject(db, projectId(c)));
  });

  app.put("/api/studio/projects/:id", limited(8 * MB), async (c) => {
    const id = projectId(c);
    const patch = parseOrThrow(UpdateSchema, await json(c));
    const task = await busy(id);
    if (task && (patch.scenes || task.kind === "studio-produce")) {
      throw new StudioError("Uma tarefa está mexendo neste projeto. Espere ela terminar para salvar.", 409);
    }
    return c.json(await updateProject(db, id, patch));
  });

  app.delete("/api/studio/projects/:id", async (c) => {
    const { files } = services();
    const id = projectId(c);
    if (await busy(id)) throw new StudioError("Espere a tarefa deste projeto terminar antes de apagar.", 409);
    const project = await deleteProject(db, id);
    if (!project) throw new StudioError("Projeto não encontrado.", 404);
    const used = await referencedFiles(db);
    for (const dir of ["voice", "renders"] as const) {
      for (const f of files.list(dir)) if (f.name.startsWith(`p${id}-`)) files.remove(dir, f.name);
    }
    for (const name of ownUploads(project)) if (!used.has(`uploads/${name}`)) files.remove("uploads", name);
    return c.json({ ok: true });
  });

  /* ---------------------------------------------------------- bancos de mídia */

  app.get("/api/studio/search", async (c) => {
    const { stock } = services();
    const source = c.req.query("source") as StockSource;
    const type = c.req.query("type");
    const format = c.req.query("format") ?? "16:9";
    const language = (c.req.query("language") ?? "pt-BR") as StudioLanguage;
    if (!STOCK_SOURCES.includes(source) || (type !== "video" && type !== "image") || (format !== "16:9" && format !== "9:16") || !STUDIO_LANGUAGES.includes(language)) {
      throw new StudioError("Busca inválida.");
    }
    const page = Number(c.req.query("page") ?? 1);
    return c.json(await stock.search({ source, type, query: c.req.query("q") ?? "", format, language, page: Number.isFinite(page) ? page : 1 }));
  });

  /** Transcrições salvas em Produção, para usar como referência no roteiro com IA. */
  app.get("/api/studio/transcripts", async (c) => {
    services();
    const { rows } = await db.query<{ video_id: string; title: string | null; chars: number }>(
      `select t.video_id, v.title, length(t.transcript) as chars from production_transcripts t
       left join videos v on v.video_id = t.video_id order by t.updated_at desc limit 100`,
    );
    return c.json({ items: rows.map((r) => ({ videoId: r.video_id, title: r.title ?? r.video_id, chars: Number(r.chars) })) });
  });

  /* ---------------------------------------------------------- tarefas */

  app.post("/api/studio/projects/:id/tasks/:kind", limited(200_000), async (c) => {
    const s = services();
    const id = projectId(c);
    const spec = KINDS[c.req.param("kind")];
    if (!spec) throw new StudioError("Tarefa inválida.");
    const project = await requireProject(db, id);
    const payload = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    // Confere o básico já no pedido, para o erro aparecer na hora e não só no registro da tarefa.
    if (spec.kind === "studio-render") parseOrThrow(RenderPayload, payload);
    if (spec.kind === "studio-script") parseOrThrow(ScriptPayload, payload);
    if (spec.kind === "studio-produce") {
      const options = parseOrThrow(ProducePayload, payload);
      const script = options.clean === false ? project.script.trim() : cleanScript(project.script);
      if (!script) throw new StudioError("Cole um roteiro com texto para narrar.");
    }
    if (spec.kind === "studio-voice" || (spec.kind === "studio-produce" && project.settings.narration.mode === "tts")) {
      const narration = project.settings.narration;
      if (narration.engine === "openai" && !s.tts.enabled) throw new StudioError("Configure OPENAI_API_KEY no .env e reinicie o Garimpo, ou escolha a voz grátis.", 503);
      if (narration.engine === "piper" && !s.localTts?.status().python && !s.localTts?.status().ready) {
        throw new StudioError("A voz grátis precisa do Python 3.9 ou mais novo: instale em python.org (marque \"Add python.exe to PATH\") e reinicie o Garimpo.", 503);
      }
    }
    if (spec.kind === "studio-media" && !project.settings.sources.some((source) => s.stock.has(source))) {
      throw new StudioError("Ative um banco de mídia em Cenas antes de preencher automaticamente.", 503);
    }
    if ((spec.kind === "studio-keywords" || spec.kind === "studio-script") && !deps.claudeKey) {
      throw new StudioError("Configure a IA grátis (AI_PROVIDER=ollama ou OPENROUTER_API_KEY) no servidor para usar a IA no Estúdio.", 503);
    }
    if (spec.kind !== "studio-produce" && spec.kind !== "studio-script" && spec.kind !== "studio-render" && payload.setup !== true && !project.scenes.length) throw new StudioError("Divida o roteiro em cenas primeiro.");
    const other = await busy(id);
    if (other && other.kind !== spec.kind) throw new StudioError(`Espere "${other.label}" terminar.`, 409);
    return c.json(await tasks.enqueue(spec.kind, { projectId: id, payload, label: `${spec.label} · ${project.title} (#${id})` }));
  });

  /** Amostra curta de uma voz grátis (só depois que o motor já foi instalado pela primeira narração). */
  const samples = new Map<string, Promise<string>>();
  app.post("/api/studio/voice-sample", limited(10_000), async (c) => {
    const { files, localTts } = services();
    const body = ((await c.req.json().catch(() => ({}))) ?? {}) as { voice?: unknown };
    const voice = LOCAL_VOICES.find((v) => v.id === body.voice);
    if (!voice) throw new StudioError("Voz desconhecida.");
    if (!localTts?.status().ready) throw new StudioError("A voz grátis é instalada na primeira narração: clique em Gerar narração (ou Preparar voz grátis).", 409);
    const file = `amostra-${voice.id}.wav`;
    if (!files.exists("voice", file)) {
      const text = { "pt-BR": "Olá! Esta é a minha voz. Ela foi gerada no seu computador, sem custo.", "en-US": "Hi! This is my voice. It was generated on your computer, for free.", "es-ES": "¡Hola! Esta es mi voz. Se generó en tu ordenador, sin coste." }[voice.language];
      if (!samples.has(file)) {
        samples.set(file, localTts.speak([{ text, out: files.path("voice", file) }], voice.id, 1, () => undefined).then(() => file).finally(() => samples.delete(file)));
      }
      await samples.get(file);
    }
    return c.json({ file });
  });

  app.post("/api/studio/projects/:id/cancel", (c) => c.json({ ok: services().runner.cancel(projectId(c)) }));

  /* ---------------------------------------------------------- arquivos */

  app.put("/api/studio/uploads", async (c) => {
    const { files } = services();
    const kind = c.req.query("kind") === "audio" ? "audio" : "media";
    const name = (c.req.query("name") ?? "").slice(0, 200);
    const ext = extname(name).toLowerCase();
    if (!(kind === "audio" ? AUDIO_EXTENSIONS : MEDIA_EXTENSIONS).includes(ext)) {
      throw new StudioError(kind === "audio" ? "Envie um áudio MP3, WAV, M4A, AAC ou OGG." : "Envie um vídeo MP4, WEBM ou MOV, ou uma imagem JPG, PNG ou WEBP.");
    }
    const max = kind === "audio" ? 300 * MB : 1000 * MB;
    if (Number(c.req.header("content-length") ?? 0) > max) throw new StudioError(`O arquivo passa do limite de ${max / MB} MB.`, 413);
    const file = `u${Date.now().toString(36)}${Math.floor(Math.random() * 46_656).toString(36)}${ext}`;
    const size = await saveStream(c.req.raw.body, files.path("uploads", file), max);
    return c.json({ file, size, name });
  });

  app.get("/api/studio/files/:dir/:name", (c) => {
    const { files } = services();
    const dir = c.req.param("dir");
    const name = c.req.param("name");
    if (!isStudioDir(dir) || !isSafeName(name) || !files.exists(dir, name)) return c.json({ error: "Arquivo não encontrado." }, 404);
    const download = c.req.query("download");
    return fileResponse(files.path(dir, name), c.req.header("range"), { download: download ? download.slice(0, 120) : undefined });
  });

  /** Apaga do disco o que nenhum projeto usa mais (mídia trocada, vozes antigas, envios abandonados). */
  app.post("/api/studio/cleanup", async (c) => {
    const { files } = services();
    const used = await referencedFiles(db);
    const recent = Date.now() - 60 * 60_000;
    let removed = 0;
    let bytes = 0;
    for (const dir of STUDIO_DIRS) {
      for (const f of files.list(dir)) {
        const owner = dir === "renders" ? f.name.replace(/-creditos\.txt$/, ".mp4") : f.name;
        if (used.has(`${dir}/${owner}`) || f.mtimeMs > recent) continue;
        files.remove(dir, f.name);
        removed += 1;
        bytes += f.size;
      }
    }
    return c.json({ removed, bytes, storage: files.usage() });
  });
}

function ownUploads(project: StudioProject): string[] {
  const names = project.scenes.flatMap((s) => (s.media?.source === "upload" && s.media.file ? [s.media.file] : []));
  if (project.settings.narration.upload) names.push(project.settings.narration.upload.file);
  if (project.settings.music) names.push(project.settings.music.file);
  for (const r of project.settings.references) if (r.media.file) names.push(r.media.file);
  return names;
}

import {
  LOCAL_VOICE_IDS,
  MAX_REFERENCES,
  MAX_SCENE_SEC,
  SCENE_KINDS,
  SCENE_MOTIONS,
  SCENE_TRANSITIONS,
  SCENE_FILTERS,
  OVERLAY_STYLES,
  STOCK_SOURCES,
  STOCK_LICENSES,
  STUDIO_STYLE_IDS,
  STUDIO_LANGUAGES,
  TTS_VOICES,
  defaultStudioSettings,
  normalizeMix,
  projectDuration,
  type StudioProduction,
  type StudioProject,
  type StudioProjectSummary,
  type StudioRenderInfo,
  type StudioScene,
  type StudioSettings,
} from "@minerador/core";
import { z } from "zod";
import type { Db } from "../db/client";
import { StudioError } from "./files";

/* ------------------------------------------------------------ validação do que vem do painel */

const fileName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/).refine((v) => !v.includes(".."));
const url = z.string().max(2000).refine((v) => /^https:\/\//.test(v) || v.startsWith("/api/studio/files/"), "URL inválida");

export const MediaSchema = z.object({
  source: z.enum([...STOCK_SOURCES, "upload"]),
  id: z.string().min(1).max(200),
  type: z.enum(["video", "image"]),
  downloadUrl: url.nullable(),
  previewUrl: url.nullable(),
  thumbUrl: url.nullable(),
  file: fileName.nullable(),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  durationSec: z.number().min(0).max(36_000).nullable(),
  author: z.string().max(200).nullable(),
  authorUrl: z.string().max(2000).nullable(),
  pageUrl: z.string().max(2000).nullable(),
  title: z.string().max(300).optional(),
  license: z.object({
    code: z.enum(STOCK_LICENSES),
    url: z.url({ protocol: /^https$/ }).max(2000),
  }).optional(),
  trim: z.object({
    startSec: z.number().min(0).max(36_000),
    endSec: z.number().min(0).max(36_000),
  }).optional(),
}).refine((m) => !m.trim || (
  m.type === "video" && m.trim.endSec - m.trim.startSec >= 0.1 - Number.EPSILON * Math.max(1, m.trim.endSec) &&
  (m.durationSec === null || m.trim.endSec <= m.durationSec)
), { path: ["trim"], message: "O fim deve ficar pelo menos 0,1 s depois do início, dentro da duração do vídeo." });

export const SceneSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  text: z.string().max(5000),
  headline: z.string().max(200),
  query: z.string().max(100),
  kind: z.enum(SCENE_KINDS as [StudioScene["kind"], ...StudioScene["kind"][]]),
  locked: z.boolean(),
  media: MediaSchema.nullable(),
  durationSec: z.number().min(0.5).max(MAX_SCENE_SEC),
  durationSource: z.enum(["estimate", "audio", "manual"]),
  audio: z.object({ file: fileName, durationSec: z.number().min(0).max(600), key: z.string().max(40) }).nullable(),
  motion: z.enum(SCENE_MOTIONS).optional(),
  transition: z.enum(SCENE_TRANSITIONS).optional(),
  filter: z.enum(SCENE_FILTERS).optional(),
  overlay: z.object({ text: z.string().max(160), style: z.enum(OVERLAY_STYLES) }).nullable().optional(),
});

const percent = z.number().int().min(0).max(100);
export const SettingsSchema = z.object({
  referenceVideo: z.string().regex(/^[\w-]{11}$/).optional(),
  researchBrief: z.string().max(20000).optional(),
  style: z.enum(STUDIO_STYLE_IDS).optional(),
  format: z.enum(["16:9", "9:16"]),
  quality: z.enum(["1080p", "720p"]),
  language: z.enum(STUDIO_LANGUAGES as [StudioSettings["language"], ...StudioSettings["language"][]]),
  mix: z.object({ video: percent, image: percent, card: percent }),
  sources: z.array(z.enum(STOCK_SOURCES)).max(STOCK_SOURCES.length),
  sceneSec: z.number().min(2).max(30),
  narration: z.object({
    mode: z.enum(["tts", "upload", "none"]),
    engine: z.enum(["piper", "openai"]),
    localVoice: z.enum(LOCAL_VOICE_IDS),
    voice: z.enum(TTS_VOICES),
    speed: z.number().min(0.5).max(2),
    instructions: z.string().max(1000),
    upload: z.object({ file: fileName, name: z.string().max(200), durationSec: z.number().min(0).max(36_000) }).nullable(),
  }),
  music: z.object({ file: fileName, name: z.string().max(200), volume: z.number().min(0).max(1) }).nullable(),
  captions: z.boolean(),
  aiLabel: z.boolean(),
  references: z
    .array(z.object({ media: MediaSchema.refine((m) => m.source === "upload" && m.file !== null, "a referência precisa ser um arquivo enviado"), name: z.string().max(200), note: z.string().max(300) }))
    .max(MAX_REFERENCES)
    .default([]),
});

export const UpdateSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  script: z.string().max(200_000).optional(),
  settings: SettingsSchema.optional(),
  scenes: z.array(SceneSchema).max(1500).optional(),
});

export const CreateSchema = z.object({
  title: z.string().trim().min(1).max(150),
  settings: SettingsSchema.partial().optional(),
});

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new StudioError(`Dados inválidos${issue ? ` em ${issue.path.join(".") || "corpo"}: ${issue.message}` : "."}`);
  }
  return parsed.data;
}

/* ------------------------------------------------------------ banco */

interface ProjectRow {
  id: number;
  title: string;
  script: string;
  settings: StudioSettings;
  scenes: StudioScene[];
  render: StudioRenderInfo | null;
  production: StudioProduction | null;
  created_at: string | Date;
  updated_at: string | Date;
}

const iso = (v: string | Date) => new Date(v).toISOString();

function toProject(row: ProjectRow): StudioProject {
  const base = defaultStudioSettings(row.settings?.format, row.settings?.language, row.settings?.style);
  const settings: StudioSettings = { ...base, ...row.settings, narration: { ...base.narration, ...row.settings?.narration } };
  if (!Array.isArray(settings.references)) settings.references = [];
  return {
    id: row.id, title: row.title, script: row.script, settings: { ...settings, mix: normalizeMix(settings.mix) },
    scenes: Array.isArray(row.scenes) ? row.scenes : [], render: row.render ?? null, production: row.production ?? null,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  };
}

const COLUMNS = "id, title, script, settings, scenes, render, production, created_at, updated_at";

export async function listProjects(db: Db): Promise<StudioProjectSummary[]> {
  const { rows } = await db.query<ProjectRow>(`select ${COLUMNS} from studio_projects order by updated_at desc limit 200`);
  return rows.map(toProject).map((p) => ({
    id: p.id, title: p.title, format: p.settings.format, durationSec: projectDuration(p.scenes), scenes: p.scenes.length,
    withMedia: p.scenes.filter((s) => s.kind === "card" || s.media).length,
    thumbUrl: p.scenes.find((s) => s.media?.thumbUrl)?.media?.thumbUrl ?? null, rendered: Boolean(p.render), updatedAt: p.updatedAt,
  }));
}

export async function getProject(db: Db, id: number): Promise<StudioProject | null> {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return null;
  const { rows } = await db.query<ProjectRow>(`select ${COLUMNS} from studio_projects where id = $1`, [id]);
  return rows[0] ? toProject(rows[0]) : null;
}

export async function requireProject(db: Db, id: number): Promise<StudioProject> {
  const project = await getProject(db, id);
  if (!project) throw new StudioError("Projeto não encontrado.", 404);
  return project;
}

export async function createProject(db: Db, title: string, settings: Partial<StudioSettings> = {}): Promise<StudioProject> {
  const base = defaultStudioSettings(settings.format, settings.language, settings.style);
  const full = parseOrThrow(SettingsSchema, { ...base, ...settings, narration: { ...base.narration, ...settings.narration } });
  const { rows } = await db.query<ProjectRow>(
    `insert into studio_projects (title, settings) values ($1, $2::jsonb) returning ${COLUMNS}`,
    [title.trim(), JSON.stringify({ ...full, mix: normalizeMix(full.mix) })],
  );
  return toProject(rows[0]!);
}

export async function updateProject(
  db: Db,
  id: number,
  patch: { title?: string; script?: string; settings?: StudioSettings; scenes?: StudioScene[]; render?: StudioRenderInfo | null; production?: StudioProduction | null },
): Promise<StudioProject> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    sets.push(sql.replace("?", `$${params.length}`));
  };
  if (patch.title !== undefined) add("title = ?", patch.title.trim());
  if (patch.script !== undefined) add("script = ?", patch.script);
  if (patch.settings !== undefined) add("settings = ?::jsonb", JSON.stringify({ ...patch.settings, mix: normalizeMix(patch.settings.mix) }));
  if (patch.scenes !== undefined) add("scenes = ?::jsonb", JSON.stringify(patch.scenes));
  if (patch.render !== undefined) add("render = ?::jsonb", patch.render === null ? null : JSON.stringify(patch.render));
  if (patch.production !== undefined) add("production = ?::jsonb", patch.production === null ? null : JSON.stringify(patch.production));
  const { rows } = await db.query<ProjectRow>(
    `update studio_projects set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 returning ${COLUMNS}`,
    params,
  );
  if (!rows[0]) throw new StudioError("Projeto não encontrado.", 404);
  return toProject(rows[0]);
}

/**
 * Aplica o resultado de uma tarefa às cenas atuais (relidas do banco), cena por cena pelo id.
 * Assim o que o usuário mudou em outras cenas durante a tarefa não se perde.
 */
export async function patchScenes(db: Db, id: number, patches: Map<string, Partial<StudioScene>>): Promise<StudioProject> {
  const current = await requireProject(db, id);
  const scenes = current.scenes.map((s) => (patches.has(s.id) ? { ...s, ...patches.get(s.id) } : s));
  return updateProject(db, id, { scenes });
}

export async function deleteProject(db: Db, id: number): Promise<StudioProject | null> {
  const project = await getProject(db, id);
  if (!project) return null;
  await db.query("delete from studio_projects where id = $1", [id]);
  return project;
}

/** Arquivos ainda usados por algum projeto (para a limpeza não apagar o que está em uso). */
export async function referencedFiles(db: Db): Promise<Set<string>> {
  const { rows } = await db.query<ProjectRow>(`select ${COLUMNS} from studio_projects`);
  const used = new Set<string>();
  for (const p of rows.map(toProject)) {
    for (const s of p.scenes) {
      if (s.media?.file) used.add(`${s.media.source === "upload" ? "uploads" : "media"}/${s.media.file}`);
      if (s.audio?.file) used.add(`voice/${s.audio.file}`);
    }
    if (p.settings.narration.upload) used.add(`uploads/${p.settings.narration.upload.file}`);
    if (p.settings.music) used.add(`uploads/${p.settings.music.file}`);
    for (const r of p.settings.references) if (r.media.file) used.add(`uploads/${r.media.file}`);
    if (p.render) used.add(`renders/${p.render.file}`);
  }
  return used;
}

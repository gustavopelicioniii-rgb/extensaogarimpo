/**
 * Classificação local "sem rosto": detector de rostos do OpenCV nas capas e no avatar do canal.
 * Roda no PC (Python + OpenCV), sem IA, sem cota do YouTube e sem custo. É uma hipótese pelas capas,
 * gravada como avaliação "thumbnails" (inferida), nunca como verificação do conteúdo dos vídeos.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT_DIR } from "../config";
import { recordChannelAssessments, type AssessmentEvidence } from "../db/assessment-repo";
import type { Db } from "../db/client";

export const FACE_MODELS_DIR = join(ROOT_DIR, ".data", "faces");
const YUNET = "face_detection_yunet_2023mar.onnx";
const SFACE = "face_recognition_sface_2021dec.onnx";
const SCRIPT = join(ROOT_DIR, "apps", "worker", "scripts", "faces.py");
/** Capas por canal: o suficiente para ver um padrão sem demorar. */
export const FACE_SAMPLE = 10;
const BATCH = 12;

export interface FaceScan {
  id: string;
  thumbs: number;
  withFace: string[];
  recurring: number;
  avatarFace: boolean | null;
  avatarMatches: number;
  errors: number;
  recognition: boolean;
}

export interface FaceVerdict {
  value: boolean | null;
  confidence: number | null;
  presenter: "sem_apresentador" | "rosto_aparece" | "incerto";
  reason: string;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Decide a partir das contagens. Puro (testável). */
export function faceVerdict(s: FaceScan): FaceVerdict {
  const n = s.thumbs;
  if (n < 4) return { value: null, confidence: null, presenter: "incerto", reason: `Poucas capas analisadas (${n}); rosto indeterminado.` };
  const share = s.withFace.length / n;
  const round = (x: number) => Math.round(x * 100) / 100;
  if (s.recognition) {
    const recurringMin = Math.max(3, Math.ceil(n * 0.35));
    if (s.recurring >= recurringMin || (s.avatarFace && s.avatarMatches >= 2)) {
      return {
        value: false,
        confidence: round(Math.min(0.9, 0.6 + 0.3 * (Math.max(s.recurring, s.avatarMatches) / n))),
        presenter: "rosto_aparece",
        reason: `A mesma pessoa aparece em ${Math.max(s.recurring, s.avatarMatches)} de ${n} capas${s.avatarMatches >= 2 ? " e no avatar" : ""}: provável apresentador.`,
      };
    }
    if (share <= 0.25) {
      return { value: true, confidence: s.avatarFace ? 0.7 : 0.8, presenter: "sem_apresentador", reason: `Rosto em ${pct(share)} das capas (${s.withFace.length} de ${n}), nenhum recorrente${s.avatarFace ? "; o avatar tem rosto" : ""}.` };
    }
    return { value: true, confidence: 0.65, presenter: "sem_apresentador", reason: `Rostos em ${s.withFace.length} de ${n} capas, mas de pessoas diferentes (ex.: personagens ou figuras citadas); nenhum apresentador recorrente.` };
  }
  if (share <= 0.2 && !s.avatarFace) return { value: true, confidence: 0.75, presenter: "sem_apresentador", reason: `Rosto em ${pct(share)} das capas (${s.withFace.length} de ${n}) e avatar sem rosto.` };
  if (share <= 0.25) return { value: true, confidence: 0.65, presenter: "sem_apresentador", reason: `Rosto em ${pct(share)} das capas (${s.withFace.length} de ${n}).` };
  if (share >= 0.7 && s.avatarFace) return { value: false, confidence: 0.6, presenter: "rosto_aparece", reason: `Rosto em ${pct(share)} das capas e no avatar: provável apresentador (sem checar se é a mesma pessoa).` };
  return { value: null, confidence: null, presenter: "incerto", reason: `Rosto em ${pct(share)} das capas; sem o reconhecimento facial não dá para separar apresentador de personagens.` };
}

/** Python com OpenCV: GARIMPO_FACE_PYTHON ou o ambiente próprio em .data/faces/venv. */
export function facePython(env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [env.GARIMPO_FACE_PYTHON?.trim(), join(FACE_MODELS_DIR, "venv", "Scripts", "python.exe"), join(FACE_MODELS_DIR, "venv", "bin", "python")];
  return candidates.find((p): p is string => Boolean(p && existsSync(p))) ?? null;
}

export function faceStatus(env: NodeJS.ProcessEnv = process.env) {
  const python = facePython(env);
  return { python, detector: existsSync(join(FACE_MODELS_DIR, YUNET)), recognition: existsSync(join(FACE_MODELS_DIR, SFACE)), ready: Boolean(python && existsSync(join(FACE_MODELS_DIR, YUNET))) };
}

interface ChannelInput {
  id: string;
  avatar: string | null;
  thumbs: { videoId: string; url: string }[];
}

function runScript(python: string, channels: ChannelInput[]): Promise<FaceScan[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [SCRIPT], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), 10 * 60_000);
    child.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`Detector de rostos falhou (${code}): ${err.trim().split("\n").slice(-2).join(" ")}`));
      resolve(out.split("\n").filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l) as FaceScan));
    });
    child.stdin.end(JSON.stringify({ models: FACE_MODELS_DIR, channels }));
  });
}

/** Canais ainda sem hipótese de rosto (ou todos, menos os revisados à mão, com force). */
export async function channelsForFaces(db: Db, opts: { limit: number; force?: boolean; ids?: string[] }): Promise<string[]> {
  const { rows } = await db.query<{ channel_id: string }>(
    `select channel_id from channels
     where status = 'active' and coalesce(faceless_source, '') <> 'manual'
       and ($1::boolean or faceless_source is null or (faceless_source = 'faces' and is_faceless is null))
       and ($3::jsonb is null or channel_id in (select jsonb_array_elements_text($3::jsonb)))
     order by added_at desc nulls last, channel_id limit $2`,
    [Boolean(opts.force), opts.limit, opts.ids ? JSON.stringify(opts.ids) : null],
  );
  return rows.map((r) => r.channel_id);
}

async function inputsFor(db: Db, ids: string[]): Promise<ChannelInput[]> {
  const { rows } = await db.query<{ channel_id: string; avatar_url: string | null; video_id: string | null }>(
    `select c.channel_id, c.avatar_url, v.video_id from channels c
     left join lateral (
       select video_id from videos where channel_id = c.channel_id and live_status is null
       order by is_short, published_at desc limit ${FACE_SAMPLE}
     ) v on true
     where c.channel_id in (select jsonb_array_elements_text($1::jsonb))`,
    [JSON.stringify(ids)],
  );
  const map = new Map<string, ChannelInput>();
  for (const r of rows) {
    const ch = map.get(r.channel_id) ?? { id: r.channel_id, avatar: r.avatar_url, thumbs: [] };
    if (r.video_id) ch.thumbs.push({ videoId: r.video_id, url: `https://i.ytimg.com/vi/${r.video_id}/mqdefault.jpg` });
    map.set(r.channel_id, ch);
  }
  return ids.flatMap((id) => map.get(id) ?? []);
}

export interface FacesResult {
  analyzed: number;
  faceless: number;
  withFace: number;
  unknown: number;
  errors: { channelId: string; error: string }[];
  recognition: boolean;
}

export async function detectFaces(db: Db, ids: string[], opts: { clock?: () => Date; log?: (m: string) => void; env?: NodeJS.ProcessEnv } = {}): Promise<FacesResult> {
  const status = faceStatus(opts.env);
  if (!status.ready || !status.python) throw new Error("Detector de rostos indisponível: falta o Python com OpenCV (GARIMPO_FACE_PYTHON) ou o modelo YuNet em .data/faces.");
  const result: FacesResult = { analyzed: 0, faceless: 0, withFace: 0, unknown: 0, errors: [], recognition: status.recognition };
  const clock = opts.clock ?? (() => new Date());
  for (let i = 0; i < ids.length; i += BATCH) {
    const inputs = await inputsFor(db, ids.slice(i, i + BATCH));
    let scans: FaceScan[];
    try {
      scans = await runScript(status.python, inputs);
    } catch (error) {
      for (const ch of inputs) result.errors.push({ channelId: ch.id, error: (error as Error).message });
      continue;
    }
    for (const scan of scans) {
      try {
        const verdict = faceVerdict(scan);
        const input = inputs.find((c) => c.id === scan.id)!;
        const faced = new Set(scan.withFace);
        const evidence: AssessmentEvidence[] = input.thumbs.slice(0, 12).map((t) => ({ kind: "thumbnail", source: "i.ytimg.com/mqdefault", videoId: t.videoId, value: faced.has(t.videoId) ? "rosto detectado" : "sem rosto detectado" }));
        if (input.avatar?.startsWith("https://") && scan.avatarFace !== null) evidence.push({ kind: "avatar", source: "channels.avatar_url", url: input.avatar, value: scan.avatarFace ? "rosto detectado" : "sem rosto detectado" });
        const at = clock().toISOString();
        await recordChannelAssessments(db, scan.id, [{
          facet: "faceless", value: verdict.value, status: verdict.value === null ? "unknown" : "inferred",
          source: status.recognition ? "opencv.yunet+sface" : "opencv.yunet", method: "thumbnails", methodVersion: "faces-1",
          model: status.recognition ? "YuNet 2023mar + SFace 2021dec" : "YuNet 2023mar", assessedAt: at,
          confidence: verdict.confidence, reason: verdict.reason, evidence, reviewedBy: null,
        }]);
        await db.query(
          `update channels set is_faceless = $2, faceless_confidence = $3, faceless_source = 'faces', presenter = $4, faceless_reason = $5
           where channel_id = $1 and coalesce(faceless_source, '') <> 'manual'`,
          [scan.id, verdict.value, verdict.confidence, verdict.presenter, verdict.reason],
        );
        result.analyzed++;
        if (verdict.value === true) result.faceless++;
        else if (verdict.value === false) result.withFace++;
        else result.unknown++;
      } catch (error) {
        result.errors.push({ channelId: scan.id, error: (error as Error).message });
      }
    }
    opts.log?.(`Rostos: ${Math.min(i + BATCH, ids.length)}/${ids.length} canais · ${result.faceless} sem rosto, ${result.withFace} com rosto, ${result.unknown} indeterminados`);
  }
  return result;
}

/**
 * Teste de ponta a ponta da renderização, sem nenhuma chave: gera um clipe e uma imagem com o FFmpeg
 * que vem no Remotion, monta um projeto de 4 cenas (cartão, imagem, vídeo em loop, cartão) com voz
 * de teste e legendas, renderiza em 720p e confere o MP4 com o ffprobe.
 *
 *   node --import tsx apps/worker/src/studio/smoke.ts            (o vídeo fica na pasta temporária indicada no fim)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { serve } from "@hono/node-server";
import { defaultStudioSettings, STUDIO_STYLE_IDS, voiceKey, type StudioMedia, type StudioScene, type TaskApi } from "@minerador/core";
import { openMemoryDb } from "../db/client";
import { migrate } from "../db/migrate";
import { Hono } from "hono";
import { registerStudioRoutes } from "./routes";
import { TaskManager } from "../server/tasks";
import { StudioFiles } from "./files";
import { createRemotionRenderer } from "./render";
import { createProject, updateProject } from "./repo";
import { StudioRunner, type StudioDeps } from "./runner";
import { createStockClient } from "./stock";
import { createTtsClient } from "./tts";

// O FFmpeg e o ffprobe vêm no pacote do compositor do Remotion para a plataforma (ex.: compositor-win32-x64-msvc).
const scope = resolve(dirname(createRequire(import.meta.url).resolve("@remotion/renderer")), "..", "..");
const compositor = readdirSync(scope).find((name) => name.startsWith("compositor-"));
if (!compositor) throw new Error("Binários do Remotion não encontrados: rode npm install.");
const exe = (name: string) => join(scope, compositor, process.platform === "win32" ? `${name}.exe` : name);
const ffmpeg = exe("ffmpeg");
const ffprobe = exe("ffprobe");

/** PNG RGB mínimo (o FFmpeg do Remotion não tem os geradores de imagem de teste). */
function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): Buffer {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw.set([r, g, b], y * row + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** WAV de teste: um tom suave, para conferir que o áudio entra no MP4. */
function toneWav(seconds: number, hz: number): Buffer {
  const rate = 24_000;
  const samples = Math.round(seconds * rate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 6000), 44 + i * 2);
  return buf;
}

async function main() {
  const style = STUDIO_STYLE_IDS.find((id) => id === (process.argv[2] ?? "classic"));
  if (!style) throw new Error("Estilo de teste desconhecido.");
  const root = mkdtempSync(join(tmpdir(), "garimpo-estudio-"));
  const files = new StudioFiles(root);
  console.log(`Pasta de teste: ${root}`);
  // Clipe de 3 s: um quadrado que atravessa um degradê (90 quadros PNG → H.264).
  const frames = mkdtempSync(join(tmpdir(), "garimpo-quadros-"));
  for (let f = 0; f < 90; f++) {
    const boxX = Math.round((f / 89) * 520);
    writeFileSync(join(frames, `f${String(f).padStart(3, "0")}.png`), png(640, 360, (x, y) =>
      x >= boxX && x < boxX + 120 && y >= 120 && y < 240 ? [255, 77, 85] : [Math.round((x / 640) * 60), Math.round((y / 360) * 90) + 40, 140]));
  }
  execFileSync(ffmpeg, ["-v", "error", "-y", "-framerate", "30", "-i", join(frames, "f%03d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", files.path("uploads", "clip.mp4")]);
  rmSync(frames, { recursive: true, force: true });
  // Foto vertical: listras, para ver o encaixe com fundo desfocado num quadro 16:9.
  writeFileSync(files.path("uploads", "foto.png"), png(600, 800, (x, y) => (Math.floor((x + y) / 40) % 2 ? [241, 176, 119] : [40, 60, 110])));

  const db = await openMemoryDb();
  await migrate(db);
  const tts = createTtsClient("");
  const deps: StudioDeps = {
    db, files, tts, stock: createStockClient(db, {}), ai: async () => null, mediaBase: "",
    renderer: async () => createRemotionRenderer(),
  };
  const runner = new StudioRunner(deps);
  const tasks = new TaskManager({ db, hasYoutubeKey: false, youtube: async () => { throw new Error("sem YouTube"); }, ai: async () => null, studio: runner });
  const app = new Hono();
  registerStudioRoutes(app, { db, tasks, claudeKey: false, studio: { files, stock: deps.stock, tts, runner } });
  const server = await new Promise<ReturnType<typeof serve>>((done) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => {
      deps.mediaBase = `http://127.0.0.1:${info.port}`;
      done(s);
    });
  });

  try {
    const settings = { ...defaultStudioSettings("16:9", "pt-BR", style), quality: "720p" as const, captions: true, aiLabel: true };
    const project = await createProject(db, "Teste do Estúdio", settings);
    const upload = (file: string, type: "video" | "image", width: number, height: number, durationSec: number | null): StudioMedia => ({
      source: "upload", id: file, type, downloadUrl: null, previewUrl: null, thumbUrl: null, file, width, height, durationSec, author: null, authorUrl: null, pageUrl: null,
    });
    const texts = ["O Estúdio do Garimpo monta vídeos sozinho.", "Uma foto vertical aparece inteira, com fundo desfocado.", "Um clipe curto se repete até a fala acabar.", "Pronto para publicar."];
    const scenes: StudioScene[] = texts.map((text, i) => {
      const seconds = [2.2, 2.4, 3.6, 1.6][i]!;
      const key = voiceKey(text, settings.narration, tts.model);
      const audio = `p${project.id}-s${i}-${key}.wav`;
      writeFileSync(files.path("voice", audio), toneWav(seconds, 330 + i * 110));
      return {
        id: `s${i}`, text, headline: i === 0 ? "Teste do Estúdio" : "Pronto para publicar", query: "", locked: true,
        kind: (["card", "image", "video", "card"] as const)[i]!,
        media: i === 1 ? upload("foto.png", "image", 600, 800, null) : i === 2 ? upload("clip.mp4", "video", 640, 360, 3) : null,
        durationSec: seconds + 0.3, durationSource: "audio", audio: { file: audio, durationSec: seconds, key },
        // Exercita os recursos de edição: transição, filtro, texto por cima e animação escolhida.
        ...(i === 1 ? { transition: "wipe" as const, filter: "bw" as const, motion: "pan-left" as const, overlay: { text: "Faixa de teste", style: "lower" as const } } : {}),
        ...(i === 2 ? { transition: "slide-left" as const, filter: "warm" as const, overlay: { text: "Inscreva-se", style: "cta" as const } } : {}),
        ...(i === 3 ? { transition: "zoom" as const } : {}),
      };
    });
    await updateProject(db, project.id, { scenes });

    const task: TaskApi = { id: 1, kind: "studio-render", label: "teste", status: "running", createdAt: "", startedAt: "", finishedAt: null, log: [], error: null };
    const started = Date.now();
    await runner.run(task, { projectId: project.id }, (msg) => console.log(msg));
    const rendered = (await db.query<{ render: { file: string } }>("select render from studio_projects where id = $1", [project.id])).rows[0]!.render;
    const output = files.path("renders", rendered.file);
    const probe = JSON.parse(execFileSync(ffprobe, ["-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height", "-of", "json", output], { encoding: "utf8" })) as {
      format: { duration: string }; streams: { codec_name: string; width?: number; height?: number }[];
    };
    const video = probe.streams.find((s) => s.width);
    const audio = probe.streams.find((s) => !s.width);
    const ok = video?.codec_name === "h264" && video.width === 1280 && video.height === 720 && audio?.codec_name === "aac" && Math.abs(Number(probe.format.duration) - 11) < 0.5;
    console.log(`\n${ok ? "OK" : "FALHOU"} (${style}): ${output}`);
    console.log(`  ${video?.codec_name} ${video?.width}×${video?.height} + ${audio?.codec_name ?? "sem áudio"} · ${Number(probe.format.duration).toFixed(2)} s · renderizado em ${((Date.now() - started) / 1000).toFixed(0)} s`);
    if (!ok) process.exitCode = 1;
  } finally {
    server.close();
    await db.close();
  }
}

await main();

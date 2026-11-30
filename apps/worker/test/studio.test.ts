import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRenderProps, defaultStudioSettings, voiceKey, type StockPage, type StudioProject, type StudioRenderProps, type StudioScene, type StudioStatus, type TaskApi } from "@minerador/core";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { Hono } from "hono";
import { registerStudioRoutes } from "../src/studio/routes";
import { TaskManager } from "../src/server/tasks";
import { StudioFiles } from "../src/studio/files";
import type { LocalTts } from "../src/studio/piper";
import { StudioRunner, mediaFileName, type StudioDeps } from "../src/studio/runner";
import { createStockClient, normalizePexelsVideo } from "../src/studio/stock";
import { createTtsClient, normalizeWav, parseWav } from "../src/studio/tts";

/** WAV mono 24 kHz; `streamed` imita o cabeçalho de áudio gerado em fluxo (tamanho 0xFFFFFFFF). */
function wav(seconds: number, streamed = false): Buffer {
  const bytes = Math.round(seconds * 24_000) * 2;
  const buf = Buffer.alloc(44 + bytes);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(streamed ? 0xffffffff : 36 + bytes, 4);
  buf.write("WAVEfmt ", 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(24_000, 24);
  buf.writeUInt32LE(48_000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(streamed ? 0xffffffff : bytes, 40);
  return buf;
}

const PEXELS_VIDEOS = {
  page: 1,
  next_page: "https://api.pexels.com/v1/videos/search?page=2",
  videos: [
    {
      id: 101, width: 3840, height: 2160, duration: 12, url: "https://www.pexels.com/video/101/", image: "https://images.pexels.com/videos/101/pic.jpeg",
      user: { name: "Ana", url: "https://www.pexels.com/@ana" },
      video_files: [
        { quality: "uhd", file_type: "video/mp4", width: 3840, height: 2160, link: "https://videos.pexels.com/video-files/101/uhd.mp4" },
        { quality: "hd", file_type: "video/mp4", width: 1920, height: 1080, link: "https://videos.pexels.com/video-files/101/hd.mp4" },
        { quality: "sd", file_type: "video/mp4", width: 960, height: 540, link: "https://videos.pexels.com/video-files/101/sd.mp4" },
        { quality: null, file_type: "video/hls", width: null, height: null, link: "https://videos.pexels.com/hls/101.m3u8" },
      ],
    },
    {
      id: 102, width: 1920, height: 1080, duration: 3, url: "https://www.pexels.com/video/102/", image: "https://images.pexels.com/videos/102/pic.jpeg",
      user: { name: "Caio" },
      video_files: [{ quality: "hd", file_type: "video/mp4", width: 1920, height: 1080, link: "https://videos.pexels.com/video-files/102/hd.mp4" }],
    },
  ],
};
const PEXELS_PHOTOS = {
  page: 1,
  photos: [{
    id: 201, width: 4000, height: 3000, url: "https://www.pexels.com/photo/201/", photographer: "Bia", photographer_url: "https://www.pexels.com/@bia",
    src: { original: "https://images.pexels.com/photos/201/pexels-photo-201.jpeg", large2x: "https://images.pexels.com/photos/201/l2.jpeg", medium: "https://images.pexels.com/photos/201/m.jpeg" },
  }],
};

function router() {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "api.pexels.com") {
      expect(new Headers(init?.headers).get("authorization")).toBe("px-key");
      return Response.json(url.pathname === "/v1/videos/search" ? PEXELS_VIDEOS : PEXELS_PHOTOS);
    }
    if (url.hostname === "pixabay.com" && url.pathname.startsWith("/api")) return new Response("API rate limit exceeded", { status: 429 });
    if (url.hostname === "api.openai.com") {
      const body = JSON.parse(String(init?.body)) as { input: string; voice: string; response_format: string };
      expect(body).toMatchObject({ voice: "marin", response_format: "wav" });
      return new Response(new Uint8Array(wav(body.input.length / 20, true)), { headers: { "content-type": "audio/wav" } });
    }
    if (url.hostname === "videos.pexels.com") return new Response("video", { headers: { "content-type": "video/mp4" } });
    if (url.hostname === "images.pexels.com") return new Response("image", { headers: { "content-type": "image/jpeg" } });
    return new Response("?", { status: 404 });
  });
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(opts: { fetcher?: typeof fetch; studio?: boolean; renderWait?: Promise<void>; localTts?: LocalTts } = {}) {
  const db: Db = await openMemoryDb();
  await migrate(db);
  const root = mkdtempSync(join(tmpdir(), "estudio-teste-"));
  const files = new StudioFiles(root);
  const fetcher = opts.fetcher ?? router();
  const stock = createStockClient(db, { pexels: "px-key", pixabay: "pb-key" }, fetcher);
  const tts = createTtsClient("sk-test", "gpt-4o-mini-tts", fetcher);
  const renders: StudioRenderProps[] = [];
  const deps: StudioDeps = {
    db, files, stock, tts, fetcher, localTts: opts.localTts, ai: async () => null, mediaBase: "http://127.0.0.1:5177",
    renderer: async () => ({
      async render({ props, output, progress }) {
        renders.push(props);
        await opts.renderWait;
        progress(1);
        writeFileSync(output, "mp4");
      },
    }),
  };
  const runner = new StudioRunner(deps);
  const tasks = new TaskManager({ db, hasYoutubeKey: false, youtube: async () => { throw new Error("unused"); }, ai: async () => null, studio: runner });
  const app = new Hono();
  registerStudioRoutes(app, {
    db, tasks, claudeKey: false,
    studio: opts.studio === false ? null : { files, stock, tts, runner, localTts: opts.localTts },
  });
  cleanups.push(async () => {
    await tasks.idle();
    await db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const call = async <T>(path: string, method = "GET", body?: unknown) => {
    const res = await app.request(path, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    return { status: res.status, data: (await res.json().catch(() => null)) as T };
  };
  const runTask = async (projectId: number, kind: string, payload: object = {}) => {
    const { status, data } = await call<TaskApi & { error?: string }>(`/api/studio/projects/${projectId}/tasks/${kind}`, "POST", payload);
    if (status !== 200) return { status, task: null, error: data.error };
    await tasks.idle();
    return { status, task: tasks.get(data.id)!, error: null };
  };
  return { db, app, tasks, files, root, fetcher, renders, call, runTask, deps };
}

const scene = (over: Partial<StudioScene>): StudioScene => ({
  id: "s1", text: "Uma cena.", headline: "", query: "", kind: "card", locked: false, media: null, durationSec: 3, durationSource: "estimate", audio: null, ...over,
});

describe("Estúdio no painel", () => {
  it("salva planejamento na nuvem mantendo renderização e mídia dependentes do worker", async () => {
    const { call } = await setup({ studio: false });
    expect((await call<StudioStatus>("/api/studio")).data).toMatchObject({ enabled: false, keys: { pexels: false, openai: false } });
    expect((await call("/api/studio/projects")).status).toBe(200);
    const draft=await call<StudioProject>("/api/studio/projects","POST",{title:"Planejamento na nuvem",settings:{referenceVideo:"Abc12345678",researchBrief:"Pergunta original e fontes da biblioteca."}});
    expect(draft.data.settings).toMatchObject({referenceVideo:"Abc12345678",researchBrief:"Pergunta original e fontes da biblioteca."});
    const saved=await call<StudioProject>(`/api/studio/projects/${draft.data.id}`,"PUT",{script:"Roteiro original salvo no banco."});
    expect(saved.data.script).toBe("Roteiro original salvo no banco.");
    expect((await call("/api/studio/search?source=commons&type=image&q=cars")).status).toBe(503);
  });

  it("cria, valida e salva projetos", async () => {
    const { call } = await setup();
    expect((await call<StudioStatus>("/api/studio")).data).toMatchObject({ enabled: true, keys: { pexels: true, pixabay: true, openai: true, claude: false }, ttsModel: "gpt-4o-mini-tts" });
    const created = await call<StudioProject>("/api/studio/projects", "POST", { title: "  GTA 6  ", settings: { format: "9:16" } });
    expect(created.data).toMatchObject({ title: "GTA 6", settings: { format: "9:16", captions: true, mix: { video: 60, image: 30, card: 10 } }, scenes: [] });
    const id = created.data.id;
    expect((await call(`/api/studio/projects/${id}`, "PUT", { scenes: [scene({ media: { downloadUrl: "file:///etc/passwd" } as never })] })).status).toBe(400);
    const saved = await call<StudioProject>(`/api/studio/projects/${id}`, "PUT", { script: "Texto.", scenes: [scene({})] });
    expect(saved.data).toMatchObject({ script: "Texto.", scenes: [{ id: "s1" }] });
    const list = await call<{ items: { id: number; scenes: number; format: string }[] }>("/api/studio/projects");
    expect(list.data.items).toEqual([expect.objectContaining({ id, scenes: 1, format: "9:16" })]);
    expect((await call("/api/studio/projects/999")).status).toBe(404);
  });

  it("busca nos bancos com cache de 24 h e trata o limite", async () => {
    const { call, fetcher } = await setup();
    const path = "/api/studio/search?source=pexels&type=video&q=ocean%20waves&format=16:9&language=en-US";
    const first = await call<StockPage & { cached: boolean }>(path);
    expect(first.data.cached).toBe(false);
    expect(first.data.items[0]).toMatchObject({ id: "101", downloadUrl: "https://videos.pexels.com/video-files/101/hd.mp4", previewUrl: "https://videos.pexels.com/video-files/101/sd.mp4", author: "Ana" });
    expect((await call<{ cached: boolean }>(path)).data.cached).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const photo = await call<StockPage>("/api/studio/search?source=pexels&type=image&q=forest&format=16:9");
    expect(photo.data.items[0]!.downloadUrl).toBe("https://images.pexels.com/photos/201/pexels-photo-201.jpeg?auto=compress&cs=tinysrgb&w=2400");
    const limited = await call<{ error: string }>("/api/studio/search?source=pixabay&type=image&q=forest&format=16:9");
    expect(limited).toMatchObject({ status: 429, data: { error: expect.stringContaining("Pixabay") } });
    expect((await call("/api/studio/search?source=youtube&type=video&q=x")).status).toBe(400);
  });

  it("recebe arquivos e serve trechos com Range, sem sair da pasta", async () => {
    const { app, files } = await setup();
    const sent = await app.request("/api/studio/uploads?kind=media&name=meu%20clipe.MP4", { method: "PUT", body: "0123456789" });
    const { file, size } = (await sent.json()) as { file: string; size: number };
    expect(size).toBe(10);
    expect(file).toMatch(/^u[a-z0-9]+\.mp4$/);
    expect(readFileSync(files.path("uploads", file), "utf8")).toBe("0123456789");
    const part = await app.request(`/api/studio/files/uploads/${file}`, { headers: { range: "bytes=2-5" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await part.text()).toBe("2345");
    expect((await app.request(`/api/studio/files/uploads/${file}`)).headers.get("content-type")).toBe("video/mp4");
    expect((await app.request("/api/studio/uploads?kind=audio&name=x.exe", { method: "PUT", body: "x" })).status).toBe(400);
    expect((await app.request("/api/studio/files/uploads/..%2F..%2Fsecret")).status).toBe(404);
    expect((await app.request("/api/studio/files/pglite/x.mp4")).status).toBe(404);
  });

  it("guarda referências enviadas e apaga o arquivo junto com o projeto", async () => {
    const { app, call, files } = await setup();
    const sent = (await (await app.request("/api/studio/uploads?kind=media&name=praia.jpg", { method: "PUT", body: "img" })).json()) as { file: string };
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", { title: "Refs" });
    expect(project.settings.references).toEqual([]);
    const own = { source: "upload", id: sent.file, type: "image", downloadUrl: null, previewUrl: null, thumbUrl: null, file: sent.file, width: 800, height: 600, durationSec: null, author: null, authorUrl: null, pageUrl: null };
    const stock = { ...own, source: "pexels", file: null, downloadUrl: "https://images.pexels.com/x.jpg" };
    expect((await call(`/api/studio/projects/${project.id}`, "PUT", { settings: { ...project.settings, references: [{ media: stock, name: "x.jpg", note: "" }] } })).status).toBe(400);
    const saved = await call<StudioProject>(`/api/studio/projects/${project.id}`, "PUT", { settings: { ...project.settings, references: [{ media: own, name: "praia.jpg", note: "praia" }] } });
    expect(saved.data.settings.references).toEqual([expect.objectContaining({ name: "praia.jpg", note: "praia" })]);
    expect(files.exists("uploads", sent.file)).toBe(true);
    expect((await call("/api/studio/cleanup", "POST")).status).toBe(200);
    expect(files.exists("uploads", sent.file)).toBe(true);
    await call(`/api/studio/projects/${project.id}`, "DELETE");
    expect(files.exists("uploads", sent.file)).toBe(false);
  });

  it("preenche mídia, gera a voz e renderiza com os arquivos locais", async () => {
    const { call, runTask, files, renders, db } = await setup();
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", { title: "Oceano", settings: { sources: ["pixabay", "pexels"], narration: { ...defaultStudioSettings().narration, engine: "openai" } } });
    const scenes = [
      scene({ id: "a", kind: "video", text: "As ondas do oceano batem nas pedras.", query: "ocean waves", durationSec: 4 }),
      scene({ id: "b", kind: "image", text: "Uma floresta cobre a montanha inteira.", query: "forest", durationSec: 3 }),
      scene({ id: "c", kind: "card", text: "Fim.", headline: "Fim", durationSec: 2 }),
    ];
    await call(`/api/studio/projects/${project.id}`, "PUT", { scenes });

    // Sem voz, a renderização para e explica o que falta.
    const early = await runTask(project.id, "render");
    expect(early.task).toMatchObject({ status: "error", error: expect.stringContaining("Falta gerar a voz de 3 cena") });

    const media = await runTask(project.id, "media");
    expect(media.task).toMatchObject({ status: "done", progress: 1 });
    let current = (await call<StudioProject>(`/api/studio/projects/${project.id}`)).data;
    // O Pixabay deu limite (429) e o Pexels cobriu as duas cenas, sem repetir o vídeo da cena longa.
    expect(current.scenes.map((s) => s.media?.id ?? null)).toEqual(["101", "201", null]);
    expect(media.task!.log.join("\n")).toContain("Limite do Pixabay");

    const voice = await runTask(project.id, "voice");
    expect(voice.task).toMatchObject({ status: "done", progress: 1 });
    current = (await call<StudioProject>(`/api/studio/projects/${project.id}`)).data;
    const narration = current.settings.narration;
    expect(current.scenes[0]!.audio).toMatchObject({ key: voiceKey(scenes[0]!.text, narration, "gpt-4o-mini-tts") });
    expect(current.scenes[0]!.durationSec).toBeCloseTo(scenes[0]!.text.length / 20 + 0.3, 2);
    expect(current.scenes.every((s) => s.durationSource === "audio")).toBe(true);
    expect((await runTask(project.id, "voice")).task!.log).toContain("A narração já está em dia.");

    const render = await runTask(project.id, "render", { quality: "720p" });
    expect(render.task).toMatchObject({ status: "done", progress: 1 });
    current = (await call<StudioProject>(`/api/studio/projects/${project.id}`)).data;
    expect(current.render).toMatchObject({ quality: "720p", sizeBytes: 3, credits: expect.stringContaining("Vídeo: Ana no Pexels") });
    expect(files.exists("renders", current.render!.file)).toBe(true);
    expect(files.exists("media", mediaFileName(current.scenes[0]!.media!))).toBe(true);
    const props = renders[0]!;
    expect(props).toMatchObject({ width: 1280, height: 720, aiLabel: "Voz gerada por IA" });
    expect(props.scenes[0]!.src).toBe(`http://127.0.0.1:5177/api/studio/files/media/pexels-video-101.mp4`);
    expect(props.scenes[0]!.audioSrc).toMatch(/^http:\/\/127\.0\.0\.1:5177\/api\/studio\/files\/voice\/p\d+-a-[0-9a-f]{8}\.wav$/);

    // Apagar o projeto leva junto vozes e MP4; a mídia em cache fica para a limpeza decidir.
    expect((await call(`/api/studio/projects/${project.id}`, "DELETE")).status).toBe(200);
    expect(files.list("voice")).toEqual([]);
    expect(files.list("renders")).toEqual([]);
    const old = files.path("media", "pexels-video-101.mp4");
    utimesSync(old, new Date(Date.now() - 2 * 3_600_000), new Date(Date.now() - 2 * 3_600_000));
    const cleaned = await call<{ removed: number }>("/api/studio/cleanup", "POST");
    expect(cleaned.data.removed).toBe(1);
    expect((await db.query("select count(*)::int as n from studio_projects")).rows[0]).toEqual({ n: 0 });
  });

  it("preenche cenas com mídia licenciada e preserva procedência e recorte no render", async () => {
    const fallback = router();
    const fetcher: typeof fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "commons.wikimedia.org") return Promise.resolve(Response.json({ query: { pages: [{
        pageid: 17, title: "File:Mustang 1967.webm", videoinfo: [{
          url: "https://upload.wikimedia.org/wikipedia/commons/a/aa/Mustang.webm",
          thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Mustang.webm/a.jpg",
          width: 1280, height: 720, duration: 18, size: 2000, mime: "video/webm",
          extmetadata: {
            Artist: { value: "Jane" }, License: { value: "cc-by-4.0" },
            LicenseShortName: { value: "CC BY 4.0" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0/" },
          },
        }],
      }] } }));
      if (url.hostname === "upload.wikimedia.org") return Promise.resolve(new Response("video", { headers: { "content-type": "video/webm" } }));
      return fallback(input, init);
    };
    const { call, runTask, renders } = await setup({ fetcher });
    const { data: result } = await call<StockPage>("/api/studio/search?source=commons&type=video&q=Mustang");
    expect(result.items[0]).toMatchObject({ title: "Mustang 1967", author: "Jane", license: { code: "cc-by" } });
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", {
      title: "Mustang", settings: { sources: ["commons"], narration: { ...defaultStudioSettings().narration, mode: "none" } },
    });
    const route = "/api/studio/projects/" + project.id;
    await call(route, "PUT", { scenes: [scene({ kind: "video", query: "Mustang" })] });
    expect((await runTask(project.id, "media")).task?.status).toBe("done");
    const { data: filled } = await call<StudioProject>(route);
    const first = filled.scenes[0]!;
    expect(first.media).toMatchObject({ source: "commons", title: "Mustang 1967", license: { code: "cc-by" } });
    const updateTrim = (startSec: number, endSec: number) => call<StudioProject>(route, "PUT", {
      scenes: [{ ...first, media: { ...first.media, trim: { startSec, endSec } } }],
    });
    expect((await updateTrim(2, 19)).status).toBe(400);
    expect((await updateTrim(2, 4)).data.scenes[0]?.media?.trim).toEqual({ startSec: 2, endSec: 4 });
    expect((await runTask(project.id, "render")).task?.status).toBe("done");
    expect(renders[0]?.scenes[0]).toMatchObject({ trimStartFrame: 60, trimEndFrame: 120, mediaFrames: 60 });
    const { data: rendered } = await call<StudioProject>(route);
    expect(rendered.render?.credits).toContain("Mustang 1967 · Jane · Wikimedia Commons");
    expect(rendered.render?.credits).toContain("CC BY https://creativecommons.org/licenses/by/4.0/");
  });

  it("produz primeiro corte com voz e prioriza o ano e modelo exatos", async () => {
    const fallback = router();
    const fetcher: typeof fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.hostname !== "commons.wikimedia.org") return fallback(input, init);
      expect(url.searchParams.get("gsrsearch")).toContain('"1967" "Ford" "Mustang"');
      const mediaPage = (id: number, title: string) => ({
        pageid: id, title: "File:" + title + ".webm", videoinfo: [{
          url: "https://upload.wikimedia.org/wikipedia/commons/a/aa/" + id + ".webm",
          thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/" + id + ".webm/a.jpg",
          width: 1280, height: 720, duration: 18, size: 2000, mime: "video/webm",
          extmetadata: { Artist: { value: "Archive" }, License: { value: "cc-by-4.0" },
            LicenseShortName: { value: "CC BY 4.0" }, LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0/" } },
        }],
      });
      return Promise.resolve(Response.json({ query: { pages: [mediaPage(20, "1969 Ford Mustang"), mediaPage(19, "1967 Ford Mustang")] } }));
    };
    const { call, runTask, renders } = await setup({ fetcher });
    const base = defaultStudioSettings("16:9", "en-US");
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", {
      title: "Mustang", settings: { sources: ["pexels", "commons"], language: "en-US",
        mix: { video: 100, image: 0, card: 0 }, narration: { ...base.narration, engine: "openai" } },
    });
    const route = "/api/studio/projects/" + project.id;
    expect(project.production).toBeNull();
    expect((await runTask(project.id, "produce")).status).toBe(400);
    await call(route, "PUT", { script: "The Ford Mustang was redesigned for the 1967 model year." });
    expect((await runTask(project.id, "produce", { vehicle: { year: 100, model: "Ford Mustang" } })).status).toBe(400);
    const result = await runTask(project.id, "produce", { vehicle: { year: 1967, model: "Ford Mustang" } });
    expect(result.task).toMatchObject({ status: "done", progress: 1 });
    const { data: ready } = await call<StudioProject>(route);
    expect(ready.production).toMatchObject({ phase: "review", status: "ready", vehicle: { year: 1967, model: "Ford Mustang" } });
    expect(ready.scenes).toMatchObject([{ media: { title: "1967 Ford Mustang", license: { code: "cc-by" } }, audio: { file: expect.stringMatching(/\.wav$/) } }]);
    expect(renders).toEqual([]);
  });

  it("usa o estilo na busca real do worker, no checkpoint, na prévia e no render", async () => {
    const fallback = router();
    const queries: string[] = [];
    const fetcher: typeof fetch = (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "api.pexels.com") {
        const query = url.searchParams.get("query") ?? "";
        queries.push(query);
        if (query.includes("sports athletes")) return Promise.resolve(Response.json({ videos: [] }));
      }
      return fallback(input, init);
    };
    const { call, runTask, renders } = await setup({ fetcher });
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", {
      title: "Football", settings: { style: "sports", language: "en-US", sources: ["pexels"],
        narration: { ...defaultStudioSettings().narration, mode: "none" } },
    });
    expect(project.settings).toMatchObject({ style: "sports", sceneSec: 4 });
    const path = "/api/studio/projects/" + project.id;
    expect((await call(path, "PUT", { script: "A football match.", scenes: [
      scene({ id: "opening", kind: "video", query: "football stadium" }),
      scene({ id: "score", headline: "THE FINAL", kind: "card" }),
    ] })).status).toBe(200);
    expect((await runTask(project.id, "produce")).task?.status).toBe("done");
    expect(queries).toEqual(["football stadium sports athletes", "football stadium"]);
    const { data: ready } = await call<StudioProject>(path);
    expect(ready.production).toMatchObject({ phase: "review", status: "ready", style: "sports" });
    expect(ready.scenes[0]?.media?.source).toBe("pexels");
    const preview = buildRenderProps(ready, { media: (item) => item.previewUrl, file: (dir, file) => `/api/studio/files/${dir}/${file}` });
    expect(preview).toMatchObject({ style: "sports", scenes: [{ kind: "video" }, { kind: "card" }] });
    expect((await runTask(project.id, "render")).task?.status).toBe("done");
    expect(renders[0]?.style).toBe("sports");
  });

  it("retoma a narração após interrupção com cenas, referência e fase salvas", async () => {
    const fallback = router();
    let fails = true;
    const fetcher = vi.fn<typeof fetch>((input, init) => {
      const url = new URL(String(input));
      if (fails && url.hostname === "api.openai.com") return Promise.resolve(new Response("erro simulado", { status: 500 }));
      return fallback(input, init);
    });
    const { call, runTask, db, deps, files } = await setup({ fetcher });
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", {
      title: "Arquivo", settings: { narration: { ...defaultStudioSettings().narration, engine: "openai" }, sources: ["pexels"] },
    });
    const path = "/api/studio/projects/" + project.id;
    const edit = await call(path, "PUT", { script: "Um roteiro válido.", scenes: [
      scene({ id: "manual", kind: "video", query: "waves" }),
      scene({ id: "outro", text: "Uma segunda frase.", kind: "card" }),
    ] });
    expect(edit.status).toBe(200);
    const interrupted = await runTask(project.id, "produce");
    expect(interrupted.task?.status).toBe("error");
    const { data: saved } = await call<StudioProject>(path);
    expect(saved.production).toMatchObject({ phase: "voice", status: "failed", error: expect.any(String) });
    expect(saved.scenes[0]).toMatchObject({ id: "manual", media: { source: "pexels" } });
    // O processo novo não tem o gerenciador de tarefas anterior.
    await db.query("update studio_projects set production = $2::jsonb where id = $1", [
      project.id, JSON.stringify({ ...saved.production, status: "running", error: null }),
    ]);
    // Uma fala ficou pronta em disco imediatamente antes da interrupção.
    const firstScene = saved.scenes[0]!;
    const cachedKey = voiceKey(firstScene.text, saved.settings.narration, deps.tts.model);
    const cachedFile = `p${project.id}-${firstScene.id}-${cachedKey}.wav`;
    writeFileSync(files.path("voice", cachedFile), wav(2));
    fails = false;
    fetcher.mockClear();
    const runner = new StudioRunner(deps);
    const task = { ...interrupted.task!, kind: "studio-produce" as const, progress: 0 };
    const log = vi.fn();
    await runner.run(task, { projectId: project.id }, log);
    expect(log).toHaveBeenCalledWith("Cenas e mídia recuperadas. Retomando a narração.");
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).hostname)).toEqual(["api.openai.com"]);
    const { data: ready } = await call<StudioProject>(path);
    expect(ready.production).toMatchObject({ phase: "review", status: "ready", error: null });
    expect(ready.scenes[0]).toMatchObject({ id: "manual", media: saved.scenes[0]!.media, audio: { file: cachedFile, durationSec: 2 } });
  });

  it("bloqueia edição de cenas durante uma tarefa e não junta tarefas iguais", async () => {
    let release!: () => void;
    const renderWait = new Promise<void>((done) => (release = done));
    const { call, tasks, db } = await setup({ renderWait });
    const settings = { ...defaultStudioSettings(), narration: { ...defaultStudioSettings().narration, mode: "none" as const } };
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", { title: "Sem voz", settings });
    await call(`/api/studio/projects/${project.id}`, "PUT", { scenes: [scene({})] });
    const first = await call<TaskApi>(`/api/studio/projects/${project.id}/tasks/render`, "POST", {});
    const again = await call<TaskApi>(`/api/studio/projects/${project.id}/tasks/render`, "POST", {});
    expect(again.data.id).toBe(first.data.id);
    // A trilha do Estúdio não espera a do YouTube, e vice-versa.
    tasks.enqueue("titles");
    await vi.waitFor(() => expect(tasks.list().find((t) => t.kind === "titles")?.status).toBe("done"));
    expect((await call(`/api/studio/projects/${project.id}`, "PUT", { scenes: [] })).status).toBe(409);
    expect((await call(`/api/studio/projects/${project.id}`, "PUT", { title: "Novo nome" })).status).toBe(200);
    release();
    await tasks.idle();
    expect(tasks.get(first.data.id)).toMatchObject({ status: "done", ref: `studio:${project.id}` });
    expect((await db.query<{ render: unknown }>("select render from studio_projects")).rows[0]!.render).not.toBeNull();
  });
});

describe("voz grátis (Piper)", () => {
  it("gera a voz no computador em lote, com créditos e amostra", async () => {
    const calls: { items: number; voice: string; speed: number }[] = [];
    const localTts: LocalTts = {
      status: () => ({ python: true, ready: calls.length > 0 }),
      async speak(items, voice, speed, _log, progress) {
        calls.push({ items: items.length, voice, speed });
        return items.map((item, i) => {
          writeFileSync(item.out, normalizeWav(wav(1 + i)).wav);
          progress?.(i + 1);
          return 1 + i;
        });
      },
    };
    const { call, runTask } = await setup({ localTts });
    const status = await call<StudioStatus>("/api/studio");
    expect(status.data.localTts).toEqual({ python: true, ready: false });
    const { data: project } = await call<StudioProject>("/api/studio/projects", "POST", { title: "Grátis", settings: { language: "en-US" } });
    expect(project.settings.narration).toMatchObject({ mode: "tts", engine: "piper", localVoice: "en_US-joe-medium" });
    expect((await call("/api/studio/voice-sample", "POST", { voice: "en_US-joe-medium" })).status).toBe(409);
    const setupTask = await runTask(project.id, "voice", { setup: true });
    expect(setupTask.task).toMatchObject({ status: "done" });
    expect(calls[0]).toMatchObject({ items: 0, voice: "en_US-joe-medium" });
    await call(`/api/studio/projects/${project.id}`, "PUT", { scenes: [scene({ id: "a", text: "Hello there." }), scene({ id: "b", text: "Second scene." })] });
    const voice = await runTask(project.id, "voice");
    expect(voice.task).toMatchObject({ status: "done", progress: 1 });
    expect(calls[1]).toMatchObject({ items: 2, voice: "en_US-joe-medium", speed: 1 });
    const current = (await call<StudioProject>(`/api/studio/projects/${project.id}`)).data;
    expect(current.scenes.map((s) => s.durationSec)).toEqual([1.3, 2.3]);
    expect(current.scenes[0]!.audio!.key).toBe(voiceKey("Hello there.", current.settings.narration, "gpt-4o-mini-tts"));
    const sample = await call<{ file: string }>("/api/studio/voice-sample", "POST", { voice: "pt_BR-faber-medium" });
    expect(sample.data.file).toBe("amostra-pt_BR-faber-medium.wav");
    expect((await call("/api/studio/voice-sample", "POST", { voice: "en_US-lessac-medium" })).status).toBe(400);
  });
});

describe("áudio e bancos", () => {
  it("lê WAV gerado em fluxo e reescreve o cabeçalho", () => {
    const streamed = wav(1.5, true);
    expect(parseWav(streamed).durationSec).toBeCloseTo(1.5, 3);
    const { wav: fixed, info } = normalizeWav(streamed);
    expect(fixed.readUInt32LE(40)).toBe(72_000);
    expect(fixed.readUInt32LE(4)).toBe(36 + 72_000);
    expect(info.durationSec).toBeCloseTo(1.5, 3);
    expect(() => parseWav(Buffer.from("not a wav file at all, definitely not one"))).toThrow("WAV inválido");
  });

  it("escolhe o menor arquivo que cobre 1080p e uma prévia leve", () => {
    const item = normalizePexelsVideo(PEXELS_VIDEOS.videos[0]!);
    expect(item).toMatchObject({ downloadUrl: "https://videos.pexels.com/video-files/101/hd.mp4", previewUrl: "https://videos.pexels.com/video-files/101/sd.mp4", durationSec: 12 });
    expect(normalizePexelsVideo({ ...PEXELS_VIDEOS.videos[0]!, video_files: [] })).toBeNull();
  });

  it("recusa voz sem chave e textos grandes demais", async () => {
    await expect(createTtsClient("").speak("oi", { voice: "marin", speed: 1, instructions: "" })).rejects.toThrow("OPENAI_API_KEY");
    await expect(createTtsClient("k", undefined, router()).speak("x".repeat(5000), { voice: "marin", speed: 1, instructions: "" })).rejects.toThrow("4096");
  });
});

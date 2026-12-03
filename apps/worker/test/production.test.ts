import { expect, it, vi } from "vitest";
import type { MoldApi } from "@minerador/core";
import { createProductionClient } from "../src/ai/production";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/server/app";
import { TaskManager } from "../src/server/tasks";

it("extrai e exibe moldes locais sem Claude e preserva a fila para futura análise por IA", async () => {
  const db = await openMemoryDb();
  try {
    await migrate(db);
    await db.query("insert into channels (channel_id,title) values ('test-channel','Canal')");
    await db.query("insert into videos (video_id,channel_id,title,published_at,views) values ('example1234','test-channel','10 coisas que GTA 6 mudou',now(),54000)");
    const tasks = new TaskManager({ db, hasYoutubeKey: false, youtube: async () => { throw new Error("unused"); }, ai: async () => null });
    const app = createApp({ db, tasks, meta: { claudeKey: false, youtubeKey: false, claudeModel: "", scheduler: false } });
    tasks.enqueue("titles");
    await tasks.idle();
    expect(tasks.list()[0]).toMatchObject({ status: "done", log: ["Modo local: 1 moldes extraídos de 1 títulos."] });
    const molds = await (await app.request("/api/molds?minCount=1")).json() as { items: MoldApi[] };
    expect(molds.items[0]).toMatchObject({ template: "[NÚMERO] coisas sobre [TEMA]", videos: 1 });
    const { rows } = await db.query("select title_analyzed_at from videos");
    expect(rows[0]).toMatchObject({ title_analyzed_at: null });
  } finally { await db.close(); }
});

it("modela a capa por referência, guarda a legenda e vincula a transcrição de áudio ao vídeo", async () => {
  const db = await openMemoryDb();
  try {
    await migrate(db);
    const id = "example1234";
    const mockedFetch = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes("ytimg.com")) return new Response("image", { headers: { "content-type": "image/jpeg" } });
      const form = init?.body as FormData;
      if (String(url).endsWith("images/edits")) {
        expect(form.get("size")).toBe("1536x864");
        expect(form.get("image")).toBeInstanceOf(File);
        return Response.json({ data: [{ b64_json: "aW1hZ2U=" }] });
      }
      expect(form.get("model")).toBe("gpt-transcribe");
      return Response.json({ text: "Texto do começo ao fim." });
    });
    const tasks = new TaskManager({ db, hasYoutubeKey: false, youtube: async () => { throw new Error("unused"); }, ai: async () => null });
    const app = createApp({ db, tasks, productionClient: createProductionClient("test", mockedFetch), meta: { claudeKey: false, youtubeKey: false, claudeModel: "", scheduler: false } });
    const post = (path: string, body: object) => app.request(path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    expect((await post("/api/production/thumbnail", { videoId: "https://example.com", brief: "Teste" })).status).toBe(400);
    expect(await (await post("/api/production/thumbnail", { videoId: id, brief: "Uma cena noturna" })).json()).toEqual({ png: "aW1hZ2U=" });
    expect((await post("/api/ext/production/transcript", { videoId: id, text: "Legenda pública." })).status).toBe(200);
    expect(await (await app.request(`/api/production/transcript/${id}`)).json()).toMatchObject({ transcript: { text: "Legenda pública.", source: "youtube", language: null, kind: null } });
    const body = new FormData();
    body.set("file", new Blob(["audio"]), "sample.wav");
    body.set("videoId", id);
    expect((await app.request("/api/production/audio", { method: "POST", body })).status).toBe(200);
    expect(await (await app.request(`/api/production/transcript/${id}`)).json()).toMatchObject({ transcript: { text: "Texto do começo ao fim.", source: "openai" } });
    expect(mockedFetch).toHaveBeenCalledTimes(3);
  } finally { await db.close(); }
});

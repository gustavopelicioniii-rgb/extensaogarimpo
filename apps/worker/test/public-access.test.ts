import { expect, test } from "vitest";
import { openMemoryDb } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/server/app";
import { publicRead } from "../src/server/public-access";

test("só leituras das telas ficam abertas", () => {
  for (const path of ["/api/meta", "/api/videos", "/api/channels/UCx", "/api/finder/overview", "/api/library", "/api/ext/features"]) expect(publicRead("GET", path), path).toBe(true);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(publicRead(method, "/api/folders"), method).toBe(false);
  for (const path of ["/api/videos.csv", "/api/channels.csv", "/api/library/export", "/api/library/%65xport", "/api/research/export", "/api/render-jobs/1/input", "/api/creation/status",
    "/api/ext/channel", "/api/ext/monetization/queue", "/api/v1/library/export", "/api/rota-nova", "/mcp", "/"]) expect(publicRead("GET", path), path).toBe(false);
});

test("sem senha o painel lê, mas não grava nem apaga", async () => {
  const db = await openMemoryDb();
  await migrate(db);
  const app = createApp({
    db, allowAnyHost: true,
    authorize: async (r: Request) => publicRead(r.method, new URL(r.url).pathname),
    meta: { youtubeKey: false, claudeKey: false, claudeModel: "test", scheduler: false },
    youtube: async () => null,
    tasks: { list: async () => [], get: async () => undefined, enqueue: async () => { throw new Error("não deveria coletar"); } },
  } as unknown as Parameters<typeof createApp>[0]);
  const call = (path: string, method = "GET") => app.request("https://painel.test" + path, { method, ...(method === "GET" ? {} : { headers: { "content-type": "application/json", origin: "https://painel.test" }, body: JSON.stringify({ name: "x", kind: "cycle" }) }) });
  expect((await call("/api/folders")).status).toBe(200);
  for (const [path, method] of [["/api/folders", "POST"], ["/api/folders/1", "DELETE"], ["/api/tasks", "POST"], ["/api/ext/token", "POST"]] as const) {
    const res = await call(path, method);
    expect(res.status, path).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Basic");
  }
  expect((await db.query("select id from folders")).rows).toHaveLength(0);
  await db.close();
}, 60_000);

import { Hono } from "hono";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";
import { createApp } from "../src/server/app";
import { extensionAuthorized, extensionCanAccess, registerExtensionAccessRoutes } from "../src/server/ext-access";

let db: Db;
let app: Hono;
beforeEach(async () => {
  db = await openMemoryDb();
  await migrate(db);
  app = new Hono();
  registerExtensionAccessRoutes(app, db, () => new Date());
});
afterEach(() => db.close());

const request = (token: string, path = "/api/ext/ping", method = "GET") => new Request(`https://garimpo.example${path}`, { method, headers: { authorization: `Bearer ${token}` } });

it("o código abre só as rotas da extensão", () => {
  const channel = "UC" + "a".repeat(22);
  for (const [method, path] of [["GET", "/api/ext/ping"], ["PUT", "/api/ext/features"], ["POST", "/api/ext/production/transcript"], ["POST", "/api/folders/3/channels"], ["DELETE", `/api/folders/3/channels/${channel}`]] as const) expect(extensionCanAccess(method, path), path).toBe(true);
  for (const [method, path] of [["POST", "/api/ext/token"], ["GET", "/"], ["GET", "/api/channels"], ["GET", "/api/blocked"], ["DELETE", "/api/extension-access"], ["DELETE", "/api/folders/3"], ["GET", "/api/ext/../channels"]] as const) expect(extensionCanAccess(method, path), path).toBe(false);
});

it("cria, guarda só o resumo, aceita e cancela", async () => {
  const { token } = (await (await app.request("/api/ext/token", { method: "POST" })).json()) as { token: string };
  expect(token).toMatch(/^grmx_[\w-]{43}$/);
  expect(JSON.stringify((await db.query("select * from extension_tokens")).rows)).not.toContain(token);
  expect(await extensionAuthorized(db, request(token))).toBe(true);
  expect(await extensionAuthorized(db, request(token, "/api/channels"))).toBe(false);
  expect(await extensionAuthorized(db, request("grmx_" + "x".repeat(43)))).toBe(false);
  expect(await (await app.request("/api/extension-access")).json()).toMatchObject({ connected: 1, lastUsedAt: expect.any(String) });
  expect(await (await app.request("/api/extension-access", { method: "DELETE" })).json()).toEqual({ revoked: 1 });
  expect(await extensionAuthorized(db, request(token))).toBe(false);
});

it("no servidor, o código passa na extensão e não abre o painel", async () => {
  const { token } = (await (await app.request("/api/ext/token", { method: "POST" })).json()) as { token: string };
  const site = createApp({
    db,
    tasks: { list: () => [], get: () => undefined, enqueue: () => { throw new Error("não usado"); } },
    meta: { youtubeKey: false, claudeKey: false, claudeModel: "x", scheduler: false },
    youtube: async () => null,
    allowAnyHost: true,
    authorize: (r) => extensionAuthorized(db, r),
  });
  const status = async (path: string, method = "GET") => (await site.fetch(request(token, path, method))).status;
  expect(await status("/api/ext/ping")).toBe(200);
  expect(await status("/api/blocked")).toBe(401);
  expect(await status("/api/ext/token", "POST")).toBe(401);
  expect(await status("/api/extension-access", "DELETE")).toBe(401);
});

import { timingSafeEqual } from "node:crypto";
import type { TaskApi } from "@minerador/core";
import { waitUntil } from "@vercel/functions";
import { bodyLimit } from "hono/body-limit";
import { DEFAULT_CLAUDE_MODEL } from "../ai/llm";
import {configuredAi} from "../ai/context";
import {aiConfigured,freeAiMode} from "../ai/openrouter";
import { loadConfig } from "../config";
import { openDb } from "../db/client";
import { getRules } from "../db/repo";
import { YouTubeClient } from "../youtube/client";
import { QuotaManager } from "../youtube/quota";
import { createApp } from "./app";
import { TaskManager } from "./tasks";
import { handleMcpRequest } from "../mcp/remote";

export async function cloudApp() {
  const config = loadConfig(process.env);
  const password = process.env.GARIMPO_WEB_PASSWORD;
  if (!config.databaseUrl || !password || password.length < 20) throw new Error("Configuração de produção incompleta.");
  const expected = Buffer.from("Basic " + Buffer.from(`garimpo:${password}`).toString("base64"));
  const db = await openDb(config);
  const freeOnly=freeAiMode();
  const claudeKey = !freeOnly&&Boolean(process.env.ANTHROPIC_API_KEY);
  const youtube = async () => {
    const rules = await getRules(db);
    const quota = new QuotaManager(db, rules);
    return { db, rules, quota, yt: new YouTubeClient({ apiKey: config.youtubeApiKey, quota }) };
  };
  const readTasks = async (id: number | null = null) => {
    const { rows } = await db.query<{ snapshot: TaskApi; expired: boolean }>(
      `select snapshot, created_at < now() - interval '5 minutes' as expired from cloud_tasks
       where snapshot is not null and ($1::int is null or id = $1) order by id desc limit 50`, [id],
    );
    return rows.map(({ snapshot, expired }) => expired && ["queued", "running"].includes(snapshot.status)
      ? { ...snapshot, status: "error" as const, error: "A execução foi interrompida. Tente novamente." }
      : snapshot);
  };
  const panel = createApp({
    background: waitUntil,
    db, allowAnyHost: true, openaiKey: freeOnly?undefined:process.env.OPENAI_API_KEY, radarCronSecret: process.env.CRON_SECRET,
    authorize: (request) => {
      const actual = Buffer.from(request.headers.get("authorization") ?? "");
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
    meta: { youtubeKey: Boolean(config.youtubeApiKey), claudeKey, claudeModel: config.claudeModel ?? DEFAULT_CLAUDE_MODEL, scheduler: false,aiAvailable:aiConfigured(),aiProvider:freeOnly?"openrouter-free":"anthropic",freeOnly },
    youtube: async () => config.youtubeApiKey ? youtube() : null,
    tasks: {
      list: () => readTasks(),
      get: async (id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? (await readTasks(id))[0] : undefined,
      enqueue: async (kind, opts) => {
        const { rows } = await db.query<{ id: number }>("insert into cloud_tasks default values returning id");
        const tasks = new TaskManager({
          db, youtube, hasYoutubeKey: Boolean(config.youtubeApiKey),
          ai: () => configuredAi(db),
          persist: async (task) => { await db.query("update cloud_tasks set snapshot = $2::jsonb where id = $1", [task.id, JSON.stringify(task)]); },
        });
        const task = tasks.enqueue(kind, opts, rows[0]!.id);
        waitUntil(tasks.idle().catch(() => console.error("Não foi possível persistir a tarefa.")));
        return task;
      },
    },
  });
  const token = process.env.GARIMPO_MCP_TOKEN?.trim();
  const mcpAuthorization = token && token.length >= 32 ? Buffer.from(`Bearer ${token}`) : null;
  const internalOrigin = new URL("https://garimpo.internal");
  const readPanel: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== internalOrigin.origin || !url.pathname.startsWith("/api/") || request.method !== "GET") {
      return new Response(null, { status: 403 });
    }
    request.headers.set("authorization", expected.toString());
    return panel.fetch(request);
  };
  const { Hono } = await import("hono");
  const app = new Hono();
  app.use("/mcp", async (c, next) => {
    const actual = Buffer.from(c.req.header("authorization") ?? "");
    if (!mcpAuthorization || actual.length !== mcpAuthorization.length || !timingSafeEqual(actual, mcpAuthorization)) {
      return c.text("Token MCP necessário.", 401, { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" });
    }
    if (c.req.header("origin") && c.req.header("origin") !== new URL(c.req.url).origin) return c.text("Origem não permitida.", 403);
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.post("/mcp", bodyLimit({ maxSize: 65_536 }), (c) => handleMcpRequest(c.req.raw, internalOrigin, readPanel));
  app.all("/mcp", (c) => c.body(null, 405, { Allow: "POST" }));
  app.all("*", (c) => panel.fetch(c.req.raw));
  return app;
}

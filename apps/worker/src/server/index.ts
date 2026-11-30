import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { DEFAULT_CLAUDE_MODEL } from "../ai/llm";
import {configuredAi} from "../ai/context";
import {aiConfigured,aiProvider,freeAiMode} from "../ai/openrouter";
import { ROOT_DIR, type AppConfig } from "../config";
import type { Db } from "../db/client";
import { getRules } from "../db/repo";
import { YouTubeClient } from "../youtube/client";
import { QuotaManager } from "../youtube/quota";
import { createApp } from "./app";
import { snapshotWebDist } from "./web-dist";
import { startScheduler, TaskManager } from "./tasks";
export interface ServeOptions {
  port: number;
  host: string;
  scheduler: boolean;
}

export function hasClaudeCredential(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_AUTH_TOKEN?.trim());
}

/** Sobe API + painel. Resolve quando o servidor fecha (Ctrl+C). */
export async function startServer(db: Db, config: AppConfig, opts: ServeOptions): Promise<void> {
  const freeOnly=freeAiMode();
  const claudeKey = !freeOnly&&hasClaudeCredential();
  const youtube = async () => {
    const rules = await getRules(db);
    const quota = new QuotaManager(db, rules);
    return { db, rules, quota, yt: new YouTubeClient({ apiKey: config.youtubeApiKey, quota }) };
  };
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(opts.host);
  const ai = () => configuredAi(db);

  const tasks = new TaskManager({
    db,
    hasYoutubeKey: Boolean(config.youtubeApiKey),
    youtube,
    ai,
  });
  const web = snapshotWebDist(resolve(ROOT_DIR, "apps/web/dist"));
  try {
    const app = createApp({
      db,
      tasks,
      meta: {
        youtubeKey: Boolean(config.youtubeApiKey),
        claudeKey,
        aiAvailable:aiConfigured(),aiProvider:aiProvider(),freeOnly,
        claudeModel: config.claudeModel ?? DEFAULT_CLAUDE_MODEL,
        scheduler: opts.scheduler,
      },
      webDist: web.path,
      allowAnyHost: !loopback,
      openaiKey: loopback&&!freeOnly ? process.env.OPENAI_API_KEY?.trim() : undefined,
      youtube: async () => (config.youtubeApiKey ? youtube() : null),
    });

    if (!loopback) {
      console.warn(`⚠ Painel aberto em ${opts.host}: qualquer um na rede consegue usar (não há login).`);
    }
    const stopScheduler = opts.scheduler ? startScheduler(tasks, db, console.log) : () => undefined;

    await new Promise<void>((done) => {
      const server = serve({ fetch: app.fetch, port: opts.port, hostname: opts.host }, (info) => {
        console.log(`Painel em http://${opts.host === "0.0.0.0" ? "127.0.0.1" : opts.host}:${info.port}  (Ctrl+C para sair)`);
        if (opts.scheduler) console.log("Agendador ligado: ciclo automático a cada schedulerIntervalMinutes.");
      });
      const shutdown = () => {
        console.log("\nEncerrando…");
        stopScheduler();
        server.close(() => done());
        // Tarefa longa em andamento não segura o desligamento por mais de 5 s.
        setTimeout(() => done(), 5_000).unref();
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
  } finally {
    web.dispose();
  }
}

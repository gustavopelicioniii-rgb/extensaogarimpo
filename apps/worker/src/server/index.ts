import { isAbsolute, join, resolve } from "node:path";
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
import { StudioFiles } from "../studio/files";
import { createPiper } from "../studio/piper";
import { StudioRunner } from "../studio/runner";
import { createStockClient } from "../studio/stock";
import { createTtsClient, DEFAULT_TTS_MODEL } from "../studio/tts";

/** Pasta do Estúdio (mídia baixada, vozes e MP4). STUDIO_DIR permite usar outro disco. */
export function studioDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.STUDIO_DIR?.trim() || ".data/studio";
  return isAbsolute(dir) ? dir : resolve(ROOT_DIR, dir);
}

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

  // Estúdio: a chave paga da OpenAI só vale com o painel restrito a este computador (como na Produção).
  const files = new StudioFiles(studioDir());
  const localTts = createPiper(join(studioDir(), "tts"));
  const stock = createStockClient(db, { pexels: process.env.PEXELS_API_KEY, pixabay: process.env.PIXABAY_API_KEY });
  const tts = createTtsClient(loopback&&!freeOnly ? process.env.OPENAI_API_KEY?.trim() ?? "" : "", process.env.OPENAI_TTS_MODEL?.trim() || DEFAULT_TTS_MODEL);
  const selfHost = ["0.0.0.0", "::", "localhost"].includes(opts.host) ? "127.0.0.1" : opts.host.includes(":") ? `[${opts.host}]` : opts.host;
  const runner = new StudioRunner({
    db, files, stock, tts, localTts, ai,
    mediaBase: `http://${selfHost}:${opts.port}`,
    // Import dinâmico: o Remotion (bundler + Chrome) só carrega na primeira renderização.
    renderer: async () => (await import("../studio/render")).createRemotionRenderer(),
  });

  const tasks = new TaskManager({
    db,
    hasYoutubeKey: Boolean(config.youtubeApiKey),
    youtube,
    ai,
    studio: runner,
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
      studio: { files, stock, tts, runner, localTts },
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

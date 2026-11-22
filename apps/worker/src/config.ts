import { existsSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export interface AppConfig {
  youtubeApiKey: string;
  databaseUrl?: string;
  pgliteDir: string;
  /** Modelo do Claude (CLAUDE_MODEL); vazio = padrão do worker. A credencial vem de ANTHROPIC_API_KEY. */
  claudeModel?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const envFile = resolve(ROOT_DIR, ".env");
  if (env === process.env && existsSync(envFile)) process.loadEnvFile(envFile);

  const dir = env.PGLITE_DIR?.trim() || ".data/pglite";
  return {
    youtubeApiKey: env.YOUTUBE_API_KEY?.trim() ?? "",
    databaseUrl: env.DATABASE_URL?.trim() || undefined,
    pgliteDir: isAbsolute(dir) ? dir : resolve(ROOT_DIR, dir),
    claudeModel: env.CLAUDE_MODEL?.trim() || undefined,
  };
}

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT_DIR } from "../config";

export function localMcpSetup(panel: string) {
  return {
    mcpServers: {
      garimpo: {
        command: process.execPath,
        args: ["--import", pathToFileURL(join(ROOT_DIR, "node_modules", "tsx", "dist", "loader.mjs")).href, join(ROOT_DIR, "apps", "worker", "src", "mcp", "cli.ts")],
        env: { GARIMPO_PANEL_URL: panel },
      },
    },
  };
}

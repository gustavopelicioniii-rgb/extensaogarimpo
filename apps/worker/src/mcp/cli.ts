import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../config";
import { serveRemoteMcp } from "./remote";
import { localMcpSetup } from "./setup";
import { createGarimpoMcp, loopbackUrl } from "./tools";

async function main() {
  loadConfig();
  const panel = loopbackUrl(process.env.GARIMPO_PANEL_URL?.trim() || "http://127.0.0.1:5177");
  if (process.argv[2] === "--config") {
    console.log(JSON.stringify(localMcpSetup(panel.origin), null, 2));
    return;
  }
  if (process.argv[2] === "--http") {
    const port = Number(process.env.GARIMPO_MCP_PORT || 5192);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("GARIMPO_MCP_PORT inválida.");
    await serveRemoteMcp(panel, port);
    return;
  }
  await createGarimpoMcp(panel).connect(new StdioServerTransport());
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});

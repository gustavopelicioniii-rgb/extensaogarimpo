import { serve } from "@hono/node-server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { createGarimpoMcp } from "./tools";

export const MCP_SCOPE = "garimpo:read";
export const MCP_METADATA = "/.well-known/oauth-protected-resource/mcp";

export async function handleMcpRequest(request: Request, panel: URL, fetcher?: typeof fetch) {
  const server = createGarimpoMcp(panel, fetcher);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}

export function remoteConfig(env: NodeJS.ProcessEnv) {
  const resource = env.GARIMPO_MCP_RESOURCE?.trim();
  const issuer = env.GARIMPO_MCP_ISSUER?.trim();
  const jwks = env.GARIMPO_MCP_JWKS_URL?.trim();
  const subjects = env.GARIMPO_MCP_SUBJECTS?.split(",").map((value) => value.trim()).filter(Boolean);
  if (!resource || !issuer || !jwks || !subjects?.length) return null;
  const urls = [resource, issuer, jwks].map((value) => new URL(value));
  if (urls.some((url) => url.protocol !== "https:" || url.username || url.password || url.search || url.hash) || urls[0]?.pathname !== "/mcp") {
    throw new Error("As URLs de OAuth precisam de HTTPS. GARIMPO_MCP_RESOURCE deve terminar em /mcp.");
  }
  return { resource, issuer, jwks: urls[2]!, subjects };
}

export function createRemoteMcpApp(
  panel: URL,
  config: NonNullable<ReturnType<typeof remoteConfig>>,
  keys: JWTVerifyGetKey = createRemoteJWKSet(config.jwks),
) {
  const app = new Hono();
  const metadataUrl = new URL(MCP_METADATA, config.resource);
  const challenge = `Bearer resource_metadata="${metadataUrl.href}", scope="${MCP_SCOPE}"`;
  app.get(MCP_METADATA, (c) => c.json({
    resource: config.resource, authorization_servers: [config.issuer],
    scopes_supported: [MCP_SCOPE], bearer_methods_supported: ["header"],
  }));
  app.use("/mcp", async (c, next) => {
    if (c.req.header("origin") && c.req.header("origin") !== metadataUrl.origin) return c.text("Origem não permitida.", 403);
    const token = c.req.header("authorization")?.match(/^Bearer ([\w.-]{1,8192})$/i)?.[1];
    if (!token) return c.text("Token de acesso necessário.", 401, { "WWW-Authenticate": challenge });
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, { issuer: config.issuer, audience: config.resource, requiredClaims: ["exp"], algorithms: ["RS256", "ES256", "PS256", "EdDSA"] }));
    } catch {
      return c.text("Token de acesso inválido.", 401, { "WWW-Authenticate": `${challenge}, error="invalid_token"` });
    }
    const scopes = typeof payload.scope === "string" ? payload.scope.split(/\s+/) : Array.isArray(payload.scp) ? payload.scp : [];
    if (!scopes.includes(MCP_SCOPE)) return c.text("O token precisa de garimpo:read.", 403, { "WWW-Authenticate": `${challenge}, error="insufficient_scope"` });
    if (!payload.sub || !config.subjects.includes(payload.sub)) return c.text("Conta sem acesso ao Garimpo.", 403);
    await next();
  });
  app.post("/mcp", bodyLimit({ maxSize: 65_536 }), (c) => handleMcpRequest(c.req.raw, panel));
  app.all("/mcp", (c) => c.text("Use POST.", 405, { Allow: "POST" }));
  return app;
}

export async function serveRemoteMcp(panel: URL, port: number) {
  const config = remoteConfig(process.env);
  if (!config) throw new Error("Configure GARIMPO_MCP_RESOURCE, GARIMPO_MCP_ISSUER, GARIMPO_MCP_JWKS_URL e GARIMPO_MCP_SUBJECTS.");
  const app = createRemoteMcpApp(panel, config);
  await new Promise<void>((resolve, reject) => {
    const http = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, () => {
      console.error(`MCP com OAuth em 127.0.0.1:${port}/mcp. Encaminhe apenas /mcp e ${MCP_METADATA} pelo proxy HTTPS.`);
    });
    const stop = () => { http.close(); };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    http.once("error", reject);
    http.once("close", () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      resolve();
    });
  });
}

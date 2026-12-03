import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { expect, it, vi } from "vitest";
import { createRemoteMcpApp, MCP_METADATA, MCP_SCOPE, remoteConfig } from "../src/mcp/remote";
import { createGarimpoMcp, loopbackUrl } from "../src/mcp/tools";
import { appLibrary, GARIMPO_UI_URI } from "../src/mcp/ui";

const panel = loopbackUrl("http://127.0.0.1:5177");

it("anuncia ferramentas de leitura e consulta vídeos no painel com os filtros recebidos", async () => {
  const fetcher = vi.fn<typeof fetch>(async (url) => String(url).endsWith("/api/radar")
    ? Response.json({ completedAt: "2026-11-13T11:00:00Z", videos: [{ videoId: "example0001", title: "GTA 6", audioLanguage: "pt" }], channels: [] })
    : Response.json({ total: 1, items: [{ videoId: "example0001", title: "GTA 6", views: 4200, vph: null, vphLifetime: 125 }] }));
  const server = createGarimpoMcp(panel, fetcher);
  const client = new Client({ name: "test", version: "1" });
  const [clientLink, serverLink] = InMemoryTransport.createLinkedPair();
  await server.connect(serverLink);
  await client.connect(clientLink);
  try {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(12);
    expect(tools.map(tool=>tool.name)).toEqual(expect.arrayContaining(["garimpo_oportunidades","garimpo_cobertura","garimpo_comparar_canais","garimpo_biblioteca","garimpo_acompanhamentos","garimpo_similares_por_texto"]));
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
    const result = await client.callTool({ name: "garimpo_buscar_videos", arguments: { query: "GTA 6", days: 90, format: "short", limit: 3 } });
    expect(result.structuredContent).toMatchObject({ total: 1, videos: [{ title: "GTA 6", viewsPerHourMeasured: null, viewsPerHourLifetime: 125 }] });
    const [url, options] = fetcher.mock.calls[0]!;
    expect(String(url)).toContain("/api/videos?q=GTA+6&days=90&limit=3");
    expect(String(url)).toContain("shorts=only");
    expect(options?.redirect).toBe("error");
    const invalid = await client.callTool({ name: "garimpo_buscar_videos", arguments: { limit: 100 } });
    expect(invalid.isError).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const radar = await client.callTool({ name: "garimpo_recomendacoes_modelagem", arguments: { limit: 1 } });
    expect(radar.structuredContent).toMatchObject({ videos: [{ title: "GTA 6", audioLanguage: "pt" }] });
    expect(() => loopbackUrl("https://outside.example/")).toThrow();
  } finally {
    await client.close();
    await server.close();
  }
});

it("descobre o OAuth e exige assinatura, audiência, escopo e conta autorizada no MCP remoto", async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
  const config = remoteConfig({
    GARIMPO_MCP_RESOURCE: "https://mcp.example/mcp",
    GARIMPO_MCP_ISSUER: "https://login.example/",
    GARIMPO_MCP_JWKS_URL: "https://login.example/jwks",
    GARIMPO_MCP_SUBJECTS: "owner",
  })!;
  const app = createRemoteMcpApp(panel, config, keys);
  const token = (scope = MCP_SCOPE, sub = "owner", audience = config.resource) => new SignJWT({ scope })
    .setProtectedHeader({ alg: "ES256" }).setIssuer(config.issuer).setAudience(audience).setSubject(sub).setExpirationTime("2m").sign(privateKey);
  expect((await app.request(MCP_METADATA)).status).toBe(200);
  expect((await app.request("/mcp", { method: "POST" })).headers.get("WWW-Authenticate")).toContain(MCP_METADATA);
  const request = (value: string) => app.request("/mcp", { method: "POST", headers: { authorization: `Bearer ${value}` } });
  expect((await request(await token("wrong"))).status).toBe(403);
  expect((await request(await token(MCP_SCOPE, "other"))).status).toBe(403);
  expect((await request(await token(MCP_SCOPE, "owner", "other-resource"))).status).toBe(401);
  const transport = new StreamableHTTPClientTransport(new URL(config.resource), {
    requestInit: { headers: { authorization: `Bearer ${await token()}` } },
    fetch: async (input, init) => app.fetch(new Request(input, init)),
  });
  const client = new Client({ name: "remote-test", version: "1" });
  try {
    await client.connect(transport);
    expect((await client.listTools()).tools).toHaveLength(12);
  } finally { await client.close(); }
});

it("liga buscas de vídeos e canais e o detalhe do canal a uma tela do MCP Apps com fotos do YouTube liberadas", async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ items: [{ channelId: "UC1234567890123456789012", title: "Canal", handle: "@canal", avatarUrl: "https://yt3.ggpht.com/a.jpg", subs: 1000, nicheName: "Games", subniche: "GTA", isFaceless: true }] }));
  const server = createGarimpoMcp(panel, fetcher);
  const client = new Client({ name: "test", version: "1" });
  const [clientLink, serverLink] = InMemoryTransport.createLinkedPair();
  await server.connect(serverLink);
  await client.connect(clientLink);
  try {
    const { tools } = await client.listTools();
    for (const name of ["garimpo_buscar_canais", "garimpo_buscar_videos", "garimpo_detalhar_canal", "garimpo_recomendacoes_modelagem", "garimpo_oportunidades", "garimpo_comparar_canais", "garimpo_biblioteca", "garimpo_similares_por_texto"]) {
      expect(tools.find((t) => t.name === name)?._meta).toMatchObject({ ui: { resourceUri: GARIMPO_UI_URI } });
    }
    const { contents } = await client.readResource({ uri: GARIMPO_UI_URI });
    const page = contents[0] as { mimeType: string; text: string; _meta?: { ui?: { csp?: { resourceDomains?: string[] } } } };
    expect(page.mimeType).toBe("text/html;profile=mcp-app");
    expect(page.text).toContain("const GarimpoApp = ");
    expect(page.text).not.toMatch(/export\s*\{[^}]*as App/);
    expect(page._meta?.ui?.csp?.resourceDomains).toContain("https://yt3.ggpht.com");
    const result = await client.callTool({ name: "garimpo_buscar_canais", arguments: { query: "gta" } });
    expect(result.structuredContent).toMatchObject({ channels: [{ title: "Canal", avatar: "https://yt3.ggpht.com/a.jpg", subniche: "GTA", faceless: true }] });
  } finally {
    await client.close();
    await server.close();
  }
});

it("recusa a biblioteca da tela num formato que não sabe converter", () => {
  expect(appLibrary("var a=1;export{a as App};")).toContain("const GarimpoApp = a;");
  expect(() => appLibrary("export default 1")).toThrow();
});

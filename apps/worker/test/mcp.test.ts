import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { expect, it, vi } from "vitest";
import { createRemoteMcpApp, MCP_METADATA, MCP_SCOPE, remoteConfig } from "../src/mcp/remote";
import { createGarimpoMcp, loopbackUrl } from "../src/mcp/tools";
import { appLibrary, GARIMPO_UI_URI, garimpoViewHtml } from "../src/mcp/ui";
import { mcpPanelAccess } from "../src/server/cloud";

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
    expect(tools).toHaveLength(17);
    expect(tools.map(tool=>tool.name)).toEqual(expect.arrayContaining(["garimpo_oportunidades","garimpo_cobertura","garimpo_comparar_canais","garimpo_biblioteca","garimpo_acompanhamentos","garimpo_similares_por_texto"]));
    expect(tools.filter((tool) => !tool.annotations?.readOnlyHint).map((tool) => tool.name).sort()).toEqual(["garimpo_favoritar", "garimpo_salvar_na_pasta"]);
    expect(tools.every((tool) => tool.annotations?.destructiveHint === false)).toBe(true);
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
    expect((await client.listTools()).tools).toHaveLength(17);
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
    for (const name of ["garimpo_buscar_canais", "garimpo_buscar_videos", "garimpo_detalhar_canal", "garimpo_recomendacoes_modelagem", "garimpo_oportunidades", "garimpo_comparar_canais", "garimpo_biblioteca", "garimpo_similares_por_texto", "garimpo_monetizacao", "garimpo_miniaturas_parecidas"]) {
      expect(tools.find((t) => t.name === name)?._meta).toMatchObject({ ui: { resourceUri: GARIMPO_UI_URI }, "openai/outputTemplate": GARIMPO_UI_URI });
    }
    const { contents } = await client.readResource({ uri: GARIMPO_UI_URI });
    const page = contents[0] as { mimeType: string; text: string; _meta?: { ui?: { csp?: { resourceDomains?: string[] } } } };
    expect(page.mimeType).toBe("text/html;profile=mcp-app");
    expect(page._meta).toMatchObject({ "openai/widgetDomain": "https://garimpo-youtube-hazel.vercel.app", "openai/widgetCSP": { resource_domains: expect.arrayContaining(["https://i.ytimg.com"]) } });
    expect(page.text).toContain("const GarimpoApp = ");
    expect(page.text).toContain("thumbs.v1");
    expect(page.text).toContain("monetization.v1");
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

it("salva canal numa pasta pelo nome, cria a pasta que falta e favorita vídeo e canal", async () => {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (method === "GET" && url.pathname === "/api/folders") return Response.json({ items: [{ id: 3, name: "CANAIS HISTORIAS", channels: 12 }] });
    if (method === "POST" && url.pathname === "/api/folders") return Response.json({ id: 9, name: "Terror", channels: 0 });
    if (method === "GET" && url.pathname.startsWith("/api/channels/")) return Response.json({ channel: { title: "Canal X", avatarUrl: "https://yt3.ggpht.com/x.jpg" } });
    return Response.json({ ok: true });
  });
  const server = createGarimpoMcp(panel, fetcher);
  const client = new Client({ name: "test", version: "1" });
  const [clientLink, serverLink] = InMemoryTransport.createLinkedPair();
  await server.connect(serverLink);
  await client.connect(clientLink);
  const channel = "UC1234567890123456789012";
  try {
    const existing = await client.callTool({ name: "garimpo_salvar_na_pasta", arguments: { channelId: channel, pasta: "canais historias" } });
    expect(existing.structuredContent).toMatchObject({ saved: true, folder: { id: 3, name: "CANAIS HISTORIAS" }, created: false });
    expect(calls.at(-1)).toEqual({ method: "POST", path: "/api/folders/3/channels", body: { channelId: channel } });
    const created = await client.callTool({ name: "garimpo_salvar_na_pasta", arguments: { channelId: channel, pasta: "Terror" } });
    expect(created.structuredContent).toMatchObject({ folder: { id: 9 }, created: true });
    const refused = await client.callTool({ name: "garimpo_salvar_na_pasta", arguments: { channelId: channel, pasta: "Outra", criarSeFaltar: false } });
    expect(refused.isError).toBe(true);
    await client.callTool({ name: "garimpo_favoritar", arguments: { kind: "channel", id: channel } });
    expect(calls.at(-1)).toEqual({ method: "PUT", path: `/api/bookmarks/channel/${channel}`, body: { title: "Canal X", thumbUrl: "https://yt3.ggpht.com/x.jpg" } });
    await client.callTool({ name: "garimpo_favoritar", arguments: { kind: "video", id: "example0001", title: "GTA 6" } });
    expect(calls.at(-1)).toMatchObject({ method: "PUT", path: "/api/bookmarks/video/example0001", body: { title: "GTA 6" } });
    expect((await client.callTool({ name: "garimpo_favoritar", arguments: { kind: "video", id: channel, title: "x" } })).isError).toBe(true);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  } finally {
    await client.close();
    await server.close();
  }
});

it("na nuvem o MCP só lê o painel, salva em pasta e favoritos e nunca exclui", () => {
  expect(mcpPanelAccess("GET", "/api/videos")).toBe(true);
  expect(mcpPanelAccess("POST", "/api/folders")).toBe(true);
  expect(mcpPanelAccess("POST", "/api/folders/3/channels")).toBe(true);
  expect(mcpPanelAccess("PUT", "/api/bookmarks/video/example0001")).toBe(true);
  expect(mcpPanelAccess("DELETE", "/api/folders/3")).toBe(false);
  expect(mcpPanelAccess("DELETE", "/api/bookmarks/video/example0001")).toBe(false);
  expect(mcpPanelAccess("POST", "/api/settings")).toBe(false);
  expect(mcpPanelAccess("POST", "/api/ext/channel/track")).toBe(false);
  expect(mcpPanelAccess("GET", "/oauth/token")).toBe(false);
});

it("o script da tela do MCP é JavaScript válido", () => {
  const scripts = [...garimpoViewHtml().matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  expect(scripts.length).toBeGreaterThan(0);
  // Só compila (sem rodar): um erro de sintaxe deixa a tela em branco no Claude e no ChatGPT.
  const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (body: string) => unknown;
  for (const body of scripts) expect(() => new AsyncFunction(body)).not.toThrow();
});

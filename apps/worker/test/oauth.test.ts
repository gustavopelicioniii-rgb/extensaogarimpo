import { createHash } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { mcpChallenge, oauthSecret, registerOAuthRoutes, validRedirect, verifyAccessToken } from "../src/mcp/oauth";

const ORIGIN = "https://garimpo.example";
const PASSWORD = "senha-do-painel-com-mais-de-20";
const secret = oauthSecret({ GARIMPO_WEB_PASSWORD: PASSWORD })!;
const app = new Hono();
registerOAuthRoutes(app, { secret, password: PASSWORD });
const call = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);
const form = (data: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString() });

describe("OAuth do MCP na nuvem", () => {
  it("publica a descoberta apontando para o próprio Garimpo", async () => {
    expect(await (await call("/.well-known/oauth-protected-resource/mcp")).json()).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
    expect(await (await call("/.well-known/oauth-authorization-server")).json()).toMatchObject({
      issuer: ORIGIN, token_endpoint: `${ORIGIN}/oauth/token`, registration_endpoint: `${ORIGIN}/oauth/register`, code_challenge_methods_supported: ["S256"],
    });
    expect(mcpChallenge(ORIGIN)).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`);
  });

  it("registra, autoriza com a senha e PKCE, troca o código e renova", async () => {
    const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
    const reg = await call("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [redirect], client_name: "ChatGPT" }) });
    expect(reg.status).toBe(201);
    const { client_id } = (await reg.json()) as { client_id: string };
    const verifier = "v".repeat(50);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const params = { client_id, redirect_uri: redirect, state: "xyz", code_challenge: challenge, code_challenge_method: "S256", response_type: "code" };
    const page = await call(`/oauth/authorize?${new URLSearchParams(params)}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("ChatGPT");
    expect((await call("/oauth/authorize", form({ ...params, password: "errada" }))).status).toBe(401);
    const ok = await call("/oauth/authorize", form({ ...params, password: PASSWORD }));
    expect(ok.status).toBe(302);
    const back = new URL(ok.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(redirect);
    expect(back.searchParams.get("state")).toBe("xyz");
    const code = back.searchParams.get("code")!;
    const bad = await call("/oauth/token", form({ grant_type: "authorization_code", code, client_id, redirect_uri: redirect, code_verifier: "x".repeat(50) }));
    expect(bad.status).toBe(400);
    const tok = await call("/oauth/token", form({ grant_type: "authorization_code", code, client_id, redirect_uri: redirect, code_verifier: verifier }));
    const tokens = (await tok.json()) as { access_token: string; refresh_token: string; token_type: string };
    expect(tokens.token_type).toBe("Bearer");
    expect(await verifyAccessToken(tokens.access_token, secret, ORIGIN)).toBe(true);
    expect(await verifyAccessToken(tokens.access_token, secret, "https://outro.example")).toBe(false);
    expect(await verifyAccessToken(tokens.refresh_token, secret, ORIGIN)).toBe(false);
    const again = await call("/oauth/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }));
    expect(await verifyAccessToken(((await again.json()) as { access_token: string }).access_token, secret, ORIGIN)).toBe(true);
    const other = oauthSecret({ GARIMPO_WEB_PASSWORD: "outra-senha-com-mais-de-20-letras" })!;
    expect(await verifyAccessToken(tokens.access_token, other, ORIGIN)).toBe(false);
  });

  it("recusa URL de retorno não registrada, sem PKCE ou insegura", async () => {
    expect(validRedirect("http://evil.example/cb")).toBe(false);
    expect(validRedirect("http://localhost:3000/cb")).toBe(true);
    const reg = await call("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }) });
    expect(reg.status).toBe(400);
    const ok = await call("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["https://a.example/cb"] }) });
    const { client_id } = (await ok.json()) as { client_id: string };
    const base = { client_id, redirect_uri: "https://b.example/cb", code_challenge: "c".repeat(43), code_challenge_method: "S256", response_type: "code" };
    expect((await call(`/oauth/authorize?${new URLSearchParams(base)}`)).status).toBe(400);
    expect((await call(`/oauth/authorize?${new URLSearchParams({ ...base, redirect_uri: "https://a.example/cb", code_challenge_method: "plain" })}`)).status).toBe(400);
    expect(oauthSecret({ GARIMPO_WEB_PASSWORD: "curta" })).toBeNull();
  });
});

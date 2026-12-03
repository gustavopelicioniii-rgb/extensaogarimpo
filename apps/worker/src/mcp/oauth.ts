/**
 * OAuth 2.1 do próprio Garimpo para o MCP na nuvem (ChatGPT e outros clientes que exigem login).
 *
 * - Descoberta: /.well-known/oauth-protected-resource/mcp e /.well-known/oauth-authorization-server
 * - Registro dinâmico de cliente (RFC 7591), sem banco: o client_id é um token assinado com as URLs de retorno.
 * - Autorização com PKCE S256: a página pede a senha do painel (GARIMPO_WEB_PASSWORD).
 * - Tokens: JWT HS256 com audiência = URL do /mcp, escopo garimpo:read; acesso 1 h, renovação 30 dias.
 *
 * O segredo vem de GARIMPO_OAUTH_SECRET ou é derivado da senha do painel (trocar a senha derruba os acessos).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import { jwtVerify, SignJWT } from "jose";

export const OAUTH_SCOPE = "garimpo:read";
export const PROTECTED_RESOURCE_PATH = "/.well-known/oauth-protected-resource/mcp";
const ACCESS_TTL = 3600;
const REFRESH_TTL = 30 * 86_400;
const CODE_TTL = 300;
const SUBJECT = "garimpo-owner";

type Kind = "client" | "code" | "access" | "refresh";

export function oauthSecret(env: NodeJS.ProcessEnv = process.env): Uint8Array | null {
  const explicit = env.GARIMPO_OAUTH_SECRET?.trim();
  if (explicit && explicit.length >= 32) return new TextEncoder().encode(explicit);
  const password = env.GARIMPO_WEB_PASSWORD;
  if (!password || password.length < 20) return null;
  return createHmac("sha256", "garimpo-oauth-v1").update(password).digest();
}

async function sign(secret: Uint8Array, kind: Kind, claims: Record<string, unknown>, ttl: number, issuer: string, audience: string) {
  return new SignJWT({ ...claims, kind })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttl)
    .sign(secret);
}

async function read(secret: Uint8Array, token: string, kind: Kind, issuer: string, audience: string) {
  const { payload } = await jwtVerify(token, secret, { issuer, audience, algorithms: ["HS256"] });
  if (payload.kind !== kind) throw new Error("tipo de token errado");
  return payload;
}

/** Valida o token de acesso do /mcp. */
export async function verifyAccessToken(token: string, secret: Uint8Array, origin: string): Promise<boolean> {
  try {
    const payload = await read(secret, token, "access", origin, `${origin}/mcp`);
    return payload.sub === SUBJECT && typeof payload.scope === "string" && payload.scope.split(" ").includes(OAUTH_SCOPE);
  } catch {
    return false;
  }
}

export function mcpChallenge(origin: string, error?: string): string {
  return `Bearer resource_metadata="${origin}${PROTECTED_RESOURCE_PATH}", scope="${OAUTH_SCOPE}"${error ? `, error="${error}"` : ""}`;
}

/** URLs de retorno aceitas: HTTPS, ou http só em localhost (clientes de desktop). */
export function validRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash || u.username || u.password) return false;
    return u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname));
  } catch {
    return false;
  }
}

const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function page(title: string, body: string, status = 200) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.5 Inter,system-ui,sans-serif;background:#f4f5f9;color:#111;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}main{background:#fff;border-radius:14px;padding:28px;max-width:420px;width:100%;box-shadow:0 10px 30px rgba(20,30,60,.12)}h1{font-size:20px;margin:0 0 8px}label{display:grid;gap:6px;margin:18px 0}input{font:inherit;padding:10px 12px;border:1px solid #ccd;border-radius:8px}button{font:inherit;font-weight:600;padding:10px 16px;border:0;border-radius:8px;background:#1631a9;color:#fff;cursor:pointer;width:100%}.muted{color:#667;font-size:14px}.err{color:#b3261e}</style></head><body><main>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'" } });
}

export interface OAuthDeps {
  secret: Uint8Array;
  password: string;
  /** Origem pública (https://…), usada como emissor; padrão: a origem do pedido. */
  origin?: string;
}

export function registerOAuthRoutes(app: Hono, deps: OAuthDeps) {
  const originOf = (url: string) => deps.origin ?? new URL(url).origin;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

  const protectedResource = (c: { req: { url: string } }) => {
    const origin = originOf(c.req.url);
    return json({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: [OAUTH_SCOPE], bearer_methods_supported: ["header"] });
  };
  app.get(PROTECTED_RESOURCE_PATH, protectedResource);
  app.get("/.well-known/oauth-protected-resource", protectedResource);
  const metadata = (c: { req: { url: string } }) => {
    const origin = originOf(c.req.url);
    return json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [OAUTH_SCOPE],
    });
  };
  app.get("/.well-known/oauth-authorization-server", metadata);
  app.get("/.well-known/openid-configuration", metadata);

  app.post("/oauth/register", async (c) => {
    const origin = originOf(c.req.url);
    const body = (await c.req.json().catch(() => null)) as { redirect_uris?: unknown; client_name?: unknown } | null;
    const uris = Array.isArray(body?.redirect_uris) ? body!.redirect_uris.filter((u): u is string => typeof u === "string") : [];
    if (!uris.length || uris.length > 5 || !uris.every((u) => u.length <= 500 && validRedirect(u))) return oauthError("invalid_redirect_uri", "Informe de 1 a 5 URLs de retorno HTTPS.");
    const name = typeof body?.client_name === "string" ? body.client_name.slice(0, 80) : "Cliente MCP";
    const clientId = await sign(deps.secret, "client", { r: uris, n: name }, 10 * 365 * 86_400, origin, `${origin}/oauth`);
    return json({ client_id: clientId, client_name: name, redirect_uris: uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: OAUTH_SCOPE }, 201);
  });

  const client = async (origin: string, clientId: string) => {
    const p = await read(deps.secret, clientId, "client", origin, `${origin}/oauth`);
    return { uris: (p.r as string[]) ?? [], name: String(p.n ?? "Cliente MCP") };
  };

  const authorizeParams = (q: (k: string) => string | undefined) => ({
    clientId: q("client_id") ?? "", redirectUri: q("redirect_uri") ?? "", state: q("state") ?? "",
    challenge: q("code_challenge") ?? "", method: q("code_challenge_method") ?? "", responseType: q("response_type") ?? "",
  });

  const form = (p: ReturnType<typeof authorizeParams>, name: string, error?: string) => page("Conectar ao Garimpo", `
    <h1>Conectar ao Garimpo</h1>
    <p><b>${esc(name)}</b> quer consultar a sua base do Garimpo (canais, vídeos, pastas, nichos e moldes). Ele também pode salvar canais em pastas e favoritar, mas nunca apaga nada.</p>
    <form method="post" action="/oauth/authorize">
      ${Object.entries({ client_id: p.clientId, redirect_uri: p.redirectUri, state: p.state, code_challenge: p.challenge, code_challenge_method: p.method, response_type: p.responseType })
        .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}
      <label>Senha do painel<input type="password" name="password" autocomplete="current-password" required autofocus></label>
      ${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
      <button type="submit">Permitir acesso</button>
    </form>
    <p class="muted">Você será levado de volta para ${esc(new URL(p.redirectUri).host)}.</p>`, error ? 401 : 200);

  const check = async (origin: string, p: ReturnType<typeof authorizeParams>) => {
    if (p.responseType !== "code") throw new Error("response_type precisa ser code.");
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(p.challenge) || p.method !== "S256") throw new Error("PKCE S256 é obrigatório.");
    const cl = await client(origin, p.clientId).catch(() => { throw new Error("Cliente desconhecido."); });
    if (!cl.uris.includes(p.redirectUri)) throw new Error("URL de retorno não registrada.");
    return cl;
  };

  app.get("/oauth/authorize", async (c) => {
    const origin = originOf(c.req.url);
    const p = authorizeParams((k) => c.req.query(k));
    try {
      const cl = await check(origin, p);
      return form(p, cl.name);
    } catch (error) {
      return page("Pedido inválido", `<h1>Pedido de conexão inválido</h1><p class="err">${esc((error as Error).message)}</p>`, 400);
    }
  });

  app.post("/oauth/authorize", async (c) => {
    const origin = originOf(c.req.url);
    const body = await c.req.parseBody();
    const get = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : undefined);
    const p = authorizeParams(get);
    let cl;
    try {
      cl = await check(origin, p);
    } catch (error) {
      return page("Pedido inválido", `<h1>Pedido de conexão inválido</h1><p class="err">${esc((error as Error).message)}</p>`, 400);
    }
    if (!sameText(get("password") ?? "", deps.password)) return form(p, cl.name, "Senha incorreta.");
    const code = await sign(deps.secret, "code", { c: p.clientId.slice(-43), r: p.redirectUri, pk: p.challenge }, CODE_TTL, origin, `${origin}/oauth`);
    const back = new URL(p.redirectUri);
    back.searchParams.set("code", code);
    if (p.state) back.searchParams.set("state", p.state);
    back.searchParams.set("iss", origin);
    return new Response(null, { status: 302, headers: { location: back.href, "cache-control": "no-store" } });
  });

  app.post("/oauth/token", async (c) => {
    const origin = originOf(c.req.url);
    const ctype = c.req.header("content-type") ?? "";
    const body = ctype.includes("application/json") ? ((await c.req.json().catch(() => ({}))) as Record<string, unknown>) : await c.req.parseBody();
    const get = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
    const issue = async () => ({
      access_token: await sign(deps.secret, "access", { sub: SUBJECT, scope: OAUTH_SCOPE }, ACCESS_TTL, origin, `${origin}/mcp`),
      token_type: "Bearer",
      expires_in: ACCESS_TTL,
      refresh_token: await sign(deps.secret, "refresh", { sub: SUBJECT, scope: OAUTH_SCOPE }, REFRESH_TTL, origin, `${origin}/oauth`),
      scope: OAUTH_SCOPE,
    });
    if (get("grant_type") === "authorization_code") {
      let p;
      try {
        p = await read(deps.secret, get("code"), "code", origin, `${origin}/oauth`);
      } catch {
        return oauthError("invalid_grant", "Código inválido ou vencido.");
      }
      if (p.c !== get("client_id").slice(-43) || p.r !== get("redirect_uri")) return oauthError("invalid_grant", "Cliente ou URL de retorno não conferem.");
      const verifier = get("code_verifier");
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || s256(verifier) !== p.pk) return oauthError("invalid_grant", "PKCE não confere.");
      return json(await issue());
    }
    if (get("grant_type") === "refresh_token") {
      try {
        await read(deps.secret, get("refresh_token"), "refresh", origin, `${origin}/oauth`);
      } catch {
        return oauthError("invalid_grant", "Token de renovação inválido ou vencido.");
      }
      return json(await issue());
    }
    return oauthError("unsupported_grant_type", "Use authorization_code ou refresh_token.");
  });
}

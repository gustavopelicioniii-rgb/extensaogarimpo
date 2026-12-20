import { createHash, randomBytes } from "node:crypto";
import type { Hono } from "hono";
import type { Db } from "../db/client";

const PREFIX = "grmx_";
const TOKEN = /^Bearer (grmx_[\w-]{43})$/;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** O que a extensão pode usar com o código dela. Criar outro código exige a senha do painel. */
export function extensionCanAccess(method: string, path: string): boolean {
  if (path === "/api/ext/token") return false;
  if (/^\/api\/ext\/[\w/-]+$/.test(path)) return true;
  return (method === "POST" && /^\/api\/folders\/\d+\/channels$/.test(path))
    || (method === "DELETE" && /^\/api\/folders\/\d+\/channels\/UC[\w-]{22}$/.test(path));
}

export async function createExtensionToken(db: Db, now: Date): Promise<string> {
  const token = PREFIX + randomBytes(32).toString("base64url");
  await db.query("insert into extension_tokens (token_hash, created_at) values ($1, $2::timestamptz)", [hash(token), now.toISOString()]);
  return token;
}

/** Confere o código no cabeçalho. O último uso é gravado no máximo uma vez por hora. */
export async function extensionAuthorized(db: Db, request: Request, now = new Date()): Promise<boolean> {
  const token = TOKEN.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !extensionCanAccess(request.method, new URL(request.url).pathname)) return false;
  const { rows } = await db.query<{ last_used_at: string | Date | null }>("select last_used_at from extension_tokens where token_hash = $1", [hash(token)]);
  if (!rows[0]) return false;
  const last = rows[0].last_used_at ? new Date(rows[0].last_used_at).getTime() : 0;
  if (now.getTime() - last > 3_600_000) await db.query("update extension_tokens set last_used_at = $2::timestamptz where token_hash = $1", [hash(token), now.toISOString()]);
  return true;
}

export function registerExtensionAccessRoutes(app: Hono, db: Db, clock: () => Date) {
  app.post("/api/ext/token", async (c) => c.json({ token: await createExtensionToken(db, clock()) }));
  app.get("/api/extension-access", async (c) => {
    const { rows } = await db.query<{ n: number; last: string | Date | null }>("select count(*)::int as n, max(last_used_at) as last from extension_tokens");
    return c.json({ connected: Number(rows[0]?.n ?? 0), lastUsedAt: rows[0]?.last ? new Date(rows[0].last).toISOString() : null });
  });
  app.delete("/api/extension-access", async (c) => {
    const { rows } = await db.query("delete from extension_tokens returning token_hash");
    return c.json({ revoked: rows.length });
  });
}

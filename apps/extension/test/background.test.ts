import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CLOUD_SERVER } from "../src/shared/settings";
import type { ApiRequest, ApiResult, ConnectResult } from "../src/shared/messages";

const vault = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("../src/shared/vault", () => ({ readToken: async () => vault.token, saveToken: async (t: string) => { vault.token = t; } }));
beforeEach(() => { vault.token = null; });
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

const POPUP = "chrome-extension://garimpo/popup.html";

async function setup(stored: Record<string, unknown> = {}, serverUrl = CLOUD_SERVER) {
  let listener: (req: unknown, sender: unknown, respond: (value: unknown) => void) => unknown = () => false;
  const store: Record<string, unknown> = { serverUrl, serverSelected: true, ...stored };
  const local = {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, store[x]])),
    set: async (v: object) => void Object.assign(store, v),
    remove: async (k: string) => void delete store[k],
  };
  vi.stubGlobal("chrome", { storage: { local }, permissions: { contains: async () => true }, runtime: { getURL: (path: string) => "chrome-extension://garimpo/" + path, onMessage: { addListener: (fn: typeof listener) => { listener = fn; } } } });
  await import("../src/background");
  const send = <T>(msg: unknown, url?: string) => new Promise<T>((resolve) => {
    if (listener(msg, { url }, resolve as (v: unknown) => void) === false) resolve({ ok: false, status: 0, error: "ignored" } as T);
  });
  return { store, call: (req: ApiRequest) => send<ApiResult<unknown>>(req), connect: (cloudPassword: string, url = POPUP) => send<ConnectResult>({ cloudPassword }, url) };
}
const fetchMock = (reply: (url: string) => Response) => {
  const fetcher = vi.fn<typeof fetch>(async (url) => reply(String(url)));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
const auth = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get("authorization");
const PING: ApiRequest = { type: "grm-api", method: "GET", path: "/api/ext/ping" };

it("troca a senha pelo código da extensão e não guarda a senha", async () => {
  const fetcher = fetchMock((url) => Response.json(url.endsWith("/token") ? { token: "grmx_codigo" } : { ok: true }));
  const { connect, call, store } = await setup();
  expect(await connect("private-panel-password")).toEqual({ ok: true });
  expect(fetcher.mock.calls[0]![0]).toBe(`${CLOUD_SERVER}/api/ext/token`);
  expect(auth(fetcher.mock.calls[0]!)).toContain("Basic ");
  await call(PING);
  expect(auth(fetcher.mock.calls[1]!)).toBe("Bearer grmx_codigo");
  expect(JSON.stringify(store)).not.toMatch(/private-panel-password|grmx_/);
  expect(store.connectedAt).toBeTypeOf("number");
});

it("só o menu da extensão pode enviar a senha, e a página não pode pedir outro código", async () => {
  const fetcher = fetchMock(() => Response.json({ token: "grmx_x" }));
  const { connect, call } = await setup();
  expect((await connect("x", "https://www.youtube.com/")).ok).toBe(false);
  expect((await call({ type: "grm-api", method: "POST", path: "/api/ext/token" })).ok).toBe(false);
  expect((await call({ type: "grm-api", method: "POST", path: "/api/ai/test" })).ok).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it("senha guardada por versões antigas vira código uma vez só e é apagada", async () => {
  const fetcher = fetchMock((url) => Response.json(url.endsWith("/token") ? { token: "grmx_novo" } : { ok: true }));
  const { call, store } = await setup({ cloudPassword: "private-panel-password" });
  expect((await Promise.all([call(PING), call(PING), call(PING)])).every((r) => r.ok)).toBe(true);
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/token"))).toHaveLength(1);
  expect(store).not.toHaveProperty("cloudPassword");
});

it("senha errada explica o erro e mantém o acesso anterior", async () => {
  vault.token = "grmx_antigo";
  fetchMock(() => Response.json({}, { status: 401 }));
  const { connect } = await setup();
  expect((await connect("errada")).error).toContain("Senha do painel inválida");
  expect(vault.token).toBe("grmx_antigo");
});

it("servidor local não recebe credencial e falha de rede orienta a conexão", async () => {
  vault.token = "grmx_codigo";
  const fetcher = vi.fn<typeof fetch>(async () => { throw new TypeError("offline"); });
  vi.stubGlobal("fetch", fetcher);
  const { call } = await setup({}, "http://127.0.0.1:5194");
  const result = await call(PING);
  expect(result).toMatchObject({ ok: false, status: 0 });
  expect(!result.ok && result.error).toContain("Servidor local");
  expect(auth(fetcher.mock.calls[0]!)).toBeNull();
  expect(fetcher.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
});

it.each([[401, "cancelado"], [429, "Limite"], [503, "indisponível"]])("explica erro HTTP %s sem devolver credenciais", async (code, text) => {
  vault.token = "grmx_codigo";
  fetchMock(() => Response.json({}, { status: code }));
  const { call } = await setup();
  const result = await call(PING);
  expect(result).toMatchObject({ ok: false, status: code });
  expect(!result.ok && result.error).toContain(text);
  expect(JSON.stringify(result)).not.toContain("grmx_");
});

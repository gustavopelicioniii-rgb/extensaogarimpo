import { ALLOWED_API, type ApiRequest, type ApiResult, type ConnectResult } from "./shared/messages";
import { CLOUD_SERVER, loadSettings } from "./shared/settings";
import { readToken, saveToken } from "./shared/vault";

/*
 * A senha do painel só sai daqui uma vez, para o domínio oficial, e é trocada por um código que vale
 * apenas para as rotas da extensão e pode ser cancelado no painel. A senha não fica guardada.
 */
const basic = (password: string) => "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode(`garimpo:${password}`)));

async function connect(password: string): Promise<ConnectResult & { status: number }> {
  let res: Response;
  try {
    res = await fetch(`${CLOUD_SERVER}/api/ext/token`, {
      method: "POST",
      headers: { authorization: basic(password) },
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { ok: false, status: 0, error: "Não foi possível acessar o site do Garimpo. Confira a conexão e tente de novo." };
  }
  if (res.status === 401) return { ok: false, status: 401, error: "Senha do painel inválida. Confira e tente de novo." };
  const token = ((await res.json().catch(() => null)) as { token?: unknown } | null)?.token;
  if (!res.ok || typeof token !== "string") return { ok: false, status: res.status, error: res.status === 404 ? "O site do Garimpo ainda não foi atualizado para esta versão da extensão." : "O site do Garimpo não liberou o acesso agora. Tente em instantes." };
  try {
    await saveToken(token);
  } catch {
    return { ok: false, status: 0, error: "Não foi possível guardar o acesso neste navegador." };
  }
  await chrome.storage.local.remove("cloudPassword");
  // Avisa as abas abertas do YouTube que a conexão mudou (sem expor o código).
  await chrome.storage.local.set({ connectedAt: Date.now() });
  return { ok: true, status: 200 };
}

let migrating: Promise<string | null> | null = null;

/** Versões até 0.11 guardavam a senha: troca pelo código na primeira chamada e apaga a senha. */
function migratePassword(): Promise<string | null> {
  migrating ??= (async () => {
    const { cloudPassword } = await chrome.storage.local.get<{ cloudPassword?: string }>("cloudPassword");
    if (!cloudPassword) return null;
    const result = await connect(cloudPassword);
    if (result.ok) return readToken();
    if (result.status === 401) await chrome.storage.local.remove("cloudPassword");
    return null;
  })().finally(() => { migrating = null; });
  return migrating;
}

async function callApi(req: ApiRequest): Promise<ApiResult<unknown>> {
  if (!ALLOWED_API.test(req.path)) return { ok: false, status: 0, error: `Rota não permitida: ${req.path}` };
  const settings = await loadSettings();
  const base = settings.serverUrl;
  const headers = new Headers();
  if (req.body !== undefined) headers.set("content-type", "application/json");
  if (base === CLOUD_SERVER) {
    const allowed = await chrome.permissions.contains({ origins: [`${CLOUD_SERVER}/*`] });
    if (!allowed) return { ok: false, status: 0, error: "Clique em Salvar e conectar e permita o acesso ao domínio do Garimpo." };
    const token = (await readToken().catch(() => null)) ?? (await migratePassword());
    if (!token) return { ok: false, status: 401, error: "Informe a senha do painel no menu da extensão para conectar." };
    headers.set("authorization", `Bearer ${token}`);
  }
  try {
    const res = await fetch(base + req.path, {
      method: req.method,
      headers,
      redirect: "error",
      credentials: "omit",
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: AbortSignal.timeout(["/api/ext/channel/similar", "/api/ext/video/language-search"].includes(req.path) ? 45000 : 20000),
    });
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status === 401 && base === CLOUD_SERVER) return { ok: false, status: 401, error: "O acesso desta extensão foi cancelado. Informe a senha do painel no menu da extensão para conectar de novo." };
    if (res.status === 429) return {ok:false,status:429,error:data?.error??"Limite temporário ou cota atingida. Os dados já salvos continuam no painel."};
    if (res.status >= 500) return {ok:false,status:res.status,error:data?.error??"O servidor do Garimpo está indisponível. Tente reconectar em instantes."};
    if (!res.ok) return { ok: false, status: res.status, error: data?.error ?? `HTTP ${res.status}` };
    return { ok: true, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error&&["TimeoutError","AbortError"].includes(error.name)?"O servidor demorou para responder. Tente reconectar.":base===CLOUD_SERVER?"Não foi possível acessar o site do Garimpo. Confira a conexão e tente reconectar.":"Servidor local desconectado. Inicie o Garimpo ou selecione Site oficial no menu da extensão." };
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  // A senha só é aceita do menu da própria extensão, nunca de uma página.
  if (sender.url === chrome.runtime.getURL("popup.html") && typeof (msg as { cloudPassword?: unknown } | null)?.cloudPassword === "string") {
    void connect((msg as { cloudPassword: string }).cloudPassword).then(({ ok, error }) => sendResponse({ ok, error } satisfies ConnectResult));
    return true;
  }
  const req = msg as Partial<ApiRequest> | null;
  if (req?.type !== "grm-api" || typeof req.path !== "string" || !req.method || !["GET","POST","PUT","DELETE"].includes(req.method)) return false;
  void callApi(req as ApiRequest).then(sendResponse);
  return true; // resposta assíncrona
});

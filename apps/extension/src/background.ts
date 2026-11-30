import { ALLOWED_API, type ApiRequest, type ApiResult } from "./shared/messages";
import { CLOUD_SERVER, loadSettings } from "./shared/settings";

/**
 * O service worker envia a senha somente ao domínio oficial do Garimpo.
 */
async function callApi(req: ApiRequest): Promise<ApiResult<unknown>> {
  if (!ALLOWED_API.test(req.path)) return { ok: false, status: 0, error: `Rota não permitida: ${req.path}` };
  const settings = await loadSettings();
  const base = settings.serverUrl;
  const headers = new Headers();
  if (req.body !== undefined) headers.set("content-type", "application/json");
  if (base === CLOUD_SERVER) {
    const allowed = await chrome.permissions.contains({ origins: [`${CLOUD_SERVER}/*`] });
    if (!allowed) return { ok: false, status: 0, error: "Clique em Salvar e conectar e permita o acesso ao domínio do Garimpo." };
    const { cloudPassword } = await chrome.storage.local.get("cloudPassword");
    if (!cloudPassword) return { ok: false, status: 401, error: "Informe a senha do painel no menu da extensão." };
    const bytes = new TextEncoder().encode(`garimpo:${cloudPassword}`);
    headers.set("authorization", "Basic " + btoa(String.fromCharCode(...bytes)));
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
    if (res.status === 401 && base === CLOUD_SERVER) return { ok: false, status: 401, error: "Senha do painel inválida. Atualize no menu da extensão." };
    if (res.status === 429) return {ok:false,status:429,error:data?.error??"Limite temporário ou cota atingida. Os dados já salvos continuam no painel."};
    if (res.status >= 500) return {ok:false,status:res.status,error:data?.error??"O servidor do Garimpo está indisponível. Tente reconectar em instantes."};
    if (!res.ok) return { ok: false, status: res.status, error: data?.error ?? `HTTP ${res.status}` };
    return { ok: true, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error&&["TimeoutError","AbortError"].includes(error.name)?"O servidor demorou para responder. Tente reconectar.":base===CLOUD_SERVER?"Não foi possível acessar o site do Garimpo. Confira a conexão e tente reconectar.":"Servidor local desconectado. Inicie o Garimpo ou selecione Site oficial no menu da extensão." };
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  if (sender.url === chrome.runtime.getURL("popup.html") && typeof (msg as { cloudPassword?: unknown } | null)?.cloudPassword === "string") {
    const { cloudPassword } = msg as { cloudPassword: string };
    void chrome.storage.local.set({ cloudPassword }).then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  const req = msg as Partial<ApiRequest> | null;
  if (req?.type !== "grm-api" || typeof req.path !== "string" || !req.method || !["GET","POST","PUT","DELETE"].includes(req.method)) return false;
  void callApi(req as ApiRequest).then(sendResponse);
  return true; // resposta assíncrona
});

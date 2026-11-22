/**
 * Proteção do servidor local contra outros sites abertos no mesmo navegador.
 *
 * - Host fora de loopback é recusado: bloqueia DNS rebinding (um site que aponta o próprio
 *   domínio para 127.0.0.1 para conseguir LER a API).
 * - Escrita (POST/PUT/PATCH/DELETE) só de origem loopback (o painel, o Vite em dev) ou de
 *   extensão. Um POST "simples" vindo de outro site não precisa de preflight, então sem esta
 *   checagem qualquer página poderia disparar tarefas e gastar sua cota.
 * - Sem cabeçalho Origin (CLI, curl, testes) a escrita é aceita: não vem de um navegador.
 */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function hostnameOf(hostHeader: string): string {
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0] ?? "";
}

export function requestGuard(
  method: string,
  host: string | undefined,
  origin: string | undefined,
  allowAnyHost = false,
): string | null {
  if (!allowAnyHost && (!host || !LOOPBACK.has(hostnameOf(host)))) {
    return "Host não permitido: o painel só atende em 127.0.0.1/localhost.";
  }
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return null;
  if (!origin) return null;
  if (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://")) return null;
  try {
    const u = new URL(origin);
    if (LOOPBACK.has(u.hostname)) return null;
    if (allowAnyHost && host && u.host === host.toLowerCase()) return null;
  } catch {
    // Origin malformado (ou "null"): recusa.
  }
  return "Origem não permitida: só o painel e a extensão podem alterar dados.";
}

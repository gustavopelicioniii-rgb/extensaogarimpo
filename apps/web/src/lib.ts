import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { readPreferences } from "./preferences";

/* ------------------------------------------------------------ API */

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown; cache?: RequestCache }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    cache: init?.cache,
    headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Erro ${res.status}`, res.status);
  return data as T;
}

/** Busca dados quando o caminho muda. A recuperação opcional repete leituras que falharam. */
export function useApi<T>(path: string | null, { recoverOnReturn = false } = {}) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api<T>(path, recoverOnReturn ? { cache: "no-store" } : undefined)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e: unknown) => alive && setState({ data: null, error: (e as Error).message, loading: false }));
    return () => {
      alive = false;
    };
  }, [path, tick, recoverOnReturn]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!recoverOnReturn || !path || !state.error) return;
    function retry() {
      if (document.visibilityState !== "visible") return;
      // O Chrome pode disparar visibilitychange e focus ao voltar para a mesma aba.
      unsubscribe();
      reload();
    }
    function unsubscribe() {
      document.removeEventListener("visibilitychange", retry);
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    }
    document.addEventListener("visibilitychange", retry);
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return unsubscribe;
  }, [path, recoverOnReturn, state.error, reload]);

  return { ...state, reload };
}

/* ------------------------------------------------------------ rotas (hash) */

export interface Route {
  path: string;
  params: URLSearchParams;
}

function readRoute(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [path, query = ""] = raw.split("?");
  if (path === "/estudio" || path?.startsWith("/estudio/")) {
    window.history.replaceState(window.history.state, "", href("/biblioteca"));
    return { path: "/biblioteca", params: new URLSearchParams() };
  }
  return { path: path || "/", params: new URLSearchParams(query) };
}

let current = readRoute();
const listeners = new Set<() => void>();
window.addEventListener("hashchange", () => {
  current = readRoute();
  listeners.forEach((l) => l());
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export function href(path: string, params?: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== null && v !== undefined && v !== "" && v !== false) q.set(k, String(v));
  const qs = q.toString();
  return `#${path}${qs ? `?${qs}` : ""}`;
}

/** Filtros guardados na URL: voltar/avançar e links funcionam. */
export function useQueryState(route: Route, defaults: Record<string, string>) {
  const get = (k: string) => route.params.get(k) ?? defaults[k] ?? "";
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(route.params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "" || v === defaults[k]) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    window.location.hash = `${route.path}${qs ? `?${qs}` : ""}`;
  };
  return { get, set };
}

/** Querystring da API a partir dos filtros da tela (omite vazios). */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "" && v !== false) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/* ------------------------------------------------------------ formatação */

const numberFormats = {
  "pt-BR": [new Intl.NumberFormat("pt-BR"), new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 })],
  "en-US": [new Intl.NumberFormat("en-US"), new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })],
};
const numberFormat = (compact = false) => (numberFormats[readPreferences().numberLocale] ?? numberFormats["pt-BR"])[compact ? 1 : 0]!;

export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : numberFormat().format(Math.round(n)));
export const fmtC = (n: number | null | undefined) => (n === null || n === undefined ? "—" : numberFormat(true).format(n));
export const fmtX = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toFixed(n >= 100 ? 0 : 1).replace(".", ",")}`);
export const fmtUsd = (n: number) => `US$ ${n.toFixed(n < 1 ? 3 : 2).replace(".", ",")}`;
export const fmtSigned = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n >= 0 ? "+" : "−"}${numberFormat(true).format(Math.abs(n))}`);
export const fmtDur = (s: number | null) => {
  if (s === null) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: readPreferences().timeZone || undefined }) : "—");
export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: readPreferences().timeZone || undefined }) : "—");

/** Outlier como o YouTube escreve números: "7,7", "10", "2.107,9". */
export const fmtOutlier = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** "há 6 dias", "há 2 meses", "há 3 h". */
export function fmtAgo(iso: string | null): string {
  if (!iso) return "";
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return "agora";
  if (h < 24) return `há ${Math.round(h)} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `há ${d} ${d === 1 ? "dia" : "dias"}`;
  const m = Math.round(d / 30);
  if (m < 12) return `há ${m} ${m === 1 ? "mês" : "meses"}`;
  const y = Math.round(d / 365);
  return `há ${y} ${y === 1 ? "ano" : "anos"}`;
}

export function ago(iso: string | null): string {
  if (!iso) return "—";
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return "agora";
  if (h < 24) return `há ${Math.round(h)} h`;
  const d = h / 24;
  if (d < 60) return `há ${Math.round(d)} d`;
  return `há ${Math.round(d / 30)} meses`;
}

export const ytVideo = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const ytChannel = (id: string) => `https://www.youtube.com/channel/${id}`;

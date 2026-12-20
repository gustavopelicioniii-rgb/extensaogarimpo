/** Funções puras da extensão (sem DOM, sem chrome.*): testadas em apps/extension/test. */
export const clipText=(text:string,max:number)=>text.slice(0,max).replace(/[\uD800-\uDBFF]$/,"");

/* ------------------------------------------------------------ páginas e IDs */

export type PageKind = "watch" | "channel" | "search" | "home" | "shorts" | "other";

const CHANNEL_PATH = /^\/(@[^/]+|channel\/UC[\w-]{22}|c\/[^/]+|user\/[^/]+)(\/|$)/;

export function pageKind(href: string): PageKind {
  const u = new URL(href);
  if (u.pathname === "/watch") return "watch";
  if (u.pathname.startsWith("/shorts/")) return "shorts";
  if (u.pathname === "/results") return "search";
  if (u.pathname === "/" || u.pathname === "/feed/subscriptions") return "home";
  if (CHANNEL_PATH.test(u.pathname)) return "channel";
  return "other";
}

/** Canal da URL da página: ID direto ou @handle (o resto o servidor resolve). */
export function channelRefFromUrl(href: string): { id: string } | { handle: string } | null {
  const u = new URL(href);
  const id = /^\/channel\/(UC[\w-]{22})/.exec(u.pathname);
  if (id) return { id: id[1]! };
  const h = /^\/(@[^/]+)/.exec(u.pathname);
  if (h) return { handle: decodeURIComponent(h[1]!) };
  return null;
}

const ID = /^[\w-]{11}$/;

/** ID do vídeo de um link do YouTube (watch, shorts, youtu.be); null se não for vídeo. */
export function videoIdFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  let u: URL;
  try {
    u = new URL(href, "https://www.youtube.com");
  } catch {
    return null;
  }
  if (u.hostname === "youtu.be") {
    const id = u.pathname.slice(1, 12);
    return ID.test(id) ? id : null;
  }
  if (!/(^|\.)youtube\.com$/.test(u.hostname)) return null;
  if (u.pathname === "/watch") {
    const v = u.searchParams.get("v");
    return v && ID.test(v) ? v : null;
  }
  const s = /^\/shorts\/([\w-]{11})/.exec(u.pathname);
  return s ? s[1]! : null;
}

/* ------------------------------------------------------------ números escritos */

/** Multiplicadores por sufixo, em pt/en/es (minúsculo, sem ponto). */
const SUFFIX: Record<string, number> = {
  "mil millones": 1e9,
  mil: 1e3,
  k: 1e3,
  mi: 1e6,
  mio: 1e6,
  m: 1e6,
  mm: 1e6,
  mln: 1e6,
  millones: 1e6,
  millón: 1e6,
  milhões: 1e6,
  milhão: 1e6,
  bi: 1e9,
  b: 1e9,
  bilhões: 1e9,
  bilhão: 1e9,
};

/**
 * Lê contagens como o YouTube escreve: "1,2 mi", "1.234.567", "12 mil", "1.2M", "345K",
 * "3,4 mil visualizações", "1 234 567". Devolve null se não achar número.
 */
export function parseCount(text: string): number | null {
  const t = text.replace(/\u00a0|\u202f/g, " ").toLowerCase();
  if (/\b(nenhuma|no views|sin vistas|sem visualiza)/.test(t)) return 0;
  const m = /(\d[\d.,\s]*\d|\d)\s*(mil millones|mil|millones|millón|milhões|milhão|bilhões|bilhão|mln|mio|mm|mi|bi|k|m|b)?(?![\p{L}])/u.exec(t);
  if (!m) return null;
  let digits = m[1]!.replace(/\s/g, "");
  const suffix = m[2];
  if (suffix) {
    // Com sufixo, vírgula ou ponto é separador decimal ("1,2 mi", "1.2M").
    digits = digits.replace(",", ".");
    const n = Number(digits);
    return Number.isFinite(n) ? Math.round(n * (SUFFIX[suffix] ?? 1)) : null;
  }
  // Sem sufixo: pontos/vírgulas são separadores de milhar ("1.234.567", "1,234,567").
  const n = Number(digits.replace(/[.,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

const VIEWS_WORD = /visualiza|views?\b|vistas|reproducciones|exibi/i;

/** Views a partir do texto de metadados de um cartão ("1,2 mi de visualizações · há 3 dias"). */
export function parseViewsText(text: string): number | null {
  for (const part of text.split(/[•·\n]/)) {
    if (VIEWS_WORD.test(part)) return parseCount(part);
  }
  return null;
}

/** "12:34" / "1:02:03" → segundos. */
export function parseClock(text: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/* ------------------------------------------------------------ formatação (pt-BR) */

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("pt-BR");

export const fmtC = (n: number | null | undefined) => (n === null || n === undefined ? "—" : compact.format(n));
export const fmtN = (n: number | null | undefined) => (n === null || n === undefined ? "—" : full.format(Math.round(n)));
export const fmtX = (n: number) => (n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(".", ","));

/* ------------------------------------------------------------ resumo da busca */

export interface SummaryItem {
  views: number | null;
  publishedAt: string | null;
  subs: number | null;
  outlier: number | null;
  viewsPerSub: number | null;
}

export interface SearchSummary {
  count: number;
  mean: number | null;
  median: number | null;
  last30d: number;
  smallHits: number;
  maxOutlier: number | null;
  maxViewsPerSub: number | null;
}

/** Números da busca: média e mediana de views, recentes, "canal pequeno com 100 mil+". */
export function summarize(items: SummaryItem[], now: Date): SearchSummary {
  const views = items.map((i) => i.views).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const mid = Math.floor(views.length / 2);
  const median = views.length === 0 ? null : views.length % 2 ? views[mid]! : (views[mid - 1]! + views[mid]!) / 2;
  const cutoff = now.getTime() - 30 * 86_400_000;
  const outliers = items.map((i) => i.outlier).filter((v): v is number => v !== null);
  const vps = items.map((i) => i.viewsPerSub).filter((v): v is number => v !== null);
  return {
    count: items.length,
    mean: views.length ? views.reduce((a, b) => a + b, 0) / views.length : null,
    median,
    last30d: items.filter((i) => i.publishedAt && new Date(i.publishedAt).getTime() >= cutoff).length,
    smallHits: items.filter((i) => (i.views ?? 0) >= 100_000 && i.subs !== null && i.subs <= 50_000).length,
    maxOutlier: outliers.length ? Math.max(...outliers) : null,
    maxViewsPerSub: vps.length ? Math.max(...vps) : null,
  };
}

/** Atalho "canal pequeno que estourou". */
export function isSmallHit(i: SummaryItem): boolean {
  return i.subs !== null && i.subs <= 50_000 && ((i.outlier ?? 0) >= 5 || (i.viewsPerSub ?? 0) >= 3);
}

/* ------------------------------------------------------------ transcrição */

export interface Cue {
  start: number;
  text: string;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Legenda do YouTube em json3, srv3 (`<p t= d=>`) ou XML clássico (`<text start= dur=>`). */
export function parseTranscript(raw: string): Cue[] {
  const text = raw.trim();
  if (!text) return [];
  const cues: Cue[] = [];
  if (text.startsWith("{")) {
    const data = JSON.parse(text) as { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
    for (const ev of data.events ?? []) {
      const line = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
      if (line) cues.push({ start: (ev.tStartMs ?? 0) / 1000, text: line });
    }
    return cues;
  }
  const re = /<(text|p)\b([^>]*)>([\s\S]*?)<\/\1>/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const attrs = m[2]!;
    const start = /\bstart="([\d.]+)"/.exec(attrs)?.[1];
    const t = /\bt="(\d+)"/.exec(attrs)?.[1];
    const line = decodeEntities(m[3]!.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (line) cues.push({ start: start !== undefined ? Number(start) : Number(t ?? 0) / 1000, text: line });
  }
  return cues;
}

export function formatCues(cues: Cue[], withTime: boolean): string {
  const clock = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(Math.floor(s % 60)).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  return cues.map((c) => (withTime ? `[${clock(c.start)}] ${c.text}` : c.text)).join(withTime ? "\n" : " ");
}

/* ------------------------------------------------------------ "há 3 dias" */

const AGO_UNITS: [RegExp, number][] = [
  [/^(segundos?|seconds?)$/, 1],
  [/^(minutos?|minutes?)$/, 60],
  [/^(horas?|hours?)$/, 3600],
  [/^(dias?|días?|days?)$/, 86_400],
  [/^(semanas?|weeks?)$/, 7 * 86_400],
  [/^(mês|mes|meses|months?)$/, 30 * 86_400],
  [/^(anos?|años?|years?)$/, 365 * 86_400],
];

/** Data aproximada a partir de "há 3 dias", "2 weeks ago", "hace 1 mes", "Transmitido há 5 horas". */
export function parseAgo(text: string, now: Date): Date | null {
  const t = text.toLowerCase();
  // \b do JavaScript não trata "á" como letra: separa por espaço/início/fim.
  if (!/(^|\s)(há|hace)\s|\sago($|[\s.,])/.test(t)) return null;
  const m = /(\d+)\s+([\p{L}]+)/u.exec(t);
  if (!m) return null;
  const unit = AGO_UNITS.find(([re]) => re.test(m[2]!));
  if (!unit) return null;
  return new Date(now.getTime() - Number(m[1]) * unit[1] * 1000);
}

/** Faixas do selo de outlier, iguais às do painel. */
export function outlierTier(value: number): string {
  return value >= 1000 ? "ox5" : value >= 100 ? "ox4" : value >= 20 ? "ox3" : value >= 5 ? "ox2" : value >= 2 ? "ox1" : "ox0";
}

/** Planilha CSV para o Excel em português (";", vírgula decimal, BOM). */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v).replace(".", ",");
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return String.fromCharCode(0xfeff) + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

/** Faixa em dólar curta o bastante para caber num cartão: "US$ 52–129 mil". As duas pontas usam a mesma unidade. */
export function usdRange(min: number, max: number): string {
  const [scale, unit] = max >= 999_500 ? [1e6, " mi"] : max >= 999.5 ? [1e3, " mil"] : [1, ""];
  const text = (n: number) => {
    const v = n / scale;
    return v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 10 ? 0 : unit && v >= 0.1 ? 1 : 2 });
  };
  const [a, b] = [text(min), text(max)];
  return `US$ ${a === b ? a : `${a}–${b}`}${unit}`;
}

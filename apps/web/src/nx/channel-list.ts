import type { ChannelRowApi } from "@minerador/core";

/**
 * Regras das listas de canais em cartão (Salvos, Novos na base, Parecidos): selo de status,
 * tempo postando, filtros rápidos com contagem, ordenação e "Criado há". Tudo calculado no
 * navegador a partir do que a API já entrega; sem chamadas novas.
 */

type Row = Pick<
  ChannelRowApi,
  "status" | "fresh" | "addedAt" | "hot" | "viewsGrowth7d" | "viewsGrowth30d" | "avgViews" | "subs" | "subsHidden" | "ageDays" | "isFaceless" | "title" | "nicheName" | "subniche" | "language"
>;

export type MoodTone = "new" | "hot" | "up" | "down" | "off";
export interface Mood {
  label: string;
  tone: MoodTone;
  title: string;
}

const DAY = 86_400_000;

/**
 * Selo do canal, do mais forte para o mais fraco: encerrado, entrou agora (últimas 24 h),
 * em alta (vídeo 5×+ e postando), crescendo ou em queda (views da última semana contra a
 * média semanal do mês).
 */
export function channelMood(row: Row, now = Date.now()): Mood | null {
  if (row.status === "gone") return { label: "Encerrado", tone: "off", title: "O canal saiu do YouTube" };
  const added = Date.parse(row.addedAt);
  if (row.fresh || (Number.isFinite(added) && now - added >= 0 && now - added < DAY))
    return { label: "Entrou agora", tone: "new", title: "Entrou na base nas últimas 24 horas" };
  if (row.hot) return { label: "Em alta", tone: "hot", title: "Vídeo 5× acima do normal nos últimos 30 dias e postando" };
  const ratio = weekRatio(row);
  if (ratio !== null && ratio >= 1.3) return { label: "Crescendo", tone: "up", title: "Views da última semana acima da média semanal do mês" };
  if (ratio !== null && ratio <= 0.6) return { label: "Em queda", tone: "down", title: "Views da última semana abaixo da média semanal do mês" };
  return null;
}

/** Views da última semana ÷ média semanal dos últimos 30 dias (null sem dado suficiente). */
export function weekRatio(row: Pick<Row, "viewsGrowth7d" | "viewsGrowth30d">): number | null {
  const week = row.viewsGrowth7d;
  const month = row.viewsGrowth30d;
  if (week === null || month === null || month <= 0 || week < 0) return null;
  return week / ((month * 7) / 30);
}

/** 12 → "12 dias"; 75 → "2 meses"; 400 → "1 ano"; 1900 → "5 anos". */
export function ageLabel(days: number | null): string {
  if (days === null || !Number.isFinite(days) || days < 0) return "—";
  if (days < 60) return `${Math.max(0, Math.round(days))} ${Math.round(days) === 1 ? "dia" : "dias"}`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `${months} ${months === 1 ? "mês" : "meses"}`;
  }
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "ano" : "anos"}`;
}

/* ------------------------------------------------------------ filtros rápidos */

export const QUICK_FILTERS = [
  { id: "todos", label: "Todos", test: () => true },
  { id: "em-alta", label: "Em alta", test: (r: Row) => r.hot },
  { id: "crescendo", label: "Crescendo agora", test: (r: Row) => channelMood(r)?.tone === "up" },
  { id: "pequeno", label: "Canal pequeno, muita view", test: (r: Row) => !r.subsHidden && r.subs !== null && r.avgViews !== null && r.avgViews > r.subs },
  { id: "50-mil", label: "Mais de 50 mil views por vídeo", test: (r: Row) => (r.avgViews ?? 0) >= 50_000 },
  { id: "sem-rosto", label: "Sem rosto", test: (r: Row) => r.isFaceless === true },
] as const;
export type QuickFilter = (typeof QUICK_FILTERS)[number]["id"];

/* ------------------------------------------------------------ ordenação */

export const SORTS = [
  { id: "media", label: "Média por vídeo" },
  { id: "novos", label: "Mais novos primeiro" },
  { id: "views", label: "Views em 7 dias" },
  { id: "inscritos", label: "Inscritos" },
  { id: "entrou", label: "Entrou por último" },
] as const;
export type ChannelSort = (typeof SORTS)[number]["id"];

const desc = (a: number | null | undefined, b: number | null | undefined) => (b ?? -Infinity) - (a ?? -Infinity);

export function sortRows<T extends Row>(rows: T[], sort: string): T[] {
  const out = [...rows];
  if (sort === "media") out.sort((a, b) => desc(a.avgViews, b.avgViews));
  else if (sort === "novos") out.sort((a, b) => (a.ageDays ?? Infinity) - (b.ageDays ?? Infinity));
  else if (sort === "views") out.sort((a, b) => desc(a.viewsGrowth7d, b.viewsGrowth7d));
  else if (sort === "inscritos") out.sort((a, b) => desc(a.subsHidden ? null : a.subs, b.subsHidden ? null : b.subs));
  else if (sort === "entrou") out.sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
  return out;
}

/* ------------------------------------------------------------ criado há */

export const AGES = [
  { id: "7", label: "7 Dias", max: 7 },
  { id: "30", label: "1 Mês", max: 30 },
  { id: "90", label: "3 Meses", max: 90 },
  { id: "365", label: "1 Ano", max: 365 },
  { id: "", label: "Qualquer", max: Infinity },
] as const;

export function withinAge(row: Pick<Row, "ageDays">, age: string): boolean {
  const bucket = AGES.find((a) => a.id === age);
  if (!bucket || bucket.max === Infinity) return true;
  return row.ageDays !== null && row.ageDays <= bucket.max;
}

/** Idioma: "" (qualquer), "nao-pt" (tudo menos português, inclusive desconhecido) ou um código (en, es…). */
export function matchesLanguage(row: Pick<Row, "language">, lang: string): boolean {
  if (!lang) return true;
  if (lang === "nao-pt") return row.language !== "pt";
  return row.language === lang;
}

/** Busca por nome, nicho ou subnicho, sem diferenciar acento nem maiúscula. */
export function matchesText(row: Pick<Row, "title" | "nicheName" | "subniche">, text: string): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const q = norm(text.trim());
  if (!q) return true;
  return [row.title, row.nicheName, row.subniche].some((v) => v && norm(v).includes(q));
}

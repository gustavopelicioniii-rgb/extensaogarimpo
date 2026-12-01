import type { ChannelView, VideoView } from "../db/repo";

export interface Args {
  positional: string[];
  flags: Map<string, string | true>;
}

/** Flags que recebem valor (`--limit 10`); as demais são booleanas (`--all`). */
/** Flags que recebem valor (`--x 10`). As demais são liga/desliga. */
export const VALUE_FLAGS = new Set([
  "limit",
  "min-age",
  "min-subs",
  "min-views",
  "min-videos",
  "min-seen",
  "rounds",
  "seeds",
  "seed",
  "searches",
  "max-searches",
  "days",
  "min",
  "max-subs",
  "max-age",
  "max-new",
  "min-count",
  "port",
  "host",
  "model",
  "year",
  "style",
  "niche",
  "region",
  "lang",
  "duration",
  "top",
  "via",
  "sort",
  "folder",
  "run",
]);

export function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 2) {
      flags.set(a.slice(2, eq), a.slice(eq + 1));
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (VALUE_FLAGS.has(key)) {
      if (next === undefined || next.startsWith("--")) throw new Error(`--${key} precisa de um valor.`);
      flags.set(key, next);
      i++;
    } else flags.set(key, true);
  }
  return { positional, flags };
}

export function numFlag(args: Args, key: string, fallback: number): number {
  const v = args.flags.get(key);
  if (v === undefined || v === true) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${key} precisa ser um número: ${v}`);
  return n;
}

export function optNumFlag(args: Args, key: string): number | undefined {
  return args.flags.has(key) ? numFlag(args, key, 0) : undefined;
}

export function strFlag(args: Args, key: string): string | undefined {
  const v = args.flags.get(key);
  return typeof v === "string" ? v : undefined;
}

const nf = new Intl.NumberFormat("pt-BR");
export const fmtN = (n: number | null | undefined, suffix = "") =>
  n === null || n === undefined ? "—" : nf.format(Math.round(n)) + suffix;
export const fmtX = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toFixed(1).replace(".", ",")}×`);
export const fmtDate = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("pt-BR") : "—");
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR") : "—");
export const fmtDur = (s: number | null) => (s === null ? "—" : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`);
export const signed = (n: number | null | undefined) => (n === null || n === undefined ? "—" : (n >= 0 ? "+" : "") + nf.format(n));
export const cut = (s: string | null | undefined, n: number) => {
  const t = s ?? "";
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function printVideos(videos: VideoView[], withChannel: boolean) {
  for (const v of videos) {
    const ch = withChannel ? ` · ${cut(v.channel_title, 28)} (${fmtN(v.subs)} insc.)` : "";
    console.log(
      `  ${fmtX(v.outlier).padStart(7)}  ${fmtN(v.views).padStart(11)} views  ${fmtN(v.vph ?? v.vph_lifetime).padStart(7)}/h${v.vph === null ? "*" : " "}` +
        `  ${fmtDate(v.published_at)}  ${fmtDur(v.duration_sec).padStart(6)}  ${v.is_short ? "[S] " : ""}${cut(v.title, 70)}${ch}`,
    );
    console.log(`           https://youtu.be/${v.video_id}`);
  }
}

export function printChannels(channels: ChannelView[]) {
  const face = (c: ChannelView) => (c.is_faceless === null ? "?" : c.is_faceless ? "✔" : "✘");
  console.log(
    `  ${"maior 30d".padStart(9)}  ${"inscritos".padStart(10)}  ${"normal".padStart(8)}  ${"idade".padStart(6)}  s/rosto  ${"nicho".padEnd(16)}  canal`,
  );
  for (const c of channels) {
    console.log(
      `  ${fmtX(c.max_outlier_30d).padStart(9)}  ${(c.subs_hidden ? "ocultos" : fmtN(c.subs)).padStart(10)}  ${fmtN(c.median_views_long).padStart(8)}` +
        `  ${fmtN(c.age_days, "d").padStart(6)}  ${face(c).padStart(7)}  ${cut(c.niche_name ?? "—", 16).padEnd(16)}  ${cut(c.title, 40)} ${c.handle ?? ""}` +
        `${c.discovered_via && c.discovered_via !== "manual" ? `  [${c.discovered_via}]` : ""}`,
    );
  }
}

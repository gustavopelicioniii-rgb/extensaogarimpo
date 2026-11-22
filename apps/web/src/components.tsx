import type { ChannelCard, ChannelSearch, Rarity, TaskApi, TaskKind, VideoCard } from "@minerador/core";
import { SaveButton } from "./Bookmarks";
import { ReferenceProject } from "./ReferenceProject";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, fmt, fmtAgo, fmtC, fmtDur, fmtOutlier, fmtSigned, href, ytVideo } from "./lib";

/* ------------------------------------------------------------ selos */

/** Faixas do selo de outlier: cinza → verde → azul → roxo → laranja → vermelho. */
export function outlierTier(value: number): string {
  return value >= 1000 ? "ox5" : value >= 100 ? "ox4" : value >= 20 ? "ox3" : value >= 5 ? "ox2" : value >= 2 ? "ox1" : "ox0";
}

export function Assay({ value, title }: { value: number | null; title?: string }) {
  if (value === null) return null;
  return (
    <span className={`assay ${outlierTier(value)}`} title={title ?? "Quantas vezes passou do normal do canal"}>
      {fmtOutlier(value)}
      <small>×</small>
    </span>
  );
}

const RARITY_LABEL: Record<NonNullable<Rarity>, [string, string]> = {
  lendario: ["legend", "Lendário"],
  epico: ["epico", "Épico"],
  raro: ["raro", "Raro"],
};

export function Gem({ rarity }: { rarity: Rarity }) {
  if (!rarity) return null;
  const [cls, label] = RARITY_LABEL[rarity];
  return <span className={`gem ${cls}`}>{label}</span>;
}

export function Face({ value, source }: { value: boolean | null; source?: string | null }) {
  if (value === null) return <span className="pill" title="Ainda não classificado">rosto ?</span>;
  const manual = source === "manual" ? " (manual)" : "";
  return value ? <span className="pill ok">sem rosto{manual}</span> : <span className="pill bad">com rosto{manual}</span>;
}

/** Imagem que não carregou (vídeo apagado, avatar trocado) fica invisível em vez de "quebrada". */
export const hideBroken = (e: { currentTarget: HTMLImageElement }) => {
  e.currentTarget.style.visibility = "hidden";
};

export function Avatar({ src, lg }: { src: string | null; lg?: boolean }) {
  return src ? (
    <img className={`avatar${lg ? " lg" : ""}`} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />
  ) : (
    <span className={`avatar${lg ? " lg" : ""}`} />
  );
}

/* ------------------------------------------------------------ vídeos */

export function VideoTile({ v, hideChannel, compact, showPace, pacePerDay, rank, referenceOnly }: { v: VideoCard; referenceOnly?: boolean; hideChannel?: boolean; compact?: boolean; showPace?: boolean; pacePerDay?: boolean; rank?: number }) {
  const vph = v.vph ?? v.vphLifetime;
  return (
    <article className={`vcard${compact ? " compact" : ""}`}>
      <a className="thumb" href={ytVideo(v.videoId)} target="_blank" rel="noreferrer" aria-label={`Assistir: ${v.title}`}>
        <img src={v.thumbUrl ?? ""} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />
        {rank !== undefined && <span className="video-rank" aria-label={`Posição ${rank} no ranking`}>{rank}</span>}
        {v.isShort && <span className="pill gold short">Short</span>}
        <span className="dur">{fmtDur(v.durationSec)}</span>
      </a>
      <a href={ytVideo(v.videoId)} target="_blank" rel="noreferrer">
        <h3 title={v.title}>{v.title}</h3>
      </a>
      <div className="vmeta">
        <span>
          <span className="num">{fmtC(v.views)}</span> views
        </span>
        <span>{fmtAgo(v.publishedAt)}</span>
        {showPace && vph !== null && <span className="video-pace" title={v.vph === null ? "Média desde a publicação" : "Ritmo entre as últimas medições"}>
          <span className="num">{fmtC(vph * (pacePerDay ? 24 : 1))}</span> views/{pacePerDay ? "dia" : "h"}{v.vph === null ? " · média" : ""}
        </span>}
        <Assay
          value={v.outlier}
          title={`Passou ${v.outlier === null ? "" : fmtOutlier(v.outlier)}× do normal do canal · ${fmtC(vph)} views/h${v.vph === null ? " (média desde a publicação)" : ""}`}
        />
      </div>
      {!hideChannel && (
        <a className="chan" href={v.externalChannel ? `https://www.youtube.com/channel/${v.channelId}` : href(`/canal/${v.channelId}`)} target={v.externalChannel ? "_blank" : undefined} rel={v.externalChannel ? "noreferrer" : undefined}>
          <Avatar src={v.channelAvatarUrl} />
          <span>{v.channelTitle}</span>
          <span className="muted num">{fmtC(v.subs)}</span>
        </a>
      )}
      {v.audioLanguage !== undefined && <div className="vmeta">{v.audioLanguage ? `Áudio em ${new Intl.DisplayNames("pt-BR", { type: "language" }).of(v.audioLanguage)}` : "Idioma não identificado"}</div>}
      <div className="video-produce">
        <SaveButton kind="video" id={v.videoId} data={{title:v.title,channelId:v.channelId,channelTitle:v.channelTitle,thumbUrl:v.thumbUrl,views:v.views,durationSec:v.durationSec,publishedAt:v.publishedAt,vph:v.vph,vphLifetime:v.vphLifetime,outlier:v.outlier}}/>
        <SaveButton kind="channel" id={v.channelId} data={{title:v.channelTitle}}/>
      </div>
      {!referenceOnly && <details className="video-model-actions"><summary>Modelar este vídeo</summary><div className="video-produce">
        <ReferenceProject video={v}/>
        <a href={href("/thumbs", { video: v.videoId })}>Modelar thumb</a>
        <a href={href("/transcricao", { video: v.videoId })}>Transcrição</a>
      </div></details>}
    </article>
  );
}

export function VideoGrid({ items, hideChannel, showPace }: { items: VideoCard[]; hideChannel?: boolean; showPace?: boolean }) {
  return (
    <div className="grid reveal">
      {items.map((v) => (
        <VideoTile key={v.videoId} v={v} hideChannel={hideChannel} showPace={showPace} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ canais */

export function ChannelTable({ items, extra }: { items: ChannelCard[]; extra?: (c: ChannelCard) => ReactNode }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Canal</th>
            <th>Selo</th>
            <th className="r">Inscritos</th>
            <th className="r">Normal</th>
            <th className="r">Maior 30d</th>
            <th className="r">Idade</th>
            <th className="r">Vídeos 30d</th>
            <th className="r">Insc. 7d</th>
            <th>Nicho</th>
            <th>Rosto</th>
            <th title="Estimativa por sinais públicos (anúncios, membros, inscritos)">Monetização</th>
            {extra && <th />}
          </tr>
        </thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.channelId}>
              <td>
                <a className="cell-chan" href={href(`/canal/${c.channelId}`)}>
                  <Avatar src={c.avatarUrl} />
                  <span>
                    <b>{c.title}</b>
                    <small>
                      {c.handle ?? c.channelId}
                      {c.discoveredVia && c.discoveredVia !== "manual" ? ` · via ${c.discoveredVia}` : ""}
                    </small>
                  </span>
                </a>
              </td>
              <td>
                <Gem rarity={c.rarity} />
              </td>
              <td className="r num">{c.subsHidden ? "ocultos" : fmt(c.subs)}</td>
              <td className="r num">{fmtC(c.medianViewsLong)}</td>
              <td className="r">
                <Assay value={c.maxOutlier30d} />
              </td>
              <td className="r num" title={c.ageSource === "first_video" ? "Desde o 1º vídeo" : "Desde a criação do canal"}>
                {c.ageDays === null ? "—" : `${fmt(c.ageDays)}d`}
              </td>
              <td className="r num">{fmt(c.uploadsLast30d)}</td>
              <td className={`r num ${(c.subsGrowth7d ?? 0) > 0 ? "up" : ""}`}>{fmtSigned(c.subsGrowth7d)}</td>
              <td className="soft">{c.nicheName ?? "—"}</td>
              <td>
                <Face value={c.isFaceless} source={c.facelessSource} />
              </td>
              <td><MonetizationPill status={c.monetization} /></td>
              {extra && <td className="r">{extra(c)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------ estados */

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading({ h = 220 }: { h?: number }) {
  return <div className="skeleton" style={{ height: h }} aria-busy="true" aria-label="Carregando" />;
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className={onRetry ? "error-box error-box-retry" : "error-box"}>
      <span role={onRetry ? "alert" : undefined}>Não deu para carregar. {error}</span>
      {onRetry && <button className="btn sm" type="button" onClick={onRetry}>Tentar novamente</button>}
    </div>
  );
}

/* ------------------------------------------------------------ gráfico de linha (uma série) */

interface Point {
  t: number;
  v: number;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) return [min];
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let x = start; x <= max + step / 2; x += step) ticks.push(x);
  return ticks;
}

export function LineChart({ points, label, height = 170 }: { points: Point[]; label: string; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(240, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const pad = { l: 52, r: 12, t: 12, b: 24 };
    const xs = points.map((p) => p.t);
    const vs = points.map((p) => p.v);
    let lo = Math.min(...vs);
    let hi = Math.max(...vs);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const ticks = niceTicks(lo, hi);
    const yMin = Math.min(lo, ticks[0]!);
    const yMax = Math.max(hi, ticks[ticks.length - 1]!);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const sx = (t: number) => pad.l + ((t - x0) / (x1 - x0 || 1)) * (width - pad.l - pad.r);
    const sy = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (height - pad.t - pad.b);
    const d = points.map((p, i) => `${i ? "L" : "M"}${sx(p.t).toFixed(1)},${sy(p.v).toFixed(1)}`).join("");
    const area = `${d}L${sx(x1).toFixed(1)},${height - pad.b}L${sx(x0).toFixed(1)},${height - pad.b}Z`;
    return { pad, ticks, sx, sy, d, area, x0, x1 };
  }, [points, width, height]);

  if (!geo) {
    return (
      <div ref={ref} className="chart-empty">
        {label}: o gráfico aparece a partir da 2ª coleta do canal.
      </div>
    );
  }
  const hp = hover === null ? null : points[hover]!;
  const dateFmt = (t: number) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

  return (
    <div className="chart" ref={ref}>
      <svg
        height={height}
        role="img"
        aria-label={`${label}: de ${fmt(points[0]!.v)} para ${fmt(points[points.length - 1]!.v)}`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
          let best = 0;
          for (let i = 1; i < points.length; i++) if (Math.abs(geo.sx(points[i]!.t) - x) < Math.abs(geo.sx(points[best]!.t) - x)) best = i;
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--chart)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={geo.pad.l} x2={width - geo.pad.r} y1={geo.sy(t)} y2={geo.sy(t)} />
            <text className="axis" x={geo.pad.l - 8} y={geo.sy(t) + 3} textAnchor="end">
              {fmtC(t)}
            </text>
          </g>
        ))}
        <text className="axis" x={geo.pad.l} y={height - 6}>
          {dateFmt(geo.x0)}
        </text>
        <text className="axis" x={width - geo.pad.r} y={height - 6} textAnchor="end">
          {dateFmt(geo.x1)}
        </text>
        <path className="area" d={geo.area} />
        <path className="series" d={geo.d} />
        {hp && (
          <>
            <line className="cross" x1={geo.sx(hp.t)} x2={geo.sx(hp.t)} y1={geo.pad.t} y2={height - geo.pad.b} />
            <circle className="dot" cx={geo.sx(hp.t)} cy={geo.sy(hp.v)} r={4.5} />
          </>
        )}
      </svg>
      {hp && (
        <div className="tip" style={{ left: geo.sx(hp.t), top: geo.sy(hp.v) - 8 }}>
          {new Date(hp.t).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} · <b>{fmt(hp.v)}</b>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ tarefas em segundo plano */

/** Tarefa por tipo, por canal, por busca filtrada ou por uma rota própria (ex.: Estúdio). */
export type TaskStart = TaskKind | { channelId: string } | { search: ChannelSearch } | { path: string; body?: unknown };

interface TasksCtx {
  tasks: TaskApi[];
  start: (kind: TaskStart) => Promise<TaskApi | void>;
  /** Muda sempre que uma tarefa termina: as páginas recarregam com ele. */
  version: number;
}

const Ctx = createContext<TasksCtx>({ tasks: [], start: async () => undefined, version: 0 });
export const useTasks = () => useContext(Ctx);

export function TaskProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<TaskApi[]>([]);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [archived, setArchived] = useState<Set<number>>(new Set());
  const finished = useRef(new Set<number>());

  const poll = useCallback(async () => {
    const { items } = await api<{ items: TaskApi[] }>("/api/tasks");
    setTasks(items);
    let changed = false;
    for (const t of items) {
      if ((t.status === "done" || t.status === "error") && !finished.current.has(t.id)) {
        finished.current.add(t.id);
        changed = true;
      }
    }
    if (changed) setVersion((v) => v + 1);
    return items;
  }, []);

  useEffect(() => {
    // Na carga, o que já terminou não dispara recarga.
    void api<{ items: TaskApi[] }>("/api/tasks").then(({ items }) => {
      items.forEach((t) => (t.status === "done" || t.status === "error") && finished.current.add(t.id));
      setArchived(new Set(items.filter((t) => t.status === "done").map((t) => t.id)));
      setTasks(items);
    }).catch(() => undefined);
  }, []);

  const busy = tasks.some((t) => t.status === "running" || t.status === "queued");
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => void poll().catch(() => undefined), 1500);
    return () => clearInterval(id);
  }, [busy, poll]);

  const start = useCallback(
    async (kind: TaskStart) => {
      const t =
        typeof kind === "string"
          ? await api<TaskApi>("/api/tasks", { method: "POST", body: { kind } })
          : "path" in kind
            ? await api<TaskApi>(kind.path, { method: "POST", body: kind.body ?? {} })
            : "search" in kind
              ? await api<TaskApi>("/api/discovery/filtered", { method: "POST", body: kind.search })
              : await api<TaskApi>(`/api/channels/${kind.channelId}/refresh`, { method: "POST" });
      setOpen(t.id);
      setArchived((current) => new Set([...current].filter((id) => id !== t.id)));
      // A resposta do POST já confirma a tarefa. Mantenha a busca visível mesmo
      // se a primeira consulta de andamento falhar momentaneamente.
      setTasks((current) => [t, ...current.filter((item) => item.id !== t.id)]);
      await poll().catch(() => undefined);
      return t;
    },
    [poll],
  );

  const visible = tasks.filter((t) => !hidden.has(t.id) && !archived.has(t.id)).slice(0, 3);
  return (
    <Ctx.Provider value={{ tasks, start, version }}>
      {children}
      {visible.length > 0 && (
        <div className="dock" aria-live="polite">
          {visible.map((t) => (
            <div className="task" key={t.id}>
              <header onClick={() => setOpen(open === t.id ? null : t.id)}>
                {t.status === "running" ? <span className="spin" /> : <span className={`dotst ${t.status}`} />}
                <b>{t.label}</b>
                <span className="muted num" style={{ fontSize: 11 }}>
                  {t.status === "queued" ? "na fila" : t.status === "running" ? (typeof t.progress === "number" ? `${Math.round(t.progress * 100)}%` : "rodando") : t.status === "done" ? "pronto" : "erro"}
                </span>
                {t.status !== "running" && t.status !== "queued" && (
                  <button
                    className="btn ghost sm"
                    aria-label="Dispensar"
                    onClick={(e) => {
                      e.stopPropagation();
                      setHidden((h) => new Set(h).add(t.id));
                    }}
                  >
                    ✕
                  </button>
                )}
              </header>
              {t.status === "running" && typeof t.progress === "number" && (
                <div className="task-progress" role="progressbar" aria-label={t.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(t.progress * 100)}>
                  <i style={{ width: `${Math.round(t.progress * 100)}%` }} />
                </div>
              )}
              {open === t.id && <pre>{t.log.length ? t.log.slice(-40).join("\n") : "…"}</pre>}
            </div>
          ))}
        </div>
      )}
    </Ctx.Provider>
  );
}

/** Selo do veredito estimado de monetização. */
export function MonetizationPill({ status }: { status: ChannelCard["monetization"] }) {
  if (!status || status === "unknown") return <span className="soft" title="Ainda sem sinal: a extensão confere ao abrir o canal ou em segundo plano">—</span>;
  return status === "likely"
    ? <span className="pill ok" title="Anúncios em vídeos longos ou assinatura de membros">Provável</span>
    : <span className="pill" title="Sem anúncios nos vídeos longos conferidos ou abaixo de 1.000 inscritos">Improvável</span>;
}

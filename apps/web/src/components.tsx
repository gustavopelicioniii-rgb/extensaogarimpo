import type { ChannelCard, ChannelSearch, Rarity, TaskApi, TaskKind, VideoCard } from "@minerador/core";
import { SaveButton } from "./Bookmarks";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { ago, api, fmt, fmtC, fmtDateTime, fmtDur, fmtOutlier, fmtSigned, href, ytVideo } from "./lib";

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

/** Menu "⋯" do cartão: fecha ao escolher algo, ao clicar fora ou com Esc. */
function CardMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="vt-menu" ref={box}>
      <button type="button" className="vt-icon" aria-expanded={open} aria-label={label} title="Mais ações" onClick={() => setOpen(!open)}><span aria-hidden="true">⋯</span></button>
      {open && <div className="vt-menu-list" onClick={(e) => (e.target as Element).closest("a, [data-close]") && setOpen(false)}>{children}</div>}
    </div>
  );
}

const languageName = (code: string) => new Intl.DisplayNames("pt-BR", { type: "language" }).of(code);

export interface VideoTileProps {
  v: VideoCard;
  hideChannel?: boolean;
  compact?: boolean;
  /** Mostra o ritmo (views por hora ou por dia). */
  showPace?: boolean;
  pacePerDay?: boolean;
  rank?: number;
  /** Vídeo só de referência: sem os atalhos de modelagem. */
  referenceOnly?: boolean;
  mode?: "video" | "short" | "thumb";
  /** Abre os detalhes no painel em vez do YouTube. */
  onOpen?: (v: VideoCard) => void;
  selected?: boolean;
  onSelect?: (v: VideoCard) => void;
}

/** Cartão de vídeo do painel: capa, outlier ao lado do título, canal e "views × normal do canal". */
export function VideoTile({ v, hideChannel, compact, showPace, pacePerDay, rank, referenceOnly, mode = "video", onOpen, selected, onSelect }: VideoTileProps) {
  const vph = v.vph ?? v.vphLifetime;
  const channel = v.externalChannel && !onOpen ? `https://www.youtube.com/channel/${v.channelId}` : onOpen ? href("/analise", { q: v.channelId }) : href(`/canal/${v.channelId}`);
  const outside = channel.startsWith("https:") ? { target: "_blank", rel: "noreferrer" } : {};
  const cover = <>
    {v.thumbUrl && <img src={v.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />}
    {rank !== undefined && <span className="vt-rank" aria-label={`Posição ${rank} no ranking`}>{rank}</span>}
    <span className="vt-dur">{v.isShort && mode !== "short" ? "Short · " : ""}{fmtDur(v.durationSec)}</span>
  </>;
  const heading = <span className="vt-clamp"><Assay value={v.outlier} title={v.outlier === null ? undefined : `${fmtOutlier(v.outlier)}× o normal do canal`} />{v.title}</span>;
  const extra = [
    showPace && vph !== null && `${fmtC(vph * (pacePerDay ? 24 : 1))} views/${pacePerDay ? "dia" : "h"}${v.vph === null ? " em média" : ""}`,
    !onOpen && v.audioLanguage !== undefined && (v.audioLanguage ? `áudio em ${languageName(v.audioLanguage)}` : "idioma não identificado"),
  ].filter(Boolean);
  return (
    <article className={`vt vt-${mode}${compact ? " compact" : ""}${selected ? " selected" : ""}`}>
      <div className="vt-top">
        {onOpen
          ? <button type="button" className="vt-cover" onClick={() => onOpen(v)} aria-label={`Ver detalhes: ${v.title}`}>{cover}</button>
          : <a className="vt-cover" href={ytVideo(v.videoId)} target="_blank" rel="noreferrer" aria-label={`Assistir: ${v.title}`}>{cover}</a>}
        {onSelect && <label className="vt-pick"><input type="checkbox" aria-label={`Selecionar vídeo ${v.title}`} checked={!!selected} onChange={() => onSelect(v)} /></label>}
        <div className="vt-actions">
          <SaveButton icon kind="video" id={v.videoId} data={{ title: v.title, channelId: v.channelId, channelTitle: v.channelTitle, thumbUrl: v.thumbUrl, views: v.views, durationSec: v.durationSec, publishedAt: v.publishedAt, vph: v.vph, vphLifetime: v.vphLifetime, outlier: v.outlier }} />
          <CardMenu label={`Ações: ${v.title}`}>
            {onOpen && <button type="button" data-close onClick={() => onOpen(v)}><Icon name="info" />Detalhes do vídeo</button>}
            {!referenceOnly && <>
              <a href={href("/moldes", { video: v.videoId, titulo: v.title })}><Icon name="text" />Modelar título</a>
              <a href={href("/thumbs", { video: v.videoId })}><Icon name="image" />Modelar miniatura</a>
              <a href={href("/capas-parecidas", { video: v.videoId })}><Icon name="layers" />Capas parecidas</a>
              <a href={href("/referencias", { video: v.videoId })}><Icon name="search" />Vídeos parecidos</a>
              <a href={href("/transcricao", { video: v.videoId })}><Icon name="file" />Transcrição</a>
            </>}
            <a href={ytVideo(v.videoId)} target="_blank" rel="noreferrer"><Icon name="external" />Abrir no YouTube</a>
            <SaveButton kind="channel" id={v.channelId} data={{ title: v.channelTitle }} />
          </CardMenu>
        </div>
      </div>
      <h3 className="vt-title" title={v.title}>
        {onOpen ? <button type="button" onClick={() => onOpen(v)}>{heading}</button> : <a href={ytVideo(v.videoId)} target="_blank" rel="noreferrer">{heading}</a>}
      </h3>
      {!hideChannel && (
        <a className="vt-chan" href={channel} {...outside}>
          <Avatar src={v.channelAvatarUrl} />
          <span className="vt-chan-name">{v.channelTitle}</span>
          {v.subs !== null && <span className="vt-chan-subs">{fmtC(v.subs)} inscritos</span>}
        </a>
      )}
      <div className="vt-nums">
        <span><b className="num">{fmtC(v.views)}</b> views{v.baselineViews ? <span className="vt-normal" title={`Metade dos vídeos do canal passa de ${fmtC(Math.round(v.baselineViews))} views e metade não`}> · normal {fmtC(Math.round(v.baselineViews))}</span> : null}</span>
        <time dateTime={v.publishedAt} title={fmtDateTime(v.publishedAt)}>{ago(v.publishedAt)}</time>
      </div>
      {extra.length > 0 && <p className="vt-extra" title={v.vph === null ? "Média desde a publicação" : "Ritmo entre as últimas medições"}>{extra.join(" · ")}</p>}
    </article>
  );
}

export function VideoGrid({ items, hideChannel, showPace }: { items: VideoCard[]; hideChannel?: boolean; showPace?: boolean }) {
  return (
    <div className="vt-grid">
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

/** Espera com o formato do que vem: vídeos em grade, canais em cartão, linhas de lista ou um bloco. */
export function Loading({ h = 220, kind = "block", n = 4 }: { h?: number; kind?: "block" | "videos" | "channels" | "rows"; n?: number }) {
  if (kind === "block") return <div className="skeleton" style={{ height: h }} aria-busy="true" aria-label="Carregando" />;
  return (
    <div className={`sk sk-${kind}`} role="status" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: n }, (_, i) =>
        kind === "videos" ? (
          <div key={i} className="sk-video"><i className="sk-cover" /><i className="sk-line" /><i className="sk-line short" /></div>
        ) : kind === "rows" ? (
          <i key={i} className="sk-row" />
        ) : (
          <div key={i} className="gx-card sk-channel">
            <div className="sk-channel-top"><i className="sk-avatar" /><div><i className="sk-line title" /><i className="sk-line" /></div></div>
            <div className="sk-covers"><i className="sk-cover" /><i className="sk-cover" /><i className="sk-cover" /><i className="sk-cover" /></div>
          </div>
        ),
      )}
    </div>
  );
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

/** Tarefa por tipo, por canal, por busca filtrada ou por uma rota própria. */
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

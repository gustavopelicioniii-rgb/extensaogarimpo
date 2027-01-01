import type { ChannelRowApi, VideoCard } from "@minerador/core";
import { useEffect, useState, type ReactNode } from "react";
import { useBookmarks } from "../Bookmarks";
import { hideBroken, Loading } from "../components";
import { Icon, type IconName } from "../Icon";
import { api, fmt, fmtAgo, fmtDur, href, useApi, ytChannel, ytVideo } from "../lib";
import { ageLabel } from "./channel-list";
import { MetricsLine, MoodBadge, ThumbRow } from "./ChannelParts";
import { useSeeds } from "./seeds";

/* ------------------------------------------------------------ números curtos */

/** 3.412.298 → "3,4 mi"; 125.000 → "125 mil". */
export function fmtShort(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const f = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 100 ? 0 : 1 });
  if (abs >= 1e9) return `${f(n / 1e9)} bi`;
  if (abs >= 1e6) return `${f(n / 1e6)} mi`;
  if (abs >= 1e3) return `${f(n / 1e3)} mil`;
  return f(n);
}
export const fmtTimes = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${n.toLocaleString("pt-BR", { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 })}×`;
export const subsLabel = (subs: number | null, hidden?: boolean) => (hidden ? "inscritos ocultos" : subs === null ? "inscritos —" : `${fmtShort(subs)} inscritos`);

/** Medidor de 4 traços: quanto o canal passa do normal. */
export function Meter({ value }: { value: number | null }) {
  const level = value === null ? 0 : value >= 5 ? 4 : value >= 2 ? 3 : value >= 1 ? 2 : 1;
  return (
    <span className={`nx-meter l${level}`} aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}

/* ------------------------------------------------------------ peças */

/** Topo do conteúdo. Dentro de uma seção, só leva título quando ele diz algo que a aba não diz. */
export function NxHead({ title, sub, actions }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="nx-page-head">
      <div>
        {title && <h1 className="nx-h1">{title}</h1>}
        {sub && <p className="nx-sub-line">{sub}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}

/** Faixa azul do topo (dica que some e é lembrada). */
export function Banner({ id, title, text, actions }: { id: string; title: string; text?: string; actions?: ReactNode }) {
  const key = `garimpo.banner.${id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div className="nx-banner" role="note">
      <div>
        <h2>{title}</h2>
        {text && <p>{text}</p>}
      </div>
      {actions && <div className="nx-banner-actions">{actions}</div>}
      <button
        type="button"
        className="nx-banner-close"
        aria-label="Fechar aviso"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem(key, "1");
          } catch {
            /* fecha só nesta visita */
          }
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

export function MetricBox({ icon, label, value, extra }: { icon: IconName; label: string; value: ReactNode; extra?: ReactNode }) {
  return (
    <div className="nx-metric">
      <div className="nx-metric-label"><Icon name={icon} /> {label} {extra}</div>
      <div className="nx-metric-value">{value}</div>
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" className="nx-switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

export function Locked({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="nx-locked">
      <div className="nx-lock-icon"><Icon name="lock" /></div>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Chips<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string; hint?: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="nx-chips" role="group" aria-label={label}>
      {items.map((c) => (
        <button key={c.id} type="button" className="nx-chip" aria-pressed={value === c.id} title={c.hint} onClick={() => onChange(c.id)}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

/** Ordenação: um campo "Ordenar por" e o sentido por extenso (sem setas). */
export function SortBar<T extends string>({ items, sort, dir, onChange, extra }: { items: { id: T; label: string }[]; sort: T; dir: "asc" | "desc"; onChange: (sort: T, dir: "asc" | "desc") => void; extra?: ReactNode }) {
  return (
    <div className="nx-sortbar" role="group" aria-label="Ordenar">
      <label className="nx-sort-field">
        <span>Ordenar por</span>
        <select className="nx-select sm" value={sort} onChange={(e) => onChange(e.target.value as T, "desc")}>
          {items.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <button type="button" className="nx-btn sm" onClick={() => onChange(sort, dir === "desc" ? "asc" : "desc")} title="Inverter a ordem">
        {dir === "desc" ? "Maior primeiro" : "Menor primeiro"}
      </button>
      {extra && <span className="nx-sort-extra">{extra}</span>}
    </div>
  );
}

/* ------------------------------------------------------------ vídeos */

export function VideoThumb({ v }: { v: VideoCard }) {
  return (
    <a className={`nx-video${v.isShort ? " short" : ""}`} href={ytVideo(v.videoId)} target="_blank" rel="noreferrer">
      <div className="nx-video-cover">
        {v.thumbUrl && <img src={v.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />}
        {v.outlier !== null && v.outlier >= 2 && <span className={`nx-badge${v.outlier >= 5 ? " hot" : ""}`}>{fmtTimes(v.outlier)}</span>}
        {v.durationSec ? <span className="nx-dur">{fmtDur(v.durationSec)}</span> : null}
      </div>
      <div className="nx-video-title">{v.title}</div>
      <div className="nx-video-meta">{fmtShort(v.views)} visualizações · {fmtAgo(v.publishedAt)}</div>
    </a>
  );
}

const VIDEO_ORDERS = [
  ["popular", "Popular"],
  ["recent", "Mais recente"],
  ["oldest", "Mais antigo"],
] as const;

function ChannelVideos({ row }: { row: ChannelRowApi }) {
  const [order, setOrder] = useState<(typeof VIDEO_ORDERS)[number][0]>("popular");
  const { data, error } = useApi<{ items: VideoCard[] }>(`/api/finder/channels/${encodeURIComponent(row.channelId)}/videos?order=${order}&limit=5`);
  const items = data?.items ?? (order === "popular" ? row.videos : []);
  return (
    <>
      <div className="nx-videos-bar">
        <div className="nx-seg" role="group" aria-label="Ordem dos vídeos">
          {VIDEO_ORDERS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={order === id} onClick={() => setOrder(id)}>{label}</button>
          ))}
        </div>
      </div>
      {error ? (
        <div className="nx-empty-videos">Não consegui carregar os vídeos: {error}</div>
      ) : (
        <ThumbRow videos={items.slice(0, 5)} empty={data ? "Nenhum vídeo coletado deste canal ainda." : "Carregando vídeos…"} />
      )}
    </>
  );
}

/* ------------------------------------------------------------ cartão de canal */

const SEEN_KEY = "garimpo.seen-channels";
export function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}
function writeSeen(set: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-3000)));
    window.dispatchEvent(new Event("garimpo-seen"));
  } catch {
    /* sem armazenamento: só não lembra */
  }
}
export function useSeen(): [Set<string>, (id: string, seen: boolean) => void] {
  const [seen, setSeen] = useState(readSeen);
  useEffect(() => {
    const on = () => setSeen(readSeen());
    window.addEventListener("garimpo-seen", on);
    return () => window.removeEventListener("garimpo-seen", on);
  }, []);
  return [
    seen,
    (id, value) => {
      const next = readSeen();
      if (value) next.add(id);
      else next.delete(id);
      writeSeen(next);
    },
  ];
}

function BookmarkToggle({ row }: { row: ChannelRowApi }) {
  const state = useBookmarks();
  const saved = state.items.some((i) => i.kind === "channel" && i.id === row.channelId);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={saved}
      disabled={busy || state.loading}
      aria-label={saved ? "Tirar da biblioteca" : "Salvar canal na biblioteca"}
      title={saved ? "Salvo na biblioteca" : "Salvar na biblioteca"}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/bookmarks/channel/${encodeURIComponent(row.channelId)}`, {
            method: saved ? "DELETE" : "PUT",
            ...(saved ? {} : { body: { title: row.title, channelId: row.channelId, subs: row.subs, thumbUrl: row.avatarUrl } }),
          });
          state.reload();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="bookmark" />
    </button>
  );
}

export function ChannelCard({ row, picked, onSeen, seen, badge, onDismiss }: { row: ChannelRowApi; picked?: string; seen?: boolean; onSeen?: (seen: boolean) => void; badge?: ReactNode; onDismiss?: () => void }) {
  const [open, setOpen] = useState(true);
  const seeds = useSeeds();
  const chosen = seeds.has(row.channelId);
  const avg = row.avgViews ?? row.medianViewsLong;
  const channel = href(`/canal/${encodeURIComponent(row.channelId)}`);
  const niche = [row.nicheName, row.subniche].filter(Boolean).join(" · ");
  return (
    <article className="gx-card nx-channel" aria-label={row.title}>
      <div className="gx-card-top">
        <a className="gx-avatar" href={channel} aria-label={`Abrir ${row.title}`}>
          {row.avatarUrl ? <img src={row.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} /> : <span />}
        </a>
        <div className="gx-card-main">
          <div className="gx-card-titleline">
            <a className="gx-card-name" href={channel}>{row.title}</a>
            {niche && <span className="gx-card-niche">{niche}</span>}
            <MoodBadge row={row} />
            {badge}
            {row.isFaceless === true && <span className="gx-tag" title="Classificado como sem rosto">Sem rosto</span>}
            {row.language && <span className="gx-tag" title="Idioma do áudio declarado nos vídeos">{row.language.toUpperCase()}</span>}
            {picked && <span className="gx-tag accent"><Icon name="sparkle" /> {picked}</span>}
          </div>
          <MetricsLine
            items={[
              { value: row.subsHidden ? "ocultos" : fmtShort(row.subs), label: "inscritos", change: row.subsHidden ? null : row.subs7dPct },
              { value: fmt(row.videoCount), label: "vídeos" },
              { value: ageLabel(row.ageDays), label: "postando", title: row.ageSource === "first_video" ? "Desde o 1º vídeo" : "Desde a criação do canal" },
              { value: fmtShort(avg), label: "média por vídeo" },
              ...(row.pace === null || row.pace === undefined ? [] : [{ value: fmtShort(row.pace), label: "views/dia", title: "Ritmo do canal: views totais ÷ dias de vida" }]),
              ...(row.maxOutlier30d === null ? [] : [{ value: <>{fmtTimes(row.maxOutlier30d)} <Meter value={row.maxOutlier30d} /></>, label: "outlier", title: "Maior outlier dos últimos 30 dias: quantas vezes o vídeo passou do normal do canal" }]),
            ]}
          />
        </div>
        <div className="nx-channel-tools">
          {row.lastVideoAt && <span>{fmtAgo(row.lastVideoAt)}</span>}
          {onSeen && (
            <button type="button" aria-pressed={seen} aria-label={seen ? "Marcar como não visto" : "Marcar como visto"} title={seen ? "Visto" : "Marcar como visto"} onClick={() => onSeen(!seen)}>
              <Icon name={seen ? "eyeOff" : "eye"} />
            </button>
          )}
          <button
            type="button"
            className={chosen ? "nx-pick on" : "nx-pick"}
            aria-pressed={chosen}
            disabled={!chosen && seeds.full}
            title={chosen ? "Tirar da busca de parecidos" : seeds.full ? "Já há 5 canais escolhidos" : "Escolher para achar parecidos"}
            onClick={() => seeds.toggle({ id: row.channelId, title: row.title, avatarUrl: row.avatarUrl })}
          >
            <Icon name={chosen ? "check" : "plus"} /> {chosen ? "Escolhido" : "Escolher"}
          </button>
          {onDismiss && (
            <button type="button" aria-label="Descartar das sugestões" title="Descartar: não mostrar de novo nas sugestões" onClick={onDismiss}>
              <Icon name="close" />
            </button>
          )}
          <BookmarkToggle row={row} />
          <a href={ytChannel(row.channelId)} target="_blank" rel="noreferrer" aria-label="Abrir no YouTube" title="Abrir no YouTube"><Icon name="external" /></a>
          <button type="button" aria-expanded={open} aria-label={open ? "Recolher vídeos" : "Mostrar vídeos"} onClick={() => setOpen(!open)}>
            <Icon name={open ? "up" : "down"} />
          </button>
        </div>
      </div>
      <div className="nx-actions-row">
        <a className="nx-action" href={href("/nicho/parecidos", { ids: row.channelId })}>
          <Icon name="channels" /> Achar canais parecidos{row.similarCount ? ` (${row.similarCount} na base)` : ""}
        </a>
        {row.nicheId !== null ? (
          <a className="nx-action" href={href("/nicho/canais/longo", { niche: row.nicheId })}><Icon name="target" /> Visão geral do nicho</a>
        ) : (
          <a className="nx-action" href={href("/nichos")}><Icon name="target" /> Visão geral do nicho</a>
        )}
        <a className="nx-action" href={channel}><Icon name="chart" /> Análise de Canal</a>
        <a className="nx-action" href={href("/comparar-canais", { ids: row.channelId })}><Icon name="layers" /> Comparar</a>
      </div>
      {open && <ChannelVideos row={row} />}
    </article>
  );
}

export function Skeletons({ n = 3 }: { n?: number }) {
  return <Loading kind="channels" n={n} />;
}

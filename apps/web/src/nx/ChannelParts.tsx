import type { VideoCard } from "@minerador/core";
import { useState, type ReactNode } from "react";
import { useBookmarks } from "../Bookmarks";
import { hideBroken } from "../components";
import { Icon } from "../Icon";
import { api, fmt, fmtAgo, fmtDur, href, ytVideo } from "../lib";
import { channelMood, type Mood } from "./channel-list";
import { fmtShort, fmtTimes } from "./ui";

/* ------------------------------------------------------------ cartão de canal grande */

/** Selo ao lado do nome: Entrou agora, Em alta, Crescendo, Em queda, Encerrado. */
export function MoodBadge({ row, mood = channelMood(row) }: { row: Parameters<typeof channelMood>[0]; mood?: Mood | null }) {
  if (!mood) return null;
  return (
    <span className={`gx-mood ${mood.tone}`} title={mood.title}>
      <i aria-hidden="true" /> {mood.label}
    </span>
  );
}

export interface Metric {
  value: ReactNode;
  label: string;
  /** Variação em % (verde para cima, vermelho para baixo). */
  change?: number | null;
  title?: string;
}

/** Linha de números grandes: "25 mil inscritos · 246 vídeos · 5 anos postando…". */
export function MetricsLine({ items }: { items: Metric[] }) {
  return (
    <dl className="gx-metrics">
      {items.map((m) => (
        <div key={m.label} title={m.title}>
          <dt className="num">{m.value}</dt>
          <dd>
            {m.label}
            {m.change !== undefined && m.change !== null && (
              <span className={`gx-change num ${m.change >= 0 ? "up" : "down"}`}>
                {m.change >= 0 ? "+" : "−"}
                {Math.abs(m.change).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function VideoBookmark({ v }: { v: VideoCard }) {
  const state = useBookmarks();
  const saved = state.items.some((i) => i.kind === "video" && i.id === v.videoId);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={saved}
      disabled={busy || state.loading}
      title={saved ? "Tirar dos favoritos" : "Salvar vídeo nos favoritos"}
      aria-label={saved ? "Tirar dos favoritos" : "Salvar vídeo nos favoritos"}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/api/bookmarks/video/${encodeURIComponent(v.videoId)}`, {
            method: saved ? "DELETE" : "PUT",
            ...(saved
              ? {}
              : { body: { title: v.title, channelId: v.channelId, channelTitle: v.channelTitle, thumbUrl: v.thumbUrl, views: v.views, durationSec: v.durationSec, publishedAt: v.publishedAt, vph: v.vph, vphLifetime: v.vphLifetime, outlier: v.outlier } }),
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

/** Miniatura do vídeo: capa com a duração no canto, título em duas linhas, views e idade. */
export function ThumbCard({ v }: { v: VideoCard }) {
  return (
    <article className={`gx-thumb${v.isShort ? " short" : ""}`}>
      <a className="gx-thumb-cover" href={ytVideo(v.videoId)} target="_blank" rel="noreferrer" aria-label={`Assistir: ${v.title}`}>
        {v.thumbUrl && <img src={v.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />}
        {v.outlier !== null && v.outlier >= 2 && (
          <span className={`gx-thumb-badge${v.outlier >= 5 ? " hot" : ""}`} title="Quanto passou do normal do canal">{fmtTimes(v.outlier)}</span>
        )}
        {v.isShort ? <span className="gx-thumb-dur">Short</span> : v.durationSec ? <span className="gx-thumb-dur num">{fmtDur(v.durationSec)}</span> : null}
      </a>
      <div className="gx-thumb-tools">
        <VideoBookmark v={v} />
        <a href={href("/thumbs", { video: v.videoId })} title="Modelar a miniatura" aria-label="Modelar a miniatura"><Icon name="image" /></a>
        <a href={href("/transcricao", { video: v.videoId })} title="Transcrição e análise" aria-label="Transcrição e análise"><Icon name="file" /></a>
      </div>
      <a className="gx-thumb-title" href={ytVideo(v.videoId)} target="_blank" rel="noreferrer" title={v.title}>{v.title}</a>
      <div className="gx-thumb-meta"><span className="num">{fmtShort(v.views)}</span> views · {fmtAgo(v.publishedAt)}</div>
    </article>
  );
}

/** Fileira horizontal com os vídeos de destaque do canal. */
export function ThumbRow({ videos, empty = "Sem vídeos coletados ainda." }: { videos: VideoCard[]; empty?: string }) {
  if (!videos.length) return <p className="gx-thumbs-empty">{empty}</p>;
  return (
    <div className="gx-thumbs">
      {videos.map((v) => <ThumbCard key={v.videoId} v={v} />)}
    </div>
  );
}

/* ------------------------------------------------------------ barra de filtros */

export interface Choice {
  id: string;
  label: string;
  count?: number;
  title?: string;
}

/** Abas-filtro em pílula com contagem ("Todos 211", "Em alta 3"…). */
export function QuickTabs({ items, value, onChange, label }: { items: Choice[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="gx-quick" role="group" aria-label={label}>
      {items.map((c) => (
        <button key={c.id} type="button" className="gx-quick-tab" aria-pressed={value === c.id} title={c.title} onClick={() => onChange(c.id)}>
          {c.label}
          {c.count !== undefined && <span className="gx-quick-count num">{fmt(c.count)}</span>}
        </button>
      ))}
    </div>
  );
}

/** O cartão que reúne dropdowns, busca e as linhas "Ordenar" e "Criado há". */
export function FilterCard({ children }: { children: ReactNode }) {
  return <div className="gx-filters">{children}</div>;
}

export function FilterTop({ children }: { children: ReactNode }) {
  return <div className="gx-filters-top">{children}</div>;
}

export function FilterRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="gx-filters-row" role="group" aria-label={label}>
      <span className="gx-filters-label">{label}</span>
      <div className="gx-filters-pills">{children}</div>
    </div>
  );
}

/** Pílulas de escolha única; a escolhida ganha contorno azul. */
export function PillChoice({ items, value, onChange, arrow }: { items: Choice[]; value: string; onChange: (id: string) => void; arrow?: boolean }) {
  return (
    <>
      {items.map((c) => {
        const on = value === c.id;
        return (
          <button key={c.id} type="button" className="gx-pill" aria-pressed={on} title={c.title} onClick={() => onChange(c.id)}>
            {arrow && on && <span aria-hidden="true">↓ </span>}
            {c.label}
            {c.count !== undefined && <span className="gx-pill-count num">{fmt(c.count)}</span>}
          </button>
        );
      })}
    </>
  );
}

/** Dropdown em pílula: "Nicho  Todos ▾". */
export function PillSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="gx-select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <Icon name="down" />
    </label>
  );
}

/** Campo de busca dentro da barra de filtros. */
export function FilterSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="gx-search">
      <Icon name="search" />
      <input type="search" value={value} maxLength={150} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

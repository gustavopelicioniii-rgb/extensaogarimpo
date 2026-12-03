import type { VideoCard } from "@minerador/core";
import { useState } from "react";
import { ErrorBox, Loading, VideoGrid, VideoTile } from "../components";
import { fmt, href, useApi, type Route } from "../lib";

interface SimilarThumbs { reference: VideoCard | null; items: { video: VideoCard; similarity: number }[]; indexed: number; note?: string }

const videoId = (text: string) => /([A-Za-z0-9_-]{11})(?:[?&#].*)?$/.exec(text.trim().replace(/\/+$/, ""))?.[1] ?? null;

/** Capas parecidas: a partir de um vídeo que bombou, outros canais com miniatura no mesmo estilo que também fizeram sucesso. */
export function ThumbSimilarPage({ route }: { route: Route }) {
  const current = route.params.get("video") ?? "";
  const [text, setText] = useState(current);
  const [minViews, setMinViews] = useState(route.params.get("min") ?? "100000");
  const id = videoId(current);
  const { data, error } = useApi<SimilarThumbs>(id ? `/api/thumbs/similar/${id}?${new URLSearchParams({ minViews, limit: "24" })}` : null);
  const go = (video: string, min = minViews) => { location.hash = href("/capas-parecidas", { video, min }).replace(/^#/, ""); };
  return <div className="page">
    <h1 className="nx-h1">Capas parecidas</h1>
    <p className="nx-sub-line">Cole um vídeo que bombou: aparecem vídeos de outros canais com miniatura no mesmo estilo que também fizeram sucesso (comparação visual com CLIP, feita no seu PC).</p>
    <form className="earnings-actions" style={{ flexWrap: "wrap", margin: "10px 0" }} onSubmit={(e) => { e.preventDefault(); const v = videoId(text); if (v) go(v); }}>
      <input className="input" style={{ minWidth: 320 }} placeholder="Link ou ID do vídeo" value={text} onChange={(e) => setText(e.target.value)} />
      <select className="input" value={minViews} onChange={(e) => { setMinViews(e.target.value); if (id) go(id, e.target.value); }} aria-label="Views mínimas">
        {[["0", "Qualquer view"], ["100000", "100 mil+ views"], ["500000", "500 mil+ views"], ["1000000", "1 mi+ views"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <button className="btn primary sm" disabled={!videoId(text)}>Buscar</button>
    </form>
    {!id ? <p className="muted">Dica: no card de qualquer vídeo, abra “Modelar este vídeo” → Capas parecidas.</p>
      : error ? <ErrorBox error={error} /> : !data ? <Loading /> : <>
        {data.reference && <section className="section"><h2>Vídeo de referência</h2><VideoGrid items={[data.reference]} /></section>}
        <section className="section">
          <h2>Em outros canais <small className="muted">· {fmt(data.indexed)} capas comparadas</small></h2>
          {data.items.length ? <div className="grid reveal">{data.items.map((x) => <div key={x.video.videoId}>
            <VideoTile v={x.video} />
            <small className="muted">Capa {Math.round(x.similarity * 100)}% parecida · <a href={href("/capas-parecidas", { video: x.video.videoId, min: minViews })}>parecidas com esta →</a></small>
          </div>)}</div>
            : <p className="muted">{data.note ?? "Nenhuma capa parecida o bastante entre os vídeos de destaque da base."}</p>}
        </section>
      </>}
  </div>;
}

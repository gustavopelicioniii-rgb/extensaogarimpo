import { STOCK_LICENSE_NAMES, STOCK_SOURCES, stockToMedia, type StockItem, type StockPage, type StockSource, type StudioMedia, type StudioProject, type StudioScene, type StudioStatus } from "@minerador/core";
import { useEffect, useRef, useState } from "react";
import { ErrorBox } from "../components";
import { Icon } from "../Icon";
import { api, href, qs } from "../lib";
import { SOURCE_LABEL } from "./shared";

import { StockSelection } from "./StockSelection";

/** Busca nos bancos e escolhe a mídia de uma cena. */
export function MediaPicker({ scene, project, status, onPick, onClose }: {
  scene: StudioScene;
  project: StudioProject;
  status: StudioStatus;
  onPick: (media: StudioMedia) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const available = STOCK_SOURCES.filter((s) => status.keys[s]);
  const [source, setSource] = useState<StockSource | null>(available.find((s) => project.settings.sources.includes(s)) ?? available[0] ?? null);
  const [type, setType] = useState<"video" | "image">(scene.kind === "image" ? "image" : "video");
  const [query, setQuery] = useState(scene.query);
  const [submitted, setSubmitted] = useState(scene.query.trim());
  const [items, setItems] = useState<StockItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<StockItem | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!source || !submitted) return;
    let alive = true;
    setLoading(true);
    setError("");
    api<StockPage>(`/api/studio/search${qs({ source, type, q: submitted, page, format: project.settings.format, language: project.settings.language })}`)
      .then((res) => {
        if (!alive) return;
        setItems((cur) => (page === 1 ? res.items : [...cur, ...res.items]));
        setHasMore(res.hasMore);
      })
      .catch((e: unknown) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [source, type, submitted, page, attempt, project.settings.format, project.settings.language]);

  const reset = () => {
    setItems([]);
    setHasMore(false);
    setError("");
    setPage(1);
    setAttempt((value) => value + 1);
  };

  return (
    <dialog ref={dialog} className="est-picker" onClose={onClose} aria-labelledby="est-picker-title">
      <header>
        <h2 id="est-picker-title">Mídia da cena</h2>
        <button className="btn ghost sm" onClick={() => dialog.current?.close()} aria-label="Fechar"><Icon name="close" /></button>
      </header>
      <p className="est-picker-text">“{scene.text.slice(0, 220)}{scene.text.length > 220 ? "…" : ""}”</p>
      {selected ? (
        <StockSelection item={selected} sceneDuration={scene.durationSec} onBack={() => setSelected(null)} onUse={(media) => {
          onPick(media);
          dialog.current?.close();
        }} />
      ) : !source ? (
        <p className="muted">Nenhum banco com chave. Coloque <code>PEXELS_API_KEY</code> ou <code>PIXABAY_API_KEY</code> no <code>.env</code> e reinicie o Garimpo, ou use “Enviar arquivo” na cena.</p>
      ) : (
        <>
          <form
            className="est-picker-bar"
            onSubmit={(e) => {
              e.preventDefault();
              reset();
              setSubmitted(query.trim());
            }}
          >
            <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={100} placeholder="Ex.: city night traffic" aria-label="Buscar no banco de mídia" autoFocus />
            <div className="seg" role="group" aria-label="Tipo de mídia">
              <button type="button" className={type === "video" ? "on" : ""} aria-pressed={type === "video"} onClick={() => { reset(); setType("video"); }}>Vídeos</button>
              <button type="button" className={type === "image" ? "on" : ""} aria-pressed={type === "image"} onClick={() => { reset(); setType("image"); }}>Fotos</button>
            </div>
            <div className="seg" role="group" aria-label="Banco de mídia">
              {available.map((s) => (
                <button key={s} type="button" className={source === s ? "on" : ""} aria-pressed={source === s} onClick={() => { reset(); setSource(s); }}>{SOURCE_LABEL[s]}</button>
              ))}
            </div>
            <button className="btn primary" disabled={loading || !query.trim()}><Icon name="search" /> Buscar</button>
          </form>
          {error && <ErrorBox error={error} />}
          {!submitted && <p className="muted">Digite o que deve aparecer na tela. Termos em inglês costumam trazer mais resultados.</p>}
          <div className={`est-results ${project.settings.format === "9:16" ? "vertical" : ""}`}>
            {items.map((item) => (
              <button
                key={`${item.source}-${item.id}`}
                type="button"
                className="est-result"
                onMouseEnter={() => item.type === "video" && setHover(item.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => item.type === "video" && setHover(item.id)}
                onBlur={() => setHover(null)}
                onClick={() => {
                  if (item.type === "video" || item.license) {
                    setHover(null);
                    setSelected(item);
                  } else {
                    onPick(stockToMedia(item));
                    dialog.current?.close();
                  }
                }}
                aria-label={`Selecionar ${item.title ?? item.author ?? SOURCE_LABEL[item.source]}${item.license ? `, ${STOCK_LICENSE_NAMES[item.license.code]}` : ""}`}
              >
                {hover === item.id ? (
                  <video src={item.previewUrl} muted autoPlay loop playsInline />
                ) : (
                  <img src={item.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                )}
                {item.durationSec ? <span className="dur num">{Math.round(item.durationSec)} s</span> : null}
                <span className="est-result-author">
                  {item.title ?? item.author ?? SOURCE_LABEL[item.source]}
                  {item.license && <small>{STOCK_LICENSE_NAMES[item.license.code]}</small>}
                </span>
              </button>
            ))}
          </div>
          {loading && <p className="muted" role="status">Buscando…</p>}
          {!loading && submitted && !items.length && !error && <p className="muted">Nada encontrado. Tente palavras mais gerais (ex.: “ocean” em vez de “ondas na praia ao pôr do sol”).</p>}
          {hasMore && !loading && <button className="btn" onClick={() => setPage((p) => p + 1)}>Carregar mais</button>}
          <footer className="est-picker-foot">
            <a href={href("/descoberta", { modo: "videos", q: query.trim(), license: "cc" })} target="_blank" rel="noreferrer">Buscar referências Creative Commons no YouTube ↗</a>
          </footer>
        </>
      )}
    </dialog>
  );
}

import { STOCK_LICENSE_NAMES, stockToMedia, type StockItem, type StudioMedia } from "@minerador/core";
import { useRef, useState } from "react";
import { SOURCE_LABEL } from "./shared";

export function StockSelection({ item, sceneDuration, onBack, onUse }: {
  item: StockItem;
  sceneDuration: number;
  onBack: () => void;
  onUse: (media: StudioMedia) => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(item.durationSec);
  const [trim, setTrim] = useState(false);
  const [start, setStart] = useState("0");
  const [end, setEnd] = useState(() => String(Math.floor(Math.min(item.durationSec ?? sceneDuration, sceneDuration) * 100) / 100));
  const [agreed, setAgreed] = useState(false);
  const startSec = Number(start);
  const endSec = Number(end);
  const valid = start !== "" && end !== "" && startSec >= 0 && endSec - startSec >= 0.1 - Number.EPSILON * Math.max(1, endSec) && duration !== null && endSec <= duration;
  const shareAlike = item.license?.code === "cc-by-sa";
  const canUse = (!trim || valid) && (!shareAlike || agreed);

  return (
    <form className="est-stack est-stock-selection" onSubmit={(event) => {
      event.preventDefault();
      if (!canUse) return;
      const media = stockToMedia(item);
      onUse({ ...media, durationSec: duration, ...(trim ? { trim: { startSec, endSec } } : {}) });
    }}>
      <button type="button" className="btn" onClick={onBack}>Voltar aos resultados</button>
      <h3>{item.title ?? (item.type === "video" ? "Prévia do vídeo" : "Prévia da foto")}</h3>
      {item.type === "video" ? (
        <video ref={preview} src={item.previewUrl} controls muted playsInline preload="metadata"
          aria-label="Prévia do vídeo"
          onLoadedMetadata={(event) => {
            const seconds = event.currentTarget.duration;
            if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 36_000) return;
            setDuration(seconds);
            if (!trim) setEnd(String(Math.floor(Math.min(seconds, sceneDuration) * 100) / 100));
          }}
          onTimeUpdate={(event) => {
            if (trim && valid && event.currentTarget.currentTime >= endSec) event.currentTarget.pause();
          }} />
      ) : <img src={item.previewUrl} alt={item.title ?? "Prévia da foto"} />}
      <p>
        {item.author && <>{item.author} · </>}
        <a href={item.pageUrl} target="_blank" rel="noreferrer">{SOURCE_LABEL[item.source]} ↗</a>
        {item.license && <> · <a href={item.license.url} target="_blank" rel="noreferrer">{STOCK_LICENSE_NAMES[item.license.code]} ↗</a></>}
      </p>
      {shareAlike && <label className="est-check">
        <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
        Vou cumprir a condição de compartilhar adaptações sob a mesma licença ou uma compatível.
      </label>}
      {item.type === "video" && duration !== null && duration >= 0.1 && (
        <label className="est-check">
          <input type="checkbox" checked={trim} onChange={(event) => setTrim(event.target.checked)} />
          Escolher trecho do vídeo
        </label>
      )}
      {trim && (
        <div className="est-field-row">
          <label className="est-field">Início (segundos)<input className="input" type="number" min="0" max={duration ?? undefined} step="any" value={start} onChange={(event) => setStart(event.target.value)} required /></label>
          <label className="est-field">Fim (segundos)<input className="input" type="number" min="0" max={duration ?? undefined} step="any" value={end} onChange={(event) => setEnd(event.target.value)} required /></label>
          <button type="button" className="btn" disabled={!valid} onClick={() => {
            const video = preview.current;
            if (!video) return;
            video.currentTime = startSec;
            void video.play().catch(() => undefined);
          }}>Assistir ao trecho</button>
          {!valid && <small className="muted">Escolha pelo menos 0,1 s dentro da duração do vídeo.</small>}
        </div>
      )}
      <button type="submit" className="btn primary" disabled={!canUse}>Usar na cena</button>
    </form>
  );
}


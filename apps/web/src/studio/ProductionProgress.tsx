import type { StudioProduction, StudioScene } from "@minerador/core";
import { useState } from "react";
import { Icon } from "../Icon";
import { mediaSrc } from "./shared";

const PHASES = [
  { id: "scenes", label: "Cenas" },
  { id: "media", label: "Mídia" },
  { id: "voice", label: "Voz" },
  { id: "review", label: "Revisão" },
] as const;

function MediaThumbnail({ src, type }: { src: string | null; type: "image" | "video" }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="est-production-thumb" aria-hidden="true">
      {src && !failed
        ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : <Icon name={type === "video" ? "film" : "image"} />}
    </span>
  );
}

export function ProductionProgress({ phase, scenes }: {
  phase: StudioProduction["phase"] | null;
  scenes: StudioScene[];
}) {
  const currentIndex = PHASES.findIndex(({ id }) => id === phase);
  const previews = [];
  for (const [index, scene] of scenes.entries()) {
    if (scene.kind === "card" || !scene.media) continue;
    const { media } = scene;
    const src = media.thumbUrl ?? (media.type === "image" ? mediaSrc(media) : null);
    previews.push(
      <li key={scene.id}>
        <MediaThumbnail key={src} src={src} type={media.type} />
        <span>{media.title?.trim() || `Cena ${index + 1}`}</span>
      </li>,
    );
    if (previews.length === 6) break;
  }

  return (
    <div className="est-production-progress">
      <ol className="est-production-phases" aria-label="Etapas da produção">
        {PHASES.map(({ id, label }, index) => {
          const state = index < currentIndex ? "done" : index === currentIndex ? "current" : "waiting";
          return (
            <li key={id} data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <span className="est-production-marker" aria-hidden="true">
                {state === "done" ? <Icon name="check" /> : index + 1}
              </span>
              <span>
                <b>{label}</b>
                <small>{state === "done" ? "Concluída" : state === "waiting" ? "Aguardando" : id === "review" ? "Pronta para revisão" : "Em andamento"}</small>
              </span>
            </li>
          );
        })}
      </ol>
      {previews.length > 0 && (
        <div className="est-production-media">
          <h3>Mídias selecionadas</h3>
          <ul>{previews}</ul>
        </div>
      )}
    </div>
  );
}

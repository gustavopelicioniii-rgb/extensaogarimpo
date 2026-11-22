import { buildRenderProps, vehicleMediaMatch } from "@minerador/core";
import { GarimpoVideo } from "@minerador/video";
import { Player } from "@remotion/player";
import { useMemo } from "react";
import { Empty } from "../components";
import { Icon } from "../Icon";
import type { StepProps } from "./Editor";
import { fmtLength, mediaSrc } from "./shared";

/** Prévia com a mesma composição do MP4. Mídia ainda não baixada usa a versão leve do banco. */
export function PreviewStep({ project, goTo }: StepProps) {
  const props = useMemo(
    () => buildRenderProps(project, { media: mediaSrc, file: (dir, file) => `/api/studio/files/${dir}/${encodeURIComponent(file)}` }, { quality: "720p" }),
    [project],
  );
  if (!project.scenes.length) {
    return (
      <Empty title="Nada para mostrar ainda">
        <p>Divida o roteiro em cenas para ver a prévia.</p>
        <button className="btn" onClick={() => goTo("roteiro")}><Icon name="file" /> Ir para o roteiro</button>
      </Empty>
    );
  }
  const production = project.production;
  const vehicle = production?.vehicle;
  const matches = vehicle ? project.scenes.flatMap(({ media, kind }) =>
    kind !== "card" && media && media.source !== "upload" ? [vehicleMediaMatch(media, vehicle)] : [],
  ) : [];
  const uncertain = matches.filter((match) => match === "uncertain").length;
  const conflicts = matches.filter((match) => match === "conflict").length;
  const missingMedia = project.scenes.filter((scene) => scene.kind !== "card" && !scene.media).length;
  const vertical = props.height > props.width;
  const noVoice = project.settings.narration.mode === "tts" && project.scenes.some((s) => !s.audio);
  return (
    <div className="est-stack">
      <section className={`panel pad est-preview${vertical ? " vertical" : ""}`}>
        <div className="est-player">
        <Player
          component={GarimpoVideo}
          inputProps={props}
          durationInFrames={props.durationInFrames}
          fps={props.fps}
          compositionWidth={props.width}
          compositionHeight={props.height}
          controls
          clickToPlay
          showVolumeControls
          allowFullscreen
          acknowledgeRemotionLicense
          style={{ width: "100%", aspectRatio: `${props.width} / ${props.height}` }}
        />
        </div>
        <p className="est-hint">
          {fmtLength(props.durationInFrames / props.fps)} · {props.scenes.length} cenas. A prévia usa arquivos leves; o MP4 final sai na qualidade escolhida.
          {noVoice && " Cenas sem voz gerada ficam mudas aqui."}
        </p>
      </section>
      {(production?.status === "ready" || matches.length > 0) && (
        <section className="panel pad est-preview-review" aria-labelledby="est-preview-review-title">
          <h2 id="est-preview-review-title">{production?.status === "ready" ? "Revisar o primeiro corte" : "Revisar a mídia do veículo"}</h2>
          <p>Confira as cenas, a mídia e a narração antes de gerar o MP4.</p>
          {vehicle && matches.length > 0 && (
            <p>
              {vehicle.model} {vehicle.year} · {uncertain} sem modelo e ano confirmados no título · {conflicts} com título divergente.
              Confira o veículo no próprio take.
            </p>
          )}
          {missingMedia > 0 && <p>{missingMedia} {missingMedia === 1 ? "cena sem mídia" : "cenas sem mídia"}.</p>}
          <button className="btn sm" onClick={() => goTo("cenas")}><Icon name="image" /> Revisar cenas e mídia</button>
        </section>
      )}
      <div className="est-inline">
        <button className="btn" onClick={() => goTo("editar")}><Icon name="screen" /> Ajustar na edição</button>
        <button className="btn primary est-next" onClick={() => goTo("render")}>Gerar o MP4 <Icon name="arrow" /></button>
      </div>
    </div>
  );
}

import { applyMix, estimateSeconds, MIN_SCENE_SEC, mixShares, SCENE_KINDS, STOCK_SOURCES, STOCK_LICENSE_NAMES, vehicleMediaMatch, type SceneKind, type StudioMedia, type StudioProject, type StudioScene, type StudioVehicle } from "@minerador/core";
import { memo, useCallback, useState } from "react";
import { Empty, ErrorBox } from "../components";
import { Icon } from "../Icon";
import type { StepProps } from "./Editor";
import { MediaPicker } from "./MediaPicker";
import { ApplyReferences } from "./References";
import { KIND_SHORT, MixBar, MixControl, SOURCE_LABEL, fmtClock, mediaSrc, probeMedia, uploadFile } from "./shared";

type ScenePatch = Partial<StudioScene>;

export function ScenesStep({ project, status, update, locked, runTask, goTo }: StepProps) {
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { settings, scenes } = project;
  const sources = settings.sources.filter((s) => status.keys[s]);
  const missing = scenes.filter((s) => s.kind !== "card" && !s.media).length;
  const real = mixShares(scenes);

  const change = useCallback((id: string, patch: ScenePatch) => {
    update((p) => ({ scenes: p.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  }, [update]);
  const move = useCallback((id: string, delta: -1 | 1) => {
    update((p) => {
      const i = p.scenes.findIndex((s) => s.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= p.scenes.length) return {};
      const next = [...p.scenes];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return { scenes: next };
    });
  }, [update]);
  const remove = useCallback((id: string) => {
    update((p) => ({ scenes: p.scenes.filter((s) => s.id !== id) }));
  }, [update]);
  const mergeNext = useCallback((id: string) => {
    update((p) => {
      const i = p.scenes.findIndex((s) => s.id === id);
      const a = p.scenes[i];
      const b = p.scenes[i + 1];
      if (!a || !b) return {};
      const text = `${a.text} ${b.text}`.trim();
      const merged: StudioScene = { ...a, text, audio: null, durationSec: Math.max(MIN_SCENE_SEC, a.durationSec + b.durationSec), durationSource: a.durationSource === "manual" ? "manual" : "estimate" };
      return { scenes: [...p.scenes.slice(0, i), merged, ...p.scenes.slice(i + 2)] };
    });
  }, [update]);

  if (!scenes.length) {
    return (
      <Empty title="Ainda não há cenas">
        <p>Abra o roteiro para produzir o vídeo ou dividir o texto em cenas.</p>
        <button className="btn" onClick={() => goTo("roteiro")}><Icon name="file" /> Ir para o roteiro</button>
      </Empty>
    );
  }
  const pickingScene = scenes.find((s) => s.id === picking) ?? null;

  return (
    <div className="est-stack">
      <section className="panel pad">
        <div className="est-section-head">
          <h2><Icon name="grid" /> Mistura do vídeo</h2>
          <span className="muted">em % do tempo de vídeo</span>
        </div>
        <div className="est-mix-wrap">
          <MixControl mix={settings.mix} status={status} disabled={locked} onChange={(mix) => update((p) => ({ settings: { ...p.settings, mix } }))} />
          <div className="est-mix-real">
            <span className="muted">Como as cenas estão agora</span>
            <MixBar mix={real} label="Mistura atual das cenas" />
            <span className="num muted">{SCENE_KINDS.map((k) => `${KIND_SHORT[k]} ${real[k]}%`).join(" · ")}</span>
            <button className="btn sm" disabled={locked} onClick={() => update((p) => ({ scenes: applyMix(p.scenes, p.settings.mix) }))}>
              Aplicar a mistura às cenas
            </button>
            <span className="est-hint">Cenas em que você escolheu o tipo à mão (cadeado) não mudam.</span>
          </div>
        </div>
      </section>

      <section className="panel pad">
        <div className="est-section-head">
          <h2><Icon name="image" /> Mídia das cenas</h2>
          <span className="muted">{missing ? `${missing} cena(s) sem mídia` : "todas com mídia"}</span>
        </div>
        <div className="est-inline">
          <fieldset className="est-sources">
            <legend className="muted">Bancos usados</legend>
            {STOCK_SOURCES.map((s) => (
              <label key={s} className="est-check">
                <input
                  type="checkbox"
                  checked={status.keys[s] && settings.sources.includes(s)}
                  disabled={!status.keys[s] || locked}
                  onChange={(e) => update((p) => ({ settings: { ...p.settings, sources: e.target.checked ? [...new Set([...p.settings.sources, s])] : p.settings.sources.filter((x) => x !== s) } }))}
                />
                {SOURCE_LABEL[s]} {!status.keys[s] && <small className="muted">(sem chave)</small>}
              </label>
            ))}
          </fieldset>
          <button className="btn primary" disabled={locked || !sources.length || !missing} onClick={() => void runTask("media")}>
            <Icon name="wand" /> Preencher {missing ? `${missing} cena(s)` : "mídias"} automaticamente
          </button>
          <button className="btn" disabled={locked || !status.keys.claude} title={status.keys.claude ? "" : "Precisa de OPENROUTER_API_KEY"} onClick={() => void runTask("keywords")}>
            <Icon name="sparkle" /> Melhorar buscas com IA
          </button>
        </div>
        <ApplyReferences project={project} update={update} locked={locked} />
        {!sources.length && <p className="est-hint">Ative um banco para preencher as cenas ou use “Enviar arquivo” em cada cena.</p>}
        <p className="est-hint">O preenchimento usa a busca de cada cena, evita repetir o mesmo arquivo e prefere clipes que cobrem a cena inteira.</p>
        {error && <ErrorBox error={error} />}
      </section>

      {locked && <p className="est-hint" role="status">Uma tarefa está trabalhando neste projeto: a edição das cenas volta quando ela terminar.</p>}
      <ol className="est-scenes">
        {scenes.map((scene, i) => (
          <SceneRow
            key={scene.id}
            scene={scene}
            vehicle={project.production?.vehicle}
            index={i}
            start={scenes.slice(0, i).reduce((sum, s) => sum + s.durationSec, 0)}
            last={i === scenes.length - 1}
            format={settings.format}
            manualDuration={settings.narration.mode === "none"}
            speed={settings.narration.speed}
            locked={locked}
            onChange={change}
            onMove={move}
            onRemove={remove}
            onMerge={mergeNext}
            onPick={setPicking}
            onError={setError}
          />
        ))}
      </ol>

      {pickingScene && (
        <MediaPicker
          scene={pickingScene}
          project={project}
          status={status}
          onClose={() => setPicking(null)}
          onPick={(media) => {
            change(pickingScene.id, { media, kind: media.type, locked: pickingScene.locked || pickingScene.kind !== media.type });
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

interface RowProps {
  scene: StudioScene;
  vehicle: StudioVehicle | null | undefined;
  index: number;
  start: number;
  last: boolean;
  format: StudioProject["settings"]["format"];
  manualDuration: boolean;
  speed: number;
  locked: boolean;
  onChange: (id: string, patch: ScenePatch) => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onRemove: (id: string) => void;
  onMerge: (id: string) => void;
  onPick: (id: string) => void;
  onError: (message: string) => void;
}

const SceneRow = memo(function SceneRow({ scene, vehicle, index, start, last, format, manualDuration, speed, locked, onChange, onMove, onRemove, onMerge, onPick, onError }: RowProps) {
  const [uploading, setUploading] = useState<number | null>(null);
  const media = scene.kind !== "card" ? scene.media : null;
  const match = vehicle && media && media.source !== "upload" ? vehicleMediaMatch(media, vehicle) : null;
  const thumb = media ? media.thumbUrl ?? (media.type === "image" ? mediaSrc(media) : null) : null;

  const setKind = (kind: SceneKind) => {
    if (kind === scene.kind) return;
    onChange(scene.id, { kind, locked: true, media: scene.media && scene.media.type === kind ? scene.media : kind === "card" ? scene.media : null });
  };

  return (
    <li className={`panel est-scene ${scene.kind}`}>
      <div className="est-scene-time">
        <b className="num">{index + 1}</b>
        <span className="num muted">{fmtClock(start)}</span>
        {manualDuration ? (
          <label className="est-duration">
            <input
              type="number"
              min={MIN_SCENE_SEC}
              max={60}
              step={0.5}
              value={scene.durationSec}
              disabled={locked}
              onChange={(e) => onChange(scene.id, { durationSec: Math.min(60, Math.max(MIN_SCENE_SEC, Number(e.target.value) || MIN_SCENE_SEC)), durationSource: "manual" })}
              aria-label={`Duração da cena ${index + 1} em segundos`}
            />
            s
          </label>
        ) : (
          <span className="num" title={scene.durationSource === "audio" ? "Duração da voz" : "Duração estimada"}>{scene.durationSec.toFixed(1).replace(".", ",")} s</span>
        )}
      </div>

      <div className={`est-scene-thumb ${format === "9:16" ? "vertical" : ""}`}>
        {scene.kind === "card" ? (
          <span className="est-card-preview">{scene.headline || "Cartão"}</span>
        ) : thumb ? (
          <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : media?.type === "video" && media.file ? (
          <video src={mediaSrc(media) ?? undefined} muted preload="metadata" />
        ) : (
          <span className="est-no-media"><Icon name={scene.kind === "video" ? "film" : "image"} />sem mídia</span>
        )}
        {media?.durationSec ? <span className="dur num">{Math.round(media.durationSec)} s</span> : null}
      </div>

      <div className="est-scene-body">
        <div className="est-scene-top">
          <div className="seg" role="group" aria-label={`Tipo da cena ${index + 1}`}>
            {SCENE_KINDS.map((k) => (
              <button key={k} type="button" className={scene.kind === k ? "on" : ""} aria-pressed={scene.kind === k} disabled={locked} onClick={() => setKind(k)}>
                {KIND_SHORT[k]}
              </button>
            ))}
          </div>
          {scene.locked && (
            <button className="btn ghost sm" title="Tipo escolhido à mão. Clique para deixar a mistura decidir." disabled={locked} onClick={() => onChange(scene.id, { locked: false })}>
              🔒 fixo
            </button>
          )}
        </div>
        <textarea
          className="input est-scene-text"
          value={scene.text}
          rows={2}
          maxLength={5000}
          disabled={locked}
          aria-label={`Texto narrado da cena ${index + 1}`}
          onChange={(e) => {
            const text = e.target.value;
            onChange(scene.id, scene.durationSource === "estimate" ? { text, durationSec: Math.max(MIN_SCENE_SEC, estimateSeconds(text, speed)) } : { text });
          }}
        />
        {scene.kind === "card" ? (
          <label className="est-inline-field">Frase do cartão
            <input className="input" value={scene.headline} maxLength={200} disabled={locked} onChange={(e) => onChange(scene.id, { headline: e.target.value })} />
          </label>
        ) : (
          <div className="est-scene-media">
            <label className="est-inline-field">Busca
              <input className="input" value={scene.query} maxLength={100} disabled={locked} placeholder="palavras em inglês funcionam melhor" onChange={(e) => onChange(scene.id, { query: e.target.value })} />
            </label>
            <button className="btn sm" disabled={locked} onClick={() => onPick(scene.id)}><Icon name="search" /> {media ? "Trocar" : "Escolher"}</button>
            <label className={`btn sm est-file${locked ? " disabled" : ""}`}>
              <Icon name="upload" /> {uploading !== null ? `${Math.round(uploading * 100)}%` : "Enviar arquivo"}
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
                disabled={locked || uploading !== null}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const info = await probeMedia(file);
                    setUploading(0);
                    const sent = await uploadFile(file, "media", setUploading);
                    const own: StudioMedia = {
                      source: "upload", id: sent.file, type: info.type, downloadUrl: null, previewUrl: null, thumbUrl: null, file: sent.file,
                      width: info.width, height: info.height, durationSec: info.durationSec, author: null, authorUrl: null, pageUrl: null,
                    };
                    onChange(scene.id, { media: own, kind: info.type, locked: true });
                    onError("");
                  } catch (err) {
                    onError((err as Error).message);
                  } finally {
                    setUploading(null);
                  }
                }}
              />
            </label>
            {(match === "uncertain" || match === "conflict") && (
              <span className="est-vehicle-note">
                {match === "conflict" ? "Título diverge do veículo informado" : "Título não confirma modelo e ano"}
              </span>
            )}
            {media && (
              <span className="est-credit">
                {media.source === "upload" ? "Arquivo seu" : (
                  <>
                    {media.title && <>{media.title} · </>}
                    {media.author ?? "Autor"} · {media.pageUrl ? <a href={media.pageUrl} target="_blank" rel="noreferrer">{SOURCE_LABEL[media.source]} ↗</a> : SOURCE_LABEL[media.source]}
                    {media.license && <> · <a href={media.license.url} target="_blank" rel="noreferrer">{STOCK_LICENSE_NAMES[media.license.code]} ↗</a></>}
                    {media.trim && <> · Trecho de {media.trim.startSec.toLocaleString("pt-BR")} a {media.trim.endSec.toLocaleString("pt-BR")} s</>}
                  </>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="est-scene-actions">
        <button className="btn ghost sm" aria-label="Subir cena" disabled={locked || index === 0} onClick={() => onMove(scene.id, -1)}><Icon name="up" /></button>
        <button className="btn ghost sm" aria-label="Descer cena" disabled={locked || last} onClick={() => onMove(scene.id, 1)}><Icon name="down" /></button>
        <button className="btn ghost sm" aria-label="Juntar com a próxima" title="Juntar com a próxima" disabled={locked || last} onClick={() => onMerge(scene.id)}><Icon name="merge" /></button>
        <button className="btn ghost sm danger" aria-label="Apagar cena" disabled={locked} onClick={() => window.confirm(`Apagar a cena ${index + 1}?`) && onRemove(scene.id)}><Icon name="trash" /></button>
      </div>
    </li>
  );
});

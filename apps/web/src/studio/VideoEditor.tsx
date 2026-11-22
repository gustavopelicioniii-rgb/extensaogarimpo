import {
  MAX_SCENE_SEC, MIN_SCENE_SEC, OVERLAY_STYLES, OVERLAY_STYLE_LABEL, SCENE_FILTERS, SCENE_FILTER_LABEL, SCENE_MOTIONS, SCENE_MOTION_LABEL,
  SCENE_TRANSITIONS, SCENE_TRANSITION_LABEL, buildRenderProps, shuffleMotions, voiceKey,
  type OverlayStyle, type SceneFilter, type SceneMotion, type SceneTransition, type StudioMedia, type StudioProject, type StudioScene,
} from "@minerador/core";
import { GarimpoVideo } from "@minerador/video";
import { Player, type PlayerRef } from "@remotion/player";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon, type IconName } from "../Icon";
import type { ProjectPatch, StepProps } from "./Editor";
import { MediaPicker } from "./MediaPicker";
import { SOURCE_LABEL, fileUrl, fmtClock, mediaSrc, probeMedia, uploadFile } from "./shared";

type Tab = "midia" | "cenas" | "texto" | "audio" | "efeitos" | "legendas";
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "midia", label: "Mídia", icon: "image" },
  { id: "cenas", label: "Cenas", icon: "layers" },
  { id: "texto", label: "Texto", icon: "text" },
  { id: "audio", label: "Áudio", icon: "music" },
  { id: "efeitos", label: "Efeitos", icon: "sparkle" },
  { id: "legendas", label: "Legendas", icon: "card" },
];
type Snapshot = Pick<StudioProject, "scenes" | "settings">;

const num = (n: number, digits = 1) => n.toFixed(digits).replace(".", ",");
/** 00:04:24,140 */
function fmtStamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
}
const sceneNo = (i: number) => String(i + 1).padStart(3, "0");
function mediaName(scene: StudioScene, i: number): string {
  const m = scene.kind === "card" ? null : scene.media;
  if (!m) return scene.kind === "card" ? "cartão de texto" : "sem mídia";
  const kind = m.type === "video" ? "video" : "foto";
  return m.source === "upload" ? m.id : `${sceneNo(i)}_${m.source}-${kind}${m.type === "video" ? ".mp4" : ".jpg"}`;
}

/** Edição final: tudo do vídeo pronto numa tela, sem passar pelo assistente nem pela IA. */
export function VideoEditor({ project, status, update, locked, runTask, goTo }: StepProps) {
  const player = useRef<PlayerRef>(null);
  const [tab, setTab] = useState<Tab>("efeitos");
  const [selectedId, setSelectedId] = useState<string | null>(project.scenes[0]?.id ?? null);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [bulkMotion, setBulkMotion] = useState<SceneMotion>("zoom-in");
  const [effect, setEffect] = useState<"animacoes" | "transicoes" | "filtros">("animacoes");
  const [bulkTransition, setBulkTransition] = useState<SceneTransition>("fade");
  const [bulkFilter, setBulkFilter] = useState<SceneFilter>("none");
  const [pxPerSec, setPxPerSec] = useState(22);
  const [onlyScene, setOnlyScene] = useState(false);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState("");
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const lastEdit = useRef<{ key: string; at: number } | null>(null);
  const [, setHistoryTick] = useState(0);

  const props = useMemo(
    () => buildRenderProps(project, { media: mediaSrc, file: (dir, file) => fileUrl(dir, file) }, { quality: "720p" }),
    [project],
  );
  const { fps, durationInFrames } = props;
  const scenes = project.scenes;
  const index = Math.max(0, scenes.findIndex((s) => s.id === selectedId));
  const scene = scenes[index];
  const timing = props.scenes[index];
  const atFrame = useCallback((f: number) => {
    const i = props.scenes.findIndex((s) => f >= s.from && f < s.from + s.durationInFrames);
    return i < 0 ? props.scenes.length - 1 : i;
  }, [props.scenes]);

  /* ------------------------------------------------ edição com desfazer */
  const edit = useCallback((fn: (p: StudioProject) => ProjectPatch, key = "") => {
    if (locked) return;
    const now = Date.now();
    const merge = key && lastEdit.current?.key === key && now - lastEdit.current.at < 1500;
    if (!merge) {
      undoStack.current.push({ scenes: project.scenes, settings: project.settings });
      if (undoStack.current.length > 100) undoStack.current.shift();
      redoStack.current = [];
    }
    lastEdit.current = { key, at: now };
    update(fn);
    setHistoryTick((t) => t + 1);
  }, [locked, project.scenes, project.settings, update]);
  const travel = useCallback((from: typeof undoStack, to: typeof undoStack) => {
    const snap = from.current.pop();
    if (!snap || locked) return;
    to.current.push({ scenes: project.scenes, settings: project.settings });
    lastEdit.current = null;
    update({ scenes: snap.scenes, settings: snap.settings });
    setHistoryTick((t) => t + 1);
  }, [locked, project.scenes, project.settings, update]);
  const undo = useCallback(() => travel(undoStack, redoStack), [travel]);
  const redo = useCallback(() => travel(redoStack, undoStack), [travel]);
  const changeScene = useCallback((id: string, patch: Partial<StudioScene>, key?: string) => {
    edit((p) => ({ scenes: p.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) }), key ? `${key}:${id}` : "");
  }, [edit]);

  /* ------------------------------------------------ player */
  useEffect(() => {
    const ref = player.current;
    if (!ref) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    ref.addEventListener("frameupdate", onFrame);
    ref.addEventListener("play", onPlay);
    ref.addEventListener("pause", onPause);
    return () => {
      ref.removeEventListener("frameupdate", onFrame);
      ref.removeEventListener("play", onPlay);
      ref.removeEventListener("pause", onPause);
    };
  }, []);
  // Tocando, a cena selecionada acompanha a agulha.
  useEffect(() => {
    if (!playing) return;
    const id = scenes[atFrame(frame)]?.id;
    if (id && id !== selectedId) setSelectedId(id);
  }, [frame, playing, atFrame, scenes, selectedId]);

  const seek = useCallback((f: number) => {
    const clamped = Math.max(0, Math.min(durationInFrames - 1, Math.round(f)));
    player.current?.seekTo(clamped);
    setFrame(clamped);
  }, [durationInFrames]);
  const selectScene = useCallback((i: number, jump = true) => {
    const target = scenes[Math.max(0, Math.min(scenes.length - 1, i))];
    if (!target) return;
    setSelectedId(target.id);
    if (jump) seek(props.scenes[scenes.indexOf(target)]?.from ?? 0);
  }, [scenes, props.scenes, seek]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], dialog")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === " ") {
        e.preventDefault();
        player.current?.toggle();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        selectScene(index + (e.key === "ArrowRight" ? 1 : -1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, selectScene, index]);

  if (!scene || !timing) {
    return (
      <div className="ve ve-empty">
        <p>Este projeto ainda não tem cenas. Produza o vídeo pelo roteiro para editar aqui.</p>
        <button className="ve-btn accent" onClick={() => goTo("roteiro")}><Icon name="file" /> Ir para o roteiro</button>
      </div>
    );
  }

  const start = timing.from / fps;
  const length = timing.durationInFrames / fps;
  const tts = project.settings.narration.mode === "tts";
  const staleVoice = tts ? scenes.filter((s) => s.text.trim() && s.audio && s.audio.key !== voiceKey(s.text, project.settings.narration, status.ttsModel)).length : 0;
  const imageScenes = scenes.filter((s) => s.kind === "image");
  const markedImages = imageScenes.filter((s) => marked.has(s.id));
  const withMedia = scenes.filter((s) => s.kind !== "card" && s.media).length;
  const durationLocked = scene.durationSource === "audio" && Boolean(scene.audio) && tts;

  const pickOwnFile = async (file: File) => {
    try {
      const info = await probeMedia(file);
      setUploading(0);
      const sent = await uploadFile(file, "media", setUploading);
      const own: StudioMedia = {
        source: "upload", id: sent.file, type: info.type, downloadUrl: null, previewUrl: null, thumbUrl: null, file: sent.file,
        width: info.width, height: info.height, durationSec: info.durationSec, author: null, authorUrl: null, pageUrl: null,
      };
      changeScene(scene.id, { media: own, kind: info.type, locked: true });
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(null);
    }
  };

  const panel: Record<Tab, ReactNode> = {
    efeitos: (
      <>
        <div className="ve-subtabs" role="tablist">
          {([["animacoes", "Animações"], ["transicoes", "Transições"], ["filtros", "Filtros"]] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={effect === id} className={effect === id ? "on" : ""} onClick={() => setEffect(id)}><Icon name="sparkle" /> {label}</button>
          ))}
        </div>
        {effect !== "animacoes" ? <SceneEffects
          kind={effect === "transicoes" ? "transition" : "filter"}
          scenes={scenes}
          current={scene.id}
          marked={marked}
          setMarked={setMarked}
          locked={locked}
          bulk={effect === "transicoes" ? bulkTransition : bulkFilter}
          setBulk={(v) => (effect === "transicoes" ? setBulkTransition(v as SceneTransition) : setBulkFilter(v as SceneFilter))}
          applyMarked={() => edit((p) => ({ scenes: p.scenes.map((s) => (marked.has(s.id) ? (effect === "transicoes" ? { ...s, transition: bulkTransition } : { ...s, filter: bulkFilter }) : s)) }))}
          change={(id, v) => changeScene(id, effect === "transicoes" ? { transition: v as SceneTransition } : { filter: v as SceneFilter })}
          select={(i) => selectScene(i)}
        /> : <>
        <div className="ve-row">
          <label className="ve-check">
            <input
              type="checkbox"
              checked={imageScenes.length > 0 && markedImages.length === imageScenes.length}
              onChange={(e) => setMarked(e.target.checked ? new Set(imageScenes.map((s) => s.id)) : new Set())}
            />
            Marcar todas
          </label>
          <span className="ve-muted">{markedImages.length} de {imageScenes.length} cenas de imagem marcadas</span>
        </div>
        <div className="ve-row">
          <select className="ve-select" value={bulkMotion} onChange={(e) => setBulkMotion(e.target.value as SceneMotion)} aria-label="Animação para as marcadas">
            {SCENE_MOTIONS.map((m) => <option key={m} value={m}>{SCENE_MOTION_LABEL[m]}</option>)}
          </select>
          <button className="ve-btn" disabled={locked || !markedImages.length} onClick={() => edit((p) => ({ scenes: p.scenes.map((s) => (marked.has(s.id) && s.kind === "image" ? { ...s, motion: bulkMotion } : s)) }))}>
            <Icon name="refresh" /> Trocar nas marcadas
          </button>
        </div>
        <div className="ve-row">
          <button className="ve-btn" disabled={locked || !imageScenes.length} onClick={() => edit((p) => ({ scenes: shuffleMotions(p.scenes) }))}>
            <Icon name="sort" /> Sortear de novo (todas)
          </button>
          <button className="ve-btn" disabled={locked || !markedImages.length} onClick={() => edit((p) => ({ scenes: shuffleMotions(p.scenes, marked) }))}>
            <Icon name="sort" /> Sortear de novo as marcadas
          </button>
        </div>
        <ol className="ve-list">
          {imageScenes.length === 0 && <li className="ve-muted">Nenhuma cena de imagem: vídeos já se movem sozinhos.</li>}
          {imageScenes.map((s) => {
            const i = scenes.indexOf(s);
            const motion = props.scenes[i]?.motion ?? "zoom-in";
            return (
              <li key={s.id} className={`ve-item${s.id === scene.id ? " on" : ""}`}>
                <input
                  type="checkbox"
                  aria-label={`Marcar cena ${sceneNo(i)}`}
                  checked={marked.has(s.id)}
                  onChange={(e) => setMarked((cur) => {
                    const next = new Set(cur);
                    if (e.target.checked) next.add(s.id); else next.delete(s.id);
                    return next;
                  })}
                />
                <button className="ve-item-main" onClick={() => selectScene(i)}>
                  <span>Cena {sceneNo(i)}</span>
                  <b className="ve-accent">{SCENE_MOTION_LABEL[motion]}{s.motion ? "" : " (auto)"}</b>
                </button>
                <select
                  className="ve-select sm"
                  value={s.motion ?? ""}
                  disabled={locked}
                  aria-label={`Animação da cena ${sceneNo(i)}`}
                  onChange={(e) => changeScene(s.id, { motion: (e.target.value || undefined) as SceneMotion | undefined })}
                >
                  <option value="">Automática</option>
                  {SCENE_MOTIONS.map((m) => <option key={m} value={m}>{SCENE_MOTION_LABEL[m]}</option>)}
                </select>
              </li>
            );
          })}
        </ol>
        </>}
      </>
    ),
    midia: (
      <>
        <p className="ve-muted">{withMedia} de {scenes.filter((s) => s.kind !== "card").length} cenas com mídia. Clique numa cena para trocar a mídia no painel da direita.</p>
        <ol className="ve-grid">
          {scenes.map((s, i) => {
            const thumb = s.kind !== "card" && s.media ? s.media.thumbUrl ?? (s.media.type === "image" ? mediaSrc(s.media) : null) : null;
            return (
              <li key={s.id}>
                <button className={`ve-thumb${s.id === scene.id ? " on" : ""}`} onClick={() => selectScene(i)} title={mediaName(s, i)}>
                  {thumb ? <img src={thumb} alt="" loading="lazy" /> : <span className="ve-thumb-empty"><Icon name={s.kind === "card" ? "text" : s.media ? "film" : "alert"} /></span>}
                  <span className="ve-thumb-no">{sceneNo(i)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </>
    ),
    cenas: (
      <ol className="ve-list">
        {scenes.map((s, i) => (
          <li key={s.id} className={`ve-item${s.id === scene.id ? " on" : ""}`}>
            <button className="ve-item-main col" onClick={() => selectScene(i)}>
              <span>Cena {sceneNo(i)} · {num((props.scenes[i]?.durationInFrames ?? 0) / fps)} s</span>
              <small className="ve-muted">{s.text.slice(0, 90) || "(sem texto)"}</small>
            </button>
          </li>
        ))}
      </ol>
    ),
    texto: (
      <>
        <label className="ve-field">
          <span>Fala da cena {sceneNo(index)}</span>
          <textarea rows={6} value={scene.text} disabled={locked} maxLength={5000} onChange={(e) => changeScene(scene.id, { text: e.target.value }, "text")} />
        </label>
        {tts && <p className="ve-muted">Mudar a fala deixa a voz desta cena desatualizada até gerar a narração de novo.</p>}
        <label className="ve-field">
          <span>Título do cartão (cenas sem imagem)</span>
          <input value={scene.headline} disabled={locked} maxLength={200} onChange={(e) => changeScene(scene.id, { headline: e.target.value }, "headline")} />
        </label>
        <label className="ve-field">
          <span>Busca de mídia da cena</span>
          <input value={scene.query} disabled={locked} maxLength={100} onChange={(e) => changeScene(scene.id, { query: e.target.value }, "query")} />
        </label>
      </>
    ),
    audio: (
      <>
        <div className="ve-card">
          <b>Narração</b>
          <span className="ve-muted">
            {project.settings.narration.mode === "tts" ? "Voz gerada por IA" : project.settings.narration.mode === "upload" ? `Áudio enviado: ${project.settings.narration.upload?.name ?? "—"}` : "Sem narração"}
          </span>
          {staleVoice > 0 && (
            <>
              <span className="ve-warn">{staleVoice} {staleVoice === 1 ? "cena com fala alterada" : "cenas com fala alterada"}: a voz precisa ser gerada de novo.</span>
              <button className="ve-btn accent" disabled={locked} onClick={() => void runTask("voice")}><Icon name="mic" /> Gerar a voz das cenas alteradas</button>
            </>
          )}
        </div>
        <div className="ve-card">
          <b>Trilha sonora</b>
          {project.settings.music ? (
            <>
              <span className="ve-muted">{project.settings.music.name}</span>
              <label className="ve-field">
                <span>Volume {Math.round(project.settings.music.volume * 100)}%</span>
                <input
                  type="range" min={0} max={1} step={0.01} disabled={locked}
                  value={project.settings.music.volume}
                  onChange={(e) => edit((p) => ({ settings: { ...p.settings, music: p.settings.music && { ...p.settings.music, volume: Number(e.target.value) } } }), "music")}
                />
              </label>
              <button className="ve-btn" disabled={locked} onClick={() => edit((p) => ({ settings: { ...p.settings, music: null } }))}><Icon name="trash" /> Tirar a trilha</button>
            </>
          ) : (
            <span className="ve-muted">Sem trilha. Escolha uma na etapa Narração.</span>
          )}
          <button className="ve-btn" onClick={() => goTo("narracao")}><Icon name="music" /> Abrir a etapa Narração</button>
        </div>
      </>
    ),
    legendas: (
      <>
        <label className="ve-check big">
          <input type="checkbox" checked={project.settings.captions} disabled={locked} onChange={(e) => edit((p) => ({ settings: { ...p.settings, captions: e.target.checked } }))} />
          Mostrar legendas no vídeo
        </label>
        <label className="ve-check big">
          <input type="checkbox" checked={project.settings.aiLabel} disabled={locked || !tts} onChange={(e) => edit((p) => ({ settings: { ...p.settings, aiLabel: e.target.checked } }))} />
          Aviso “Voz gerada por IA” no começo
        </label>
        <p className="ve-muted">As legendas saem da fala de cada cena. Para mudar o texto, use a aba Texto.</p>
      </>
    ),
  };

  const total = durationInFrames / fps;
  const timelineWidth = Math.max(600, Math.ceil(total * pxPerSec) + 40);
  const step = pxPerSec >= 40 ? 5 : pxPerSec >= 12 ? 30 : pxPerSec >= 5 ? 60 : 300;
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);

  return (
    <div className="ve" aria-label="Edição do vídeo">
      <header className="ve-top">
        <button className="ve-btn ghost" onClick={() => goTo("render")}><Icon name="back" /> Etapas</button>
        <b className="ve-title" title={project.title}>{project.title}</b>
        <span className="ve-pill"><Icon name="image" /> {withMedia} mídias · {scenes.length} cenas</span>
        <span className="ve-pill num">{fmtClock(total)}</span>
        <span className="ve-spacer" />
        <button className="ve-btn" disabled={locked || !undoStack.current.length} onClick={undo} title="Ctrl+Z"><Icon name="back" /> Desfazer</button>
        <button className="ve-btn" disabled={locked || !redoStack.current.length} onClick={redo} title="Ctrl+Shift+Z">Refazer <Icon name="arrow" /></button>
        <button className="ve-btn accent" onClick={() => goTo("render")}><Icon name="film" /> Gerar vídeo</button>
      </header>

      <nav className="ve-tabs" aria-label="Ferramentas">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : ""} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} /> {t.label}
          </button>
        ))}
      </nav>

      {locked && <p className="ve-banner" role="status">Uma tarefa está trabalhando neste projeto: a edição volta quando ela terminar.</p>}
      {error && <p className="ve-banner err" role="alert">{error} <button className="ve-btn ghost sm" onClick={() => setError("")}><Icon name="close" /></button></p>}

      <div className="ve-work">
        <aside className="ve-left">{panel[tab]}</aside>

        <section className="ve-stage">
          <div className="ve-canvas">
            <Player
              ref={player}
              component={GarimpoVideo}
              inputProps={props}
              durationInFrames={durationInFrames}
              fps={fps}
              compositionWidth={props.width}
              compositionHeight={props.height}
              inFrame={onlyScene ? timing.from : null}
              outFrame={onlyScene ? timing.from + timing.durationInFrames - 1 : null}
              loop={onlyScene}
              clickToPlay
              acknowledgeRemotionLicense
              style={{ width: "100%", height: "100%" }}
            />
          </div>
          <div className="ve-transport">
            <button className="ve-btn ghost" onClick={() => seek(0)} aria-label="Voltar ao começo"><Icon name="back" /></button>
            <button className="ve-btn accent play" onClick={() => player.current?.toggle()}>
              <Icon name={playing ? "stop" : "play"} /> {playing ? "Pausar" : "Tocar"}
            </button>
            <span className="ve-time num">{fmtClock(frame / fps)}<small> / {fmtClock(total)}</small></span>
            <span className="ve-muted ve-now">cena {sceneNo(index)} · {mediaName(scene, index)}</span>
            <label className="ve-check">
              <input type="checkbox" checked={onlyScene} onChange={(e) => { setOnlyScene(e.target.checked); if (e.target.checked) seek(timing.from); }} />
              só esta cena
            </label>
            <span className="ve-pill">{project.settings.format}</span>
            <button className="ve-btn ghost" onClick={() => player.current?.requestFullscreen()} aria-label="Tela cheia"><Icon name="screen" /></button>
          </div>
        </section>

        <aside className="ve-right" aria-label={`Cena ${sceneNo(index)}`}>
          <h3>Cena {sceneNo(index)}</h3>
          <dl className="ve-facts">
            <dt>Início</dt><dd className="num">{fmtStamp(start)}</dd>
            <dt>Fim</dt><dd className="num">{fmtStamp(start + length)}</dd>
            <dt>Duração</dt><dd className="num">{num(length, 3)}s</dd>
          </dl>
          {!durationLocked && (
            <label className="ve-field">
              <span>Duração (s)</span>
              <input
                type="number" min={MIN_SCENE_SEC} max={MAX_SCENE_SEC} step={0.1} disabled={locked}
                value={Number(scene.durationSec.toFixed(2))}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) changeScene(scene.id, { durationSec: Math.min(MAX_SCENE_SEC, Math.max(0.5, v)), durationSource: "manual" }, "duration");
                }}
              />
            </label>
          )}

          <h4>{scene.media?.type === "video" && scene.kind !== "card" ? "Vídeo" : "Imagem"}</h4>
          <p className="ve-file" title={mediaName(scene, index)}>{mediaName(scene, index)}</p>
          {scene.kind !== "card" && scene.media && (
            <p className="ve-muted">
              {SOURCE_LABEL[scene.media.source]}{scene.media.author ? ` · ${scene.media.author}` : ""}
              {scene.media.pageUrl && <> · <a href={scene.media.pageUrl} target="_blank" rel="noreferrer">ver original</a></>}
            </p>
          )}
          <div className="ve-actions">
            <button className="ve-btn accent" disabled={locked} onClick={() => setPicking(true)}><Icon name="wand" /> Trocar imagem</button>
            <label className={`ve-btn${locked || uploading !== null ? " disabled" : ""}`}>
              <Icon name="folder" /> {uploading !== null ? `Enviando ${Math.round(uploading * 100)}%` : "Escolher do computador"}
              <input
                type="file" hidden
                accept="video/mp4,video/webm,video/quicktime,image/jpeg,image/png,image/webp"
                disabled={locked || uploading !== null}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void pickOwnFile(file);
                }}
              />
            </label>
            <button className="ve-btn" disabled={locked || scene.kind === "card"} onClick={() => changeScene(scene.id, { kind: "card", locked: true })}>
              <Icon name="text" /> Deixar sem mídia (cartão)
            </button>
          </div>

          <h4>Animação</h4>
          {scene.kind === "image" && scene.media ? (
            <select className="ve-select" value={scene.motion ?? ""} disabled={locked} onChange={(e) => changeScene(scene.id, { motion: (e.target.value || undefined) as SceneMotion | undefined })}>
              <option value="">Automática ({SCENE_MOTION_LABEL[timing.motion]})</option>
              {SCENE_MOTIONS.map((m) => <option key={m} value={m}>{SCENE_MOTION_LABEL[m]}</option>)}
            </select>
          ) : (
            <p className="ve-muted"><Icon name="info" /> Animação é só para cena de imagem{scene.kind === "video" ? ": esta cena é vídeo e já se move sozinha." : "."}</p>
          )}

          <h4>Transição de entrada</h4>
          <select className="ve-select" value={scene.transition ?? "fade"} disabled={locked || index === 0} aria-label="Transição da cena" onChange={(e) => changeScene(scene.id, { transition: e.target.value as SceneTransition })}>
            {SCENE_TRANSITIONS.map((t) => <option key={t} value={t}>{SCENE_TRANSITION_LABEL[t]}</option>)}
          </select>

          <h4>Filtro</h4>
          <select className="ve-select" value={scene.filter ?? "none"} disabled={locked || scene.kind === "card"} aria-label="Filtro da cena" onChange={(e) => changeScene(scene.id, { filter: e.target.value as SceneFilter })}>
            {SCENE_FILTERS.map((f) => <option key={f} value={f}>{SCENE_FILTER_LABEL[f]}</option>)}
          </select>

          <h4>Texto por cima</h4>
          <input
            className="ve-input"
            maxLength={160}
            placeholder="Ex.: Inscreva-se! ou um título"
            value={scene.overlay?.text ?? ""}
            disabled={locked}
            aria-label="Texto por cima da cena"
            onChange={(e) => changeScene(scene.id, { overlay: e.target.value ? { text: e.target.value, style: scene.overlay?.style ?? "lower" } : null }, "overlay")}
          />
          <select className="ve-select" value={scene.overlay?.style ?? "lower"} disabled={locked || !scene.overlay?.text} aria-label="Estilo do texto por cima" onChange={(e) => scene.overlay && changeScene(scene.id, { overlay: { ...scene.overlay, style: e.target.value as OverlayStyle } })}>
            {OVERLAY_STYLES.map((o) => <option key={o} value={o}>{OVERLAY_STYLE_LABEL[o]}</option>)}
          </select>
        </aside>
      </div>

      <footer className="ve-timeline">
        <div className="ve-tl-bar">
          <button className="ve-btn ghost sm" onClick={() => selectScene(0)} aria-label="Primeira cena"><Icon name="back" /></button>
          <button className="ve-btn ghost sm" onClick={() => selectScene(index - 1)} aria-label="Cena anterior"><span className="ve-flip"><Icon name="chevron" /></span></button>
          <button className="ve-btn ghost sm" onClick={() => selectScene(index + 1)} aria-label="Próxima cena"><Icon name="chevron" /></button>
          <span className="ve-muted">cena {sceneNo(index)} · {num(length)} s</span>
          <button
            className="ve-btn ghost sm"
            disabled={locked || scenes.length < 2}
            title="Excluir esta cena"
            onClick={() => {
              const id = scene.id;
              edit((p) => ({ scenes: p.scenes.filter((s) => s.id !== id) }));
              setSelectedId(scenes[index + 1]?.id ?? scenes[index - 1]?.id ?? null);
            }}
          >
            <Icon name="trash" />
          </button>
          <span className="ve-spacer" />
          <span className="ve-muted num">{fmtClock(total)}</span>
          <button className="ve-btn ghost sm" onClick={() => setPxPerSec((v) => Math.max(2, Math.round(v / 1.5)))} aria-label="Afastar a linha do tempo">−</button>
          <span className="ve-muted num">{pxPerSec} px/s</span>
          <button className="ve-btn ghost sm" onClick={() => setPxPerSec((v) => Math.min(200, Math.round(v * 1.5)))} aria-label="Aproximar a linha do tempo">+</button>
        </div>
        <div className="ve-tl-body">
          <div className="ve-tl-labels">
            <span />
            <span><Icon name="card" /> Legendas</span>
            <span><Icon name="mic" /> Narração</span>
            <span><Icon name="layers" /> Cenas <small>{scenes.length}</small></span>
          </div>
          <Timeline
            width={timelineWidth} pxPerSec={pxPerSec} fps={fps} frame={frame} ticks={ticks} onSeek={seek}
            follow={playing}
          >
            <div className="ve-track">
              {project.settings.captions && props.scenes.map((s) => s.kind === "card" ? null : s.captions.map((c, k) => (
                <span key={`${s.id}-${k}`} className="ve-clip cap" style={{ left: ((s.from + c.from) / fps) * pxPerSec, width: Math.max(2, ((c.to - c.from) / fps) * pxPerSec - 1) }} title={c.text}>
                  {pxPerSec >= 30 ? c.text : ""}
                </span>
              )))}
            </div>
            <div className="ve-track">
              {props.scenes.map((s, i) => s.audioSrc ? (
                <span key={s.id} className="ve-clip voice" style={{ left: (s.from / fps) * pxPerSec, width: Math.max(2, ((scenes[i]?.audio?.durationSec ?? 0) * pxPerSec)) }} />
              ) : null)}
              {props.narrationSrc && <span className="ve-clip voice" style={{ left: 0, width: total * pxPerSec }}>narração enviada</span>}
            </div>
            <div className="ve-track scenes">
              {props.scenes.map((s, i) => {
                const src = scenes[i]!;
                const thumb = src.kind !== "card" && src.media ? src.media.thumbUrl ?? (src.media.type === "image" ? mediaSrc(src.media) : null) : null;
                const w = (s.durationInFrames / fps) * pxPerSec;
                return (
                  <button
                    key={s.id}
                    className={`ve-clip scene ${src.kind}${src.id === scene.id ? " on" : ""}${src.kind !== "card" && !src.media ? " missing" : ""}`}
                    style={{ left: (s.from / fps) * pxPerSec, width: Math.max(3, w - 2) }}
                    onClick={() => selectScene(i)}
                    title={`Cena ${sceneNo(i)} · ${mediaName(src, i)}`}
                  >
                    {w > 46 && thumb && <img src={thumb} alt="" loading="lazy" />}
                    {w > 46 && <span><b>{sceneNo(i)}</b>{mediaName(src, i)}</span>}
                  </button>
                );
              })}
            </div>
          </Timeline>
        </div>
      </footer>

      {picking && (
        <MediaPicker
          scene={scene}
          project={project}
          status={status}
          onClose={() => setPicking(false)}
          onPick={(media) => {
            changeScene(scene.id, { media, kind: media.type, locked: scene.locked || scene.kind !== media.type });
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** Régua, agulha e faixas roláveis; clicar ou arrastar na régua move a agulha. */
function Timeline({ width, pxPerSec, fps, frame, ticks, onSeek, follow, children }: {
  width: number; pxPerSec: number; fps: number; frame: number; ticks: number[];
  onSeek: (frame: number) => void; follow: boolean; children: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const x = (frame / fps) * pxPerSec;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !follow) return;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = Math.max(0, x - 80);
  }, [x, follow]);
  const seekAt = (clientX: number) => {
    const el = scroller.current;
    if (!el) return;
    const left = clientX - el.getBoundingClientRect().left + el.scrollLeft;
    onSeek((left / pxPerSec) * fps);
  };
  return (
    <div className="ve-tl-scroll" ref={scroller}>
      <div className="ve-tl-inner" style={{ width }}>
        <div
          className="ve-ruler"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekAt(e.clientX);
          }}
          onPointerMove={(e) => { if (e.buttons === 1) seekAt(e.clientX); }}
        >
          {ticks.map((t) => <span key={t} style={{ left: t * pxPerSec }}>{fmtClock(t)}</span>)}
        </div>
        {children}
        <div className="ve-head" style={{ left: x }} aria-hidden="true"><i /></div>
      </div>
    </div>
  );
}

/** Aba Efeitos → Transições / Filtros: marcar cenas, aplicar em lote e trocar cena a cena. */
function SceneEffects({ kind, scenes, current, marked, setMarked, locked, bulk, setBulk, applyMarked, change, select }: {
  kind: "transition" | "filter";
  scenes: StudioScene[];
  current: string;
  marked: Set<string>;
  setMarked: (fn: Set<string> | ((cur: Set<string>) => Set<string>)) => void;
  locked: boolean;
  bulk: string;
  setBulk: (v: string) => void;
  applyMarked: () => void;
  change: (id: string, v: string) => void;
  select: (i: number) => void;
}) {
  const isT = kind === "transition";
  const options: readonly string[] = isT ? SCENE_TRANSITIONS : SCENE_FILTERS;
  const label = (v: string) => (isT ? SCENE_TRANSITION_LABEL[v as SceneTransition] : SCENE_FILTER_LABEL[v as SceneFilter]);
  const valueOf = (s: StudioScene) => (isT ? s.transition ?? "fade" : s.filter ?? "none");
  const markedCount = scenes.filter((s) => marked.has(s.id)).length;
  return <>
    <div className="ve-row">
      <label className="ve-check"><input type="checkbox" checked={scenes.length > 0 && markedCount === scenes.length} onChange={(e) => setMarked(e.target.checked ? new Set(scenes.map((s) => s.id)) : new Set())} /> Marcar todas</label>
      <span className="ve-muted">{markedCount} de {scenes.length} cenas marcadas</span>
    </div>
    <div className="ve-row">
      <select className="ve-select" value={bulk} onChange={(e) => setBulk(e.target.value)} aria-label={isT ? "Transição para as marcadas" : "Filtro para as marcadas"}>
        {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
      </select>
      <button className="ve-btn" disabled={locked || !markedCount} onClick={applyMarked}><Icon name="refresh" /> Aplicar nas marcadas</button>
    </div>
    <p className="ve-muted">{isT ? "A transição é como a cena entra por cima da anterior. A primeira cena não tem transição." : "O filtro muda as cores da imagem ou do vídeo da cena. Cartões de texto não mudam."}</p>
    <ol className="ve-list">
      {scenes.map((s, i) => (
        <li key={s.id} className={`ve-item${s.id === current ? " on" : ""}`}>
          <input type="checkbox" aria-label={`Marcar cena ${sceneNo(i)}`} checked={marked.has(s.id)} onChange={(e) => setMarked((cur) => {
            const next = new Set(cur);
            if (e.target.checked) next.add(s.id); else next.delete(s.id);
            return next;
          })} />
          <button className="ve-item-main" onClick={() => select(i)}>
            <span>Cena {sceneNo(i)}</span>
            <b className="ve-accent">{label(valueOf(s))}</b>
          </button>
          <select className="ve-select sm" value={valueOf(s)} disabled={locked} aria-label={`${isT ? "Transição" : "Filtro"} da cena ${sceneNo(i)}`} onChange={(e) => change(s.id, e.target.value)}>
            {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
          </select>
        </li>
      ))}
    </ol>
  </>;
}

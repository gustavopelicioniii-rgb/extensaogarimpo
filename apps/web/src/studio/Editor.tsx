import { mixShares, projectDuration, voiceKey, type StudioProduction, type StudioProject, type StudioScene, type StudioStatus, type StudioVehicle, type TaskApi } from "@minerador/core";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ErrorBox, Loading, useTasks } from "../components";
import { Icon, type IconName } from "../Icon";
import { api, href, type Route } from "../lib";
import { NarrationStep } from "./NarrationStep";
import { ProductionProgress } from "./ProductionProgress";
import { RenderStep } from "./RenderStep";
import { ScenesStep } from "./ScenesStep";
import { ScriptStep } from "./ScriptStep";
import { KeyPill, MixBar, fmtClock, fmtLength, useProjectTask } from "./shared";

const PreviewStep = lazy(() => import("./PreviewStep").then((m) => ({ default: m.PreviewStep })));
const VideoEditor = lazy(() => import("./VideoEditor").then((m) => ({ default: m.VideoEditor })));

const STEPS: { id: StepId; label: string; icon: IconName }[] = [
  { id: "roteiro", label: "Roteiro", icon: "file" },
  { id: "cenas", label: "Cenas e mídia", icon: "image" },
  { id: "narracao", label: "Narração", icon: "mic" },
  { id: "previa", label: "Prévia", icon: "play" },
  { id: "render", label: "Gerar MP4", icon: "download" },
  { id: "editar", label: "Editar vídeo", icon: "screen" },
];
export type StepId = "roteiro" | "cenas" | "narracao" | "previa" | "render" | "editar";

type ProduceOptions = { clean?: boolean; replaceCards?: boolean; vehicle?: StudioVehicle | null };

const PRODUCTION_PHASE: Record<StudioProduction["phase"], string> = {
  scenes: "Preparação das cenas",
  media: "Seleção de mídia",
  voice: "Geração da narração",
  review: "Revisão do primeiro corte",
};

export type ProjectPatch = Partial<Pick<StudioProject, "title" | "script" | "settings" | "scenes">>;
export interface StepProps {
  project: StudioProject;
  status: StudioStatus;
  /** Muda o projeto na tela e agenda o salvamento. */
  update: (patch: ProjectPatch | ((current: StudioProject) => ProjectPatch)) => void;
  /** Uma tarefa está mexendo neste projeto: a edição das cenas fica travada. */
  locked: boolean;
  activeTask: TaskApi | null;
  runTask: (kind: "media" | "voice" | "keywords" | "script" | "render", body?: object) => Promise<boolean>;
  goTo: (step: StepId) => void;
}

export interface ProductionControls {
  startProduction: (options: ProduceOptions) => Promise<boolean>;
  productionStarting: boolean;
  productionResumable: boolean;
}

type SaveState = "saved" | "dirty" | "saving" | "error";

/** Projeto com salvamento automático: as mudanças vão juntas ao servidor 0,7 s depois da última edição. */
function useProject(id: number) {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<{ state: SaveState; error?: string }>({ state: "saved" });
  const current = useRef<StudioProject | null>(null);
  const pending = useRef<ProjectPatch>({});
  const timer = useRef<number | undefined>(undefined);

  const inFlight = useRef<Promise<boolean> | null>(null);
  const savingPatch = useRef<ProjectPatch>({});
  const loadRequest = useRef(0);
  const editsDuringLoad = useRef<ProjectPatch | null>(null);

  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    editsDuringLoad.current = { ...savingPatch.current, ...pending.current };
    try {
      const fresh = await api<StudioProject>(`/api/studio/projects/${id}`);
      if (request !== loadRequest.current) return false;
      const next = { ...fresh, ...editsDuringLoad.current };
      current.current = next;
      setProject(next);
      setError(null);
      return true;
    } catch (e) {
      if (request === loadRequest.current) setError((e as Error).message);
      return false;
    } finally {
      if (request === loadRequest.current) editsDuringLoad.current = null;
    }
  }, [id]);

  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (!Object.keys(pending.current).length) return Promise.resolve(true);

    async function savePending() {
      setSave({ state: "saving" });
      while (Object.keys(pending.current).length) {
        const body = pending.current;
        pending.current = {};
        savingPatch.current = body;
        try {
          await api(`/api/studio/projects/${id}`, { method: "PUT", body });
        } catch (e) {
          pending.current = { ...body, ...pending.current };
          setSave({ state: "error", error: (e as Error).message });
          return false;
        } finally {
          savingPatch.current = {};
        }
      }
      setSave({ state: "saved" });
      return true;
    }

    inFlight.current = savePending().finally(() => { inFlight.current = null; });
    return inFlight.current;
  }, [id]);

  const update = useCallback((patch: ProjectPatch | ((p: StudioProject) => ProjectPatch)) => {
    const base = current.current;
    if (!base) return;
    const changes = typeof patch === "function" ? patch(base) : patch;
    const next = { ...base, ...changes };
    current.current = next;
    setProject(next);
    const toSave = { ...changes };
    if (toSave.title !== undefined && !toSave.title.trim()) delete toSave.title;
    pending.current = { ...pending.current, ...toSave };
    if (editsDuringLoad.current) editsDuringLoad.current = { ...editsDuringLoad.current, ...toSave };
    setSave({ state: "dirty" });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  }, [flush]);

  useEffect(() => {
    void load();
  }, [load]);
  // Sair da tela salva o que faltava.
  useEffect(() => () => void flush(), [flush]);
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (inFlight.current || Object.keys(pending.current).length) {
        void flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [flush]);

  return { project, error, save, update, flush, load };
}

export function StudioEditor({ id, route, status }: { id: number; route: Route; status: StudioStatus }) {
  const { project, error, save, update, flush, load } = useProject(id);
  const { start, tasks } = useTasks();
  const { active, last, version } = useProjectTask(id);
  const [taskError, setTaskError] = useState("");
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [productionStarting, setProductionStarting] = useState(false);
  const startingProduction = useRef(false);
  const productionOrigin = useRef<{ hash: string } | null>(null);
  const [productionTaskId, setProductionTaskId] = useState<number | null>(null);
  const [productionSnapshot, setProductionSnapshot] = useState<{
    taskId: number;
    checkpoint: StudioProject["production"];
    scenes: StudioScene[];
  } | null>(null);
  const step = (STEPS.find((s) => s.id === route.params.get("etapa"))?.id ?? "roteiro") as StepId;
  const goTo = useCallback((next: StepId) => {
    window.location.hash = href(`/estudio/${id}`, { etapa: next === "roteiro" ? null : next });
  }, [id]);

  useEffect(() => {
    const onNavigate = (event: HashChangeEvent) => {
      if (productionOrigin.current && new URL(event.newURL).hash !== productionOrigin.current.hash) {
        productionOrigin.current = null;
      }
    };
    window.addEventListener("hashchange", onNavigate);
    return () => {
      productionOrigin.current = null;
      window.removeEventListener("hashchange", onNavigate);
    };
  }, []);

  const activeProductionId = active?.kind === "studio-produce" ? active.id : null;
  const runningProductionId = active?.status === "running" ? activeProductionId : null;
  useEffect(() => {
    if (runningProductionId === null) return;
    let alive = true;
    let timer: number | undefined;
    async function refreshProduction(taskId: number) {
      try {
        const fresh = await api<StudioProject>(`/api/studio/projects/${id}`);
        if (alive) setProductionSnapshot({ taskId, checkpoint: fresh.production, scenes: fresh.scenes });
      } catch {
        // O banner continua mostrando o andamento da tarefa.
      }
      if (alive) timer = window.setTimeout(() => void refreshProduction(taskId), 1500);
    }
    void refreshProduction(runningProductionId);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [runningProductionId, id]);

  const ownedTask = tasks.find((task) => task.id === productionTaskId);
  const finishedProductionId = ownedTask?.status === "done" || ownedTask?.status === "error" ? ownedTask.id : null;
  const finishedProductionStatus = finishedProductionId === null ? null : ownedTask?.status;
  const seenVersion = useRef(version);
  const seenProduction = useRef<number | null>(null);
  const previewOrigin = useRef<typeof productionOrigin.current>(null);
  // Recarrega os artefatos antes de abrir a prévia de uma produção iniciada aqui.
  useEffect(() => {
    const finishedHere = finishedProductionId !== null && finishedProductionId !== seenProduction.current;
    if (version === seenVersion.current && !finishedHere) return;
    seenVersion.current = version;
    if (finishedHere) {
      seenProduction.current = finishedProductionId;
      previewOrigin.current = finishedProductionStatus === "done" ? productionOrigin.current : null;
    }
    const origin = previewOrigin.current;
    void flush().then(load).then((loaded) => {
      if (!loaded || !origin || previewOrigin.current !== origin) return;
      previewOrigin.current = null;
      if (productionOrigin.current === origin && window.location.hash === origin.hash) {
        productionOrigin.current = null;
        goTo("previa");
      }
    });
  }, [version, finishedProductionId, finishedProductionStatus, flush, load, goTo]);

  const runTask = useCallback<StepProps["runTask"]>(async (kind, body) => {
    setTaskError("");
    if (!await flush()) {
      setTaskError("Salve as alterações antes de iniciar a tarefa.");
      return false;
    }
    if (startingProduction.current) return false;
    try {
      await start({ path: `/api/studio/projects/${id}/tasks/${kind}`, body: body ?? {} });
      return true;
    } catch (e) {
      setTaskError((e as Error).message);
      return false;
    }
  }, [flush, id, start]);

  const startProduction = useCallback(async (body: ProduceOptions) => {
    if (active || startingProduction.current) return false;
    startingProduction.current = true;
    setProductionStarting(true);
    setTaskError("");
    const origin = { hash: window.location.hash };
    productionOrigin.current = origin;
    try {
      if (!await flush()) {
        setTaskError("Salve as alterações antes de produzir o vídeo. Clique no botão de produção para tentar salvar de novo.");
        return false;
      }
      const task = await start({ path: `/api/studio/projects/${id}/tasks/produce`, body });
      if (task) setProductionTaskId(task.id);
      return Boolean(task);
    } catch (e) {
      setTaskError((e as Error).message);
      return false;
    } finally {
      startingProduction.current = false;
      setProductionStarting(false);
    }
  }, [active, flush, id, start]);

  if (error) return <ErrorBox error={error} />;
  if (!project) return <Loading />;

  const total = projectDuration(project.scenes);
  const production = project.production;
  const productionLocked = productionStarting || activeProductionId !== null;
  const productionResumable = !active && (production?.status === "running" || production?.status === "failed");
  const snapshot = productionSnapshot?.taskId === runningProductionId ? productionSnapshot : null;
  const checkpoint = snapshot?.checkpoint;
  const phase = checkpoint?.status === "running" || (checkpoint?.status === "ready" && active?.progress === 1)
    ? checkpoint.phase
    : null;
  const failed = last && last.status === "error" && last.id !== dismissed
    && !(last.kind === "studio-produce" && productionResumable) ? last : null;
  const props: StepProps = { project, status, update, locked: Boolean(active) || productionStarting, activeTask: active, runTask, goTo };

  return (
    <div className="est est-editor">
      <header className="est-head">
        <a className="btn ghost sm" href={href("/estudio")}><Icon name="back" /> Projetos</a>
        <input
          className="est-title"
          value={project.title}
          maxLength={150}
          aria-label="Título do vídeo"
          disabled={productionLocked}
          onChange={(e) => update({ title: e.target.value })}
        />
        <div className="est-head-meta">
          <span className="pill">{project.settings.format}</span>
          <span className="pill num">{fmtClock(total)}</span>
          <span className={`est-save ${save.state}`} role="status">
            {save.state === "saved" ? "Salvo" : save.state === "saving" ? "Salvando…" : save.state === "dirty" ? "Alterado" : "Erro ao salvar"}
          </span>
        </div>
      </header>
      {project.settings.researchBrief && <details className="panel pad"><summary>Briefing e evidências da biblioteca</summary><p style={{whiteSpace:"pre-wrap"}}>{project.settings.researchBrief}</p></details>}
      {save.state === "error" && <ErrorBox error={`${save.error ?? "Não foi possível salvar"}. Suas mudanças continuam na tela; tente de novo.`} />}

      <nav className="est-steps" aria-label="Etapas do vídeo">
        {STEPS.map((s, i) => (
          <a key={s.id} href={href(`/estudio/${id}`, { etapa: s.id === "roteiro" ? null : s.id })} className={step === s.id ? "on" : ""} aria-current={step === s.id ? "step" : undefined}>
            <b>{i + 1}</b>
            <Icon name={s.icon} />
            <span>{s.label}</span>
          </a>
        ))}
      </nav>

      {active && <TaskBanner key={active.id} task={active} projectId={id} productionPhase={phase} productionScenes={snapshot?.scenes ?? []} />}
      {productionResumable && production && !productionStarting && (
        <section className="panel est-task est-production-resume" aria-label="Produção automática">
          <div className="est-task-body" role="status">
            <b>{production.status === "failed" ? "Produção aguardando retomada" : "Produção interrompida"}</b>
            <span>Etapa: {PRODUCTION_PHASE[production.phase]}</span>
            {production.error && <span>{production.error}</span>}
          </div>
          {step !== "roteiro" && <button className="btn sm" onClick={() => goTo("roteiro")}>Retomar no roteiro</button>}
        </section>
      )}
      {taskError && <ErrorBox error={taskError} />}
      {failed && !active && (
        <div className="error-box est-failed">
          <span><b>{failed.label}</b>: {failed.error}</span>
          <button className="btn ghost sm" onClick={() => setDismissed(failed.id)} aria-label="Dispensar aviso"><Icon name="close" /></button>
        </div>
      )}

      {step === "editar" ? (
        <Suspense fallback={<Loading h={320} />}>
          <VideoEditor {...props} />
        </Suspense>
      ) : (
      <div className="est-body">
        <div className="est-main">
          {step === "roteiro" && <ScriptStep {...props} {...{ startProduction, productionStarting, productionResumable }} />}
          {step === "cenas" && <ScenesStep {...props} />}
          {step === "narracao" && <NarrationStep {...props} />}
          {step === "previa" && (
            <Suspense fallback={<Loading h={320} />}>
              <PreviewStep {...props} />
            </Suspense>
          )}
          {step === "render" && <RenderStep {...props} />}
        </div>
        <Summary project={project} status={status} />
      </div>
      )}
    </div>
  );
}

function TaskBanner({ task, projectId, productionPhase, productionScenes }: {
  task: TaskApi;
  projectId: number;
  productionPhase: StudioProduction["phase"] | null;
  productionScenes: StudioScene[];
}) {
  const [pausing, setPausing] = useState(false);
  const [pauseError, setPauseError] = useState("");
  const pct = typeof task.progress === "number" ? Math.round(task.progress * 100) : null;
  const lastLine = task.log[task.log.length - 1];
  return (
    <section className="panel est-task-panel" aria-label="Andamento da tarefa">
      <div className="est-task">
        <span className="spin" aria-hidden="true" />
        <div className="est-task-body">
          <div className="est-task-status" role="status">
            <b>{task.status === "queued" ? "Na fila: " : ""}{task.label.split(" · ")[0]}</b>
            {lastLine && <span className="muted">{lastLine.trim()}</span>}
          </div>
          {pauseError && <span role="alert">{pauseError}</span>}
          {pct !== null && (
            <div className="task-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Andamento">
              <i style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        {pct !== null && <b className="num">{pct}%</b>}
        {task.kind === "studio-produce" && task.status === "running" && (
          <button className="btn sm" disabled={pausing} onClick={async () => {
            setPausing(true);
            setPauseError("");
            try {
              const { ok } = await api<{ ok: boolean }>(`/api/studio/projects/${projectId}/cancel`, { method: "POST" });
              if (!ok) {
                setPauseError("Não foi possível pausar agora. Confira o andamento e tente novamente.");
                setPausing(false);
              }
            } catch (e) {
              setPauseError((e as Error).message);
              setPausing(false);
            }
          }}><Icon name="stop" /> {pausing ? "Pausando…" : "Pausar"}</button>
        )}
        {task.kind === "studio-render" && (
          <button className="btn sm" onClick={() => void api(`/api/studio/projects/${projectId}/cancel`, { method: "POST" })}>
            <Icon name="stop" /> Cancelar
          </button>
        )}
      </div>
      {task.kind === "studio-produce" && <ProductionProgress phase={productionPhase} scenes={productionScenes} />}
    </section>
  );
}

function Summary({ project, status }: { project: StudioProject; status: StudioStatus }) {
  const total = projectDuration(project.scenes);
  const needMedia = project.scenes.filter((s) => s.kind !== "card");
  const withMedia = needMedia.filter((s) => s.media).length;
  const narration = project.settings.narration;
  const voiced = project.scenes.filter((s) => !s.text.trim() || (s.audio && s.audio.key === voiceKey(s.text, narration, status.ttsModel))).length;
  return (
    <aside className="panel pad est-summary" aria-label="Resumo do vídeo">
      <h2>Resumo</h2>
      <dl>
        <div><dt>Duração</dt><dd className="num">{project.scenes.length ? fmtLength(total) : "—"}</dd></div>
        <div><dt>Cenas</dt><dd className="num">{project.scenes.length || "—"}</dd></div>
        <div><dt>Mídia</dt><dd>{needMedia.length ? `${withMedia} de ${needMedia.length}` : project.scenes.length ? "só cartões" : "—"}</dd></div>
        <div>
          <dt>Narração</dt>
          <dd>{narration.mode === "none" ? "sem narração" : narration.mode === "upload" ? (narration.upload ? "áudio enviado" : "falta enviar") : project.scenes.length ? `${voiced} de ${project.scenes.length} com voz` : "voz por IA"}</dd>
        </div>
        <div><dt>MP4</dt><dd>{project.render ? `pronto (${project.render.quality})` : "ainda não gerado"}</dd></div>
      </dl>
      <div className="est-summary-mix">
        <span className="muted">Mistura escolhida</span>
        <MixBar mix={project.settings.mix} label="Mistura escolhida" compact />
        <span className="muted">Mistura nas cenas</span>
        <MixBar mix={mixShares(project.scenes)} label="Mistura real nas cenas" compact />
      </div>
      <div className="est-keys-line">
        <KeyPill on={status.keys.pexels} label="Pexels" />
        <KeyPill on={status.keys.pixabay} label="Pixabay" />
        <KeyPill on={status.keys.openai} label="Voz" />
        <KeyPill on={status.keys.claude} label="IA de texto" />
      </div>
    </aside>
  );
}

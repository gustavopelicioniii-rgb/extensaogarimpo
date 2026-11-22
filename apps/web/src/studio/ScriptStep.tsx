import { cleanScript, distributeReferences, estimateSeconds, scenesFromScript, studioStyleDefaults, wordCount } from "@minerador/core";
import { useMemo, useState } from "react";
import { ErrorBox } from "../components";
import { Icon } from "../Icon";
import { api, useApi } from "../lib";
import type { ProductionControls, StepProps } from "./Editor";
import { ReferencesPanel } from "./References";
import { fmtLength } from "./shared";
import { StyleEditPanel } from "./StylePicker";

const SCENE_SIZES = [3, 4, 5, 6, 8, 10, 12];

export function ScriptStep({
  project, status, update, locked, activeTask, runTask, goTo, startProduction, productionStarting, productionResumable,
}: StepProps & ProductionControls) {
  const [clean, setClean] = useState(true);
  const [error, setError] = useState("");
  const [replaceCards, setReplaceCards] = useState(false);
  const [readingScript, setReadingScript] = useState(false);
  const [vehicleDraft, setVehicleDraft] = useState<{ model: string; year: string } | null>(null);
  const [checkedVehicle, setCheckedVehicle] = useState(false);
  const savedVehicle = project.production?.vehicle;
  const vehicle = vehicleDraft ?? { model: savedVehicle?.model ?? "", year: savedVehicle ? String(savedVehicle.year) : "" };
  const model = vehicle.model.trim();
  const year = Number(vehicle.year);
  const hasVehicle = Boolean(model || vehicle.year);
  const invalidModel = hasVehicle && (model.length < 2 || !/[\p{L}\p{N}]/u.test(model));
  const invalidYear = hasVehicle && (!/^[0-9]{4}$/.test(vehicle.year) || year < 1886 || year > 2099);
  const vehicleError = checkedVehicle && (invalidModel || invalidYear);
  const productionLocked = productionStarting || activeTask?.kind === "studio-produce";
  const { settings } = project;
  const style = settings.style ?? "classic";
  const sceneSizes = SCENE_SIZES.includes(settings.sceneSec)
    ? SCENE_SIZES
    : [...SCENE_SIZES, settings.sceneSec].sort((a, b) => a - b);
  const spoken = useMemo(() => (clean ? cleanScript(project.script) : project.script.trim()), [clean, project.script]);
  const seconds = estimateSeconds(spoken, settings.narration.speed);
  const removed = clean && spoken.length < project.script.trim().length;

  return (
    <div className="est-stack">
      {settings.referenceVideo&&<p className="est-hint">Referência do projeto: <a href={`https://www.youtube.com/watch?v=${settings.referenceVideo}`} target="_blank" rel="noreferrer">abrir vídeo original</a>. Use seu próprio roteiro e materiais licenciados.</p>}
      <section className="panel pad">
        <div className="est-section-head">
          <h2><Icon name="file" /> Roteiro</h2>
          <label className={`btn sm est-file${productionLocked || readingScript ? " disabled" : ""}`}>
            <Icon name="upload" /> Abrir .txt ou .md
            <input
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              disabled={productionLocked || readingScript}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 400_000) return setError("O arquivo passa de 400 KB.");
                if (project.script.trim() && !window.confirm("Trocar o roteiro atual pelo texto do arquivo?")) return;
                setReadingScript(true);
                try {
                  update({ script: (await file.text()).replace(/\r\n?/g, "\n") });
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setReadingScript(false);
                }
              }}
            />
          </label>
        </div>
        <p className="muted">Cole o texto que será narrado. Parágrafos separados por uma linha em branco viram blocos; cada frase longa vira uma cena.</p>
        <textarea
          className="input est-script"
          value={project.script}
          disabled={productionLocked}
          onChange={(e) => update({ script: e.target.value })}
          maxLength={200_000}
          placeholder={"Gancho forte nos primeiros segundos.\n\nPrimeiro bloco do vídeo…\n\nSegundo bloco…"}
          aria-label="Texto do roteiro"
        />
        <div className="est-script-foot">
          <span className="num">{wordCount(spoken)} palavras · cerca de {fmtLength(seconds)} de narração</span>
          <label className="est-check">
            <input type="checkbox" checked={clean} disabled={productionLocked} onChange={(e) => setClean(e.target.checked)} />
            Ignorar notas de edição (títulos, linhas com &gt;, [colchetes], `marcações`)
          </label>
        </div>
        {removed && (
          <details className="est-details">
            <summary>Ver só o que será narrado</summary>
            <pre className="est-spoken">{spoken || "Nada para narrar: confira o texto."}</pre>
          </details>
        )}
      </section>

      <StyleEditPanel value={style} disabled={locked} onChange={(id) => {
        update((p) => ({ settings: { ...p.settings, ...studioStyleDefaults(id, p.settings.format), style: id } }));
      }} />

      {project.production !== undefined && (
        <section className="panel pad">
          <h2><Icon name="wand" /> Produção automática</h2>
          <p className="muted">Prepare um primeiro corte com cenas, mídia e narração. As cenas que você já salvou serão aproveitadas.</p>
          <form
            className="est-produce-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (locked || readingScript || !spoken.trim()) return;
              setCheckedVehicle(true);
              if (invalidModel || invalidYear) {
                const field = e.currentTarget.elements.namedItem(invalidModel ? "model" : "year");
                if (field instanceof HTMLInputElement) field.focus();
                return;
              }
              const vehicleOption = vehicleDraft ? { vehicle: hasVehicle ? { model, year } : null } : {};
              void startProduction({ clean, replaceCards, ...vehicleOption });
            }}
          >
            <fieldset className="est-vehicle" disabled={locked} aria-describedby="est-vehicle-hint">
              <legend>Modelo e ano do veículo <span className="muted">(opcional)</span></legend>
              <p id="est-vehicle-hint" className="est-hint">Preencha os dois campos para priorizar o veículo na busca de mídia.</p>
              <div className="est-field-row">
                <label className="est-field">Modelo
                  <input className="input" name="model" value={vehicle.model} maxLength={70} placeholder="Ex.: Ford Mustang"
                    onChange={(e) => setVehicleDraft({ ...vehicle, model: e.target.value })}
                    aria-invalid={checkedVehicle && invalidModel} aria-describedby={vehicleError ? "est-vehicle-error" : undefined} />
                </label>
                <label className="est-field">Ano
                  <input className="input" name="year" value={vehicle.year} inputMode="numeric" maxLength={4} placeholder="Ex.: 1967"
                    onChange={(e) => setVehicleDraft({ ...vehicle, year: e.target.value })}
                    aria-invalid={checkedVehicle && invalidYear} aria-describedby={vehicleError ? "est-vehicle-error" : undefined} />
                </label>
              </div>
            </fieldset>
            {vehicleError && <p id="est-vehicle-error" className="est-warn" role="alert">
              {invalidModel ? "Informe um modelo com pelo menos dois caracteres." : "Informe um ano entre 1886 e 2099."}
            </p>}
            <div className="est-inline">
              <button className="btn primary" disabled={locked || readingScript || !spoken.trim()}>
                <Icon name="wand" />
                {productionStarting ? "Iniciando produção…" : activeTask?.kind === "studio-produce" ? "Produzindo vídeo…" : productionResumable ? "Retomar produção" : "Produzir vídeo"}
              </button>
            </div>
          </form>
        </section>
      )}

      <ReferencesPanel project={project} update={update} locked={locked} replaceCards={replaceCards} setReplaceCards={setReplaceCards} />

      <section className="panel pad">
        <h2><Icon name="grid" /> Dividir em cenas</h2>
        <p className="muted">Cada cena recebe um tipo pela sua mistura ({settings.mix.video}% vídeo, {settings.mix.image}% imagem, {settings.mix.card}% cartão), palavras de busca e uma frase curta para os cartões.</p>
        <div className="est-inline">
          <label className="est-field">Duração de cada cena
            <select className="select" value={settings.sceneSec} disabled={productionLocked} onChange={(e) => update((p) => ({ settings: { ...p.settings, sceneSec: Number(e.target.value) } }))}>
              {sceneSizes.map((s) => <option key={s} value={s}>cerca de {s} s</option>)}
            </select>
          </label>
          <button
            className={project.production === undefined ? "btn primary" : "btn"}
            disabled={locked || !spoken.trim()}
            onClick={() => {
              if (project.scenes.length && !window.confirm(`Refazer as ${project.scenes.length} cenas? A mídia e a voz escolhidas para elas se perdem.`)) return;
              const split = scenesFromScript(spoken, settings);
              if (!split.length) return setError("Não encontrei frases para narrar.");
              const { scenes } = distributeReferences(split, settings.references, settings.language, { replaceCards: replaceCards || settings.mix.card === 100 });
              update({ scenes });
              goTo("cenas");
            }}
          >
            Dividir em cenas <Icon name="arrow" />
          </button>
        </div>
        {settings.references.length > 0 && <p className="est-hint">As {settings.references.length} referências entram nas cenas assim que você dividir.</p>}
        {project.scenes.length > 0 && <p className="est-hint">Este projeto já tem {project.scenes.length} cenas. Dividir de novo substitui todas.</p>}
        {error && <ErrorBox error={error} />}
      </section>

      <AiWriter enabled={status.keys.claude} locked={locked} hasScript={Boolean(project.script.trim())} runTask={runTask} />
    </div>
  );
}

function AiWriter({ enabled, locked, hasScript, runTask }: { enabled: boolean; locked: boolean; hasScript: boolean; runTask: StepProps["runTask"] }) {
  const [topic, setTopic] = useState("");
  const [minutes, setMinutes] = useState(8);
  const [notes, setNotes] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const { data: transcripts } = useApi<{ items: { videoId: string; title: string; chars: number }[] }>(enabled ? "/api/studio/transcripts" : null);
  return (
    <details className="panel pad est-ai">
      <summary><Icon name="sparkle" /> Escrever o roteiro com IA</summary>
      {!enabled && <p className="muted">Precisa de <code>OPENROUTER_API_KEY</code> no <code>.env</code>.</p>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (hasScript && !window.confirm("O roteiro atual será substituído pelo texto da IA. Continuar?")) return;
          setError("");
          let text: string | undefined;
          if (reference) {
            try {
              const data = await api<{ transcript: { text: string } | null }>(`/api/production/transcript/${reference}`);
              text = data.transcript?.text;
            } catch (err) {
              return setError((err as Error).message);
            }
          }
          await runTask("script", { topic, minutes, notes: notes || undefined, reference: text?.slice(0, 60_000) });
        }}
      >
        <label className="est-field">Tema ou título
          <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} placeholder="Ex.: 10 erros que todo jogador comete na primeira hora de GTA 6" required disabled={!enabled} />
        </label>
        <div className="est-field-row">
          <label className="est-field">Duração
            <select className="select" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} disabled={!enabled}>
              {[1, 3, 5, 8, 10, 12, 15, 20].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
          <label className="est-field">Referência (opcional)
            <select className="select" value={reference} onChange={(e) => setReference(e.target.value)} disabled={!enabled}>
              <option value="">Sem referência</option>
              {transcripts?.items.map((t) => <option key={t.videoId} value={t.videoId}>{t.title.slice(0, 80)}</option>)}
            </select>
          </label>
        </div>
        <label className="est-field">Pedidos para o roteiro (opcional)
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Ex.: tom animado, citar a fonte de cada fato, fechar pedindo comentário" disabled={!enabled} />
        </label>
        <p className="est-hint">A referência vem das transcrições salvas em Produzir → Transcrição. A IA usa só para entender o assunto e a estrutura: o texto sai com frases e ângulo próprios.</p>
        {error && <ErrorBox error={error} />}
        <button className="btn" disabled={!enabled || locked || topic.trim().length < 3}><Icon name="sparkle" /> Escrever roteiro</button>
      </form>
    </details>
  );
}

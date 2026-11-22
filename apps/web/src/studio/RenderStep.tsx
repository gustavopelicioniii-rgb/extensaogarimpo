import { creditsText, voiceKey, type StudioQuality, type StudioStatus } from "@minerador/core";
import { useState } from "react";
import { ErrorBox } from "../components";
import { Icon } from "../Icon";
import { api, fmtDateTime } from "../lib";
import type { StepProps } from "./Editor";
import { fileUrl, fmtBytes, fmtLength } from "./shared";

const slug = (title: string) => title.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60) || "video";

export function RenderStep({ project, status, locked, activeTask, runTask, goTo }: StepProps) {
  const { settings, scenes } = project;
  const [quality, setQuality] = useState<StudioQuality>(settings.quality);
  const [captions, setCaptions] = useState(settings.captions);
  const [aiLabel, setAiLabel] = useState(settings.aiLabel);
  const [copied, setCopied] = useState(false);
  const [storage, setStorage] = useState<StudioStatus["storage"]>(status.storage);
  const [cleanMsg, setCleanMsg] = useState("");
  const [error, setError] = useState("");

  const narration = settings.narration;
  const staleVoice = narration.mode === "tts" ? scenes.filter((s) => s.text.trim() && !(s.audio && s.audio.key === voiceKey(s.text, narration, status.ttsModel))).length : 0;
  const noMedia = scenes.filter((s) => s.kind !== "card" && !s.media).length;
  const checks = [
    { ok: scenes.length > 0, text: scenes.length ? `${scenes.length} cenas` : "Divida o roteiro em cenas", step: "roteiro" as const },
    { ok: noMedia === 0, warn: true, text: noMedia ? `${noMedia} cena(s) sem mídia saem como cartão de texto` : "Todas as cenas têm mídia", step: "cenas" as const },
    narration.mode === "tts"
      ? { ok: staleVoice === 0, text: staleVoice ? `Falta gerar a voz de ${staleVoice} cena(s)` : "Narração por IA pronta", step: "narracao" as const }
      : narration.mode === "upload"
        ? { ok: Boolean(narration.upload), text: narration.upload ? "Áudio da narração enviado" : "Envie o áudio da narração", step: "narracao" as const }
        : { ok: true, text: "Sem narração", step: "narracao" as const },
  ];
  const blocked = checks.some((c) => !c.ok && !c.warn);
  const rendering = activeTask?.kind === "studio-render";
  const credits = project.render?.credits || creditsText(project);

  return (
    <div className="est-stack">
      <section className="panel pad">
        <h2><Icon name="download" /> Gerar o MP4</h2>
        <ul className="est-checks">
          {checks.map((c) => (
            <li key={c.text} className={c.ok ? "ok" : c.warn ? "warn" : "bad"}>
              <Icon name={c.ok ? "check" : c.warn ? "alert" : "close"} />
              <span>{c.text}</span>
              {!c.ok && <button className="btn ghost sm" onClick={() => goTo(c.step)}>Resolver</button>}
            </li>
          ))}
        </ul>
        <div className="est-field-row">
          <div className="est-field">
            <span>Qualidade</span>
            <div className="seg" role="group" aria-label="Qualidade">
              {(["1080p", "720p"] as const).map((q) => (
                <button key={q} type="button" className={quality === q ? "on" : ""} aria-pressed={quality === q} onClick={() => setQuality(q)}>{q}{q === "720p" ? " (mais rápido)" : ""}</button>
              ))}
            </div>
          </div>
          <label className="est-check">
            <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} />
            Legendas na tela
          </label>
          {narration.mode === "tts" && (
            <label className="est-check">
              <input type="checkbox" checked={aiLabel} onChange={(e) => setAiLabel(e.target.checked)} />
              Aviso “Voz gerada por IA”
            </label>
          )}
        </div>
        <div className="est-inline">
          <button className="btn primary" disabled={locked || blocked} onClick={() => void runTask("render", { quality, captions, aiLabel })}>
            <Icon name="film" /> {rendering ? "Renderizando…" : project.render ? "Gerar de novo" : "Renderizar MP4"}
          </button>
          <span className="est-hint">Roda no seu computador. Um vídeo de 10 min leva de 10 a 30 min; dá para usar o resto do Garimpo enquanto isso.</span>
        </div>
      </section>

      {project.render && (
        <section className="panel pad est-done">
          <div className="est-section-head">
            <h2><Icon name="play" /> Vídeo pronto</h2>
            <span className="muted">{fmtDateTime(project.render.at)} · {project.render.quality} · {fmtLength(project.render.durationSec)} · {fmtBytes(project.render.sizeBytes)}</span>
          </div>
          <video className={`est-final${settings.format === "9:16" ? " vertical" : ""}`} controls preload="metadata" src={fileUrl("renders", project.render.file)} />
          <div className="est-inline">
            <a className="btn primary" href={`${fileUrl("renders", project.render.file)}?download=${slug(project.title)}.mp4`}><Icon name="download" /> Baixar MP4</a>
            <button className="btn" onClick={() => goTo("editar")}><Icon name="screen" /> Editar o vídeo</button>
          </div>
          {credits ? (
            <>
              <label className="est-field">Créditos para a descrição
                <textarea className="input est-credits" readOnly value={credits} rows={Math.min(10, credits.split("\n").length + 1)} />
              </label>
              <button
                className="btn sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(credits);
                    setCopied(true);
                  } catch {
                    setError("Não consegui copiar; selecione o texto e copie.");
                  }
                }}
              >
                {copied ? "Copiado" : "Copiar créditos"}
              </button>
            </>
          ) : (
            <p className="muted">Sem créditos a citar: este vídeo usa só cartões de texto e arquivos seus.</p>
          )}
          <p className="est-hint">Inclua os créditos de fonte, autor e licença ao publicar.</p>
        </section>
      )}

      <section className="panel pad">
        <h2>Espaço em disco</h2>
        <p className="muted">
          O Estúdio guarda a mídia baixada, as vozes e o último MP4 de cada projeto em <code>.data/studio</code>
          {storage ? <> (agora: <b className="num">{fmtBytes(storage.bytes)}</b> em {storage.files} arquivos)</> : null}. Para usar outro disco, defina <code>STUDIO_DIR</code> no <code>.env</code>.
        </p>
        <button
          className="btn sm"
          disabled={locked}
          onClick={async () => {
            try {
              const r = await api<{ removed: number; bytes: number; storage: StudioStatus["storage"] }>("/api/studio/cleanup", { method: "POST" });
              setStorage(r.storage);
              setCleanMsg(r.removed ? `${r.removed} arquivo(s) apagados · ${fmtBytes(r.bytes)} liberados.` : "Nada para limpar.");
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          <Icon name="trash" /> Apagar arquivos que nenhum projeto usa
        </button>
        {cleanMsg && <p role="status">{cleanMsg}</p>}
      </section>
      {error && <ErrorBox error={error} />}
    </div>
  );
}

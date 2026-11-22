import { alignToAudio, LOCAL_VOICES, projectDuration, STUDIO_LANGUAGES, voiceKey, type LocalVoiceId, type NarrationMode, type StudioLanguage, type StudioNarration, type TtsVoice } from "@minerador/core";
import { useState } from "react";
import { ErrorBox } from "../components";
import { Icon } from "../Icon";
import { api } from "../lib";
import type { StepProps } from "./Editor";
import { fileUrl, fmtClock, fmtLength, probeAudio, uploadFile } from "./shared";

const LANGUAGE_NAME: Record<StudioLanguage, string> = { "pt-BR": "Português", "en-US": "Inglês", "es-ES": "Espanhol" };

const MODES: { id: NarrationMode; label: string; hint: string }[] = [
  { id: "tts", label: "Voz por IA", hint: "Grátis no seu PC ou pela OpenAI; a duração de cada cena segue a fala." },
  { id: "upload", label: "Meu áudio", hint: "Envie a narração gravada; as cenas se dividem pelo tempo do áudio." },
  { id: "none", label: "Sem narração", hint: "Só imagens, texto e trilha; você define a duração de cada cena." },
];

export function NarrationStep({ project, status, update, locked, runTask }: StepProps) {
  const { narration } = project.settings;
  const [error, setError] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const setNarration = (patch: Partial<StudioNarration>) => update((p) => ({ settings: { ...p.settings, narration: { ...p.settings.narration, ...patch } } }));
  const [sample, setSample] = useState<string | null>(null);
  const [sampling, setSampling] = useState(false);
  const free = narration.engine === "piper";
  const localVoice = LOCAL_VOICES.find((v) => v.id === narration.localVoice);
  const canGenerate = free ? status.localTts.python || status.localTts.ready : status.keys.openai;
  const voiced = project.scenes.filter((s) => !s.text.trim() || (s.audio && s.audio.key === voiceKey(s.text, narration, status.ttsModel)));
  const total = projectDuration(project.scenes);

  const sendAudio = async (file: File, target: "narration" | "music") => {
    setError("");
    try {
      const durationSec = await probeAudio(file);
      setSending(target);
      const sent = await uploadFile(file, "audio");
      if (target === "narration") setNarration({ upload: { file: sent.file, name: file.name.slice(0, 200), durationSec } });
      else update((p) => ({ settings: { ...p.settings, music: { file: sent.file, name: file.name.slice(0, 200), volume: p.settings.music?.volume ?? 0.15 } } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(null);
    }
  };

  return (
    <div className="est-stack">
      <section className="panel pad">
        <h2><Icon name="mic" /> Narração</h2>
        <div className="est-modes" role="radiogroup" aria-label="Tipo de narração">
          {MODES.map((m) => (
            <label key={m.id} className={`est-mode${narration.mode === m.id ? " on" : ""}`}>
              <input type="radio" name="narration" checked={narration.mode === m.id} disabled={locked} onChange={() => setNarration({ mode: m.id })} />
              <b>{m.label}</b>
              <span className="muted">{m.hint}</span>
            </label>
          ))}
        </div>
      </section>

      {narration.mode === "tts" && (
        <section className="panel pad">
          <div className="est-section-head">
            <h2>Voz por IA</h2>
            <div className="seg" role="group" aria-label="Motor da voz">
              <button type="button" className={free ? "on" : ""} aria-pressed={free} disabled={locked} onClick={() => setNarration({ engine: "piper" })}>Grátis no seu PC</button>
              <button type="button" className={!free ? "on" : ""} aria-pressed={!free} disabled={locked} onClick={() => setNarration({ engine: "openai" })}>OpenAI (paga)</button>
            </div>
          </div>
          {free ? (
            <>
              {!status.localTts.python && !status.localTts.ready && (
                <p className="est-warn">A voz grátis precisa do Python 3.9 ou mais novo. Instale em <a href="https://www.python.org/downloads/" target="_blank" rel="noreferrer">python.org</a> (marque “Add python.exe to PATH”) e reinicie o Garimpo.</p>
              )}
              {status.localTts.python && !status.localTts.ready && (
                <p className="est-hint">Na primeira vez o Garimpo instala o Piper (cerca de 170 MB) e baixa a voz (cerca de 63 MB). Depois tudo roda sem internet e sem custo.</p>
              )}
              <div className="est-field-row">
                <label className="est-field">Voz
                  <select className="select" value={narration.localVoice} disabled={locked} onChange={(e) => setNarration({ localVoice: e.target.value as LocalVoiceId })}>
                    {STUDIO_LANGUAGES.map((lang) => (
                      <optgroup key={lang} label={LANGUAGE_NAME[lang]}>
                        {LOCAL_VOICES.filter((v) => v.language === lang).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="est-field">Velocidade: <b className="num">{narration.speed.toFixed(2).replace(".", ",")}×</b>
                  <input type="range" min={0.75} max={1.5} step={0.05} value={narration.speed} disabled={locked} onChange={(e) => setNarration({ speed: Number(e.target.value) })} />
                </label>
              </div>
              {localVoice && localVoice.language !== project.settings.language && <p className="est-warn">Esta voz é em {LANGUAGE_NAME[localVoice.language].toLowerCase()} e o vídeo está em {LANGUAGE_NAME[project.settings.language].toLowerCase()}.</p>}
              <div className="est-inline">
                {status.localTts.ready ? (
                  <button className="btn sm" disabled={sampling} onClick={async () => {
                    setError("");
                    setSampling(true);
                    try {
                      const r = await api<{ file: string }>("/api/studio/voice-sample", { method: "POST", body: { voice: narration.localVoice } });
                      setSample(`${fileUrl("voice", r.file)}?v=${Date.now()}`);
                    } catch (err) {
                      setError((err as Error).message);
                    } finally {
                      setSampling(false);
                    }
                  }}>
                    <Icon name="play" /> {sampling ? "Gerando amostra…" : "Ouvir amostra"}
                  </button>
                ) : (
                  <button className="btn sm" disabled={locked || !status.localTts.python} onClick={() => void runTask("voice", { setup: true })}>
                    <Icon name="download" /> Preparar voz grátis
                  </button>
                )}
                {sample && <audio controls autoPlay src={sample} aria-label="Amostra da voz" />}
              </div>
              {localVoice?.credit && <p className="est-hint">Licença da voz: {localVoice.credit} O crédito entra automaticamente na descrição.</p>}
            </>
          ) : (
            <>
              {!status.keys.openai && <p className="est-warn">Precisa de <code>OPENAI_API_KEY</code> no <code>.env</code> (e reiniciar o Garimpo). A voz é paga por uso na sua conta da OpenAI.</p>}
              <div className="est-field-row">
                <label className="est-field">Voz ({status.ttsModel})
                  <select className="select" value={narration.voice} disabled={locked} onChange={(e) => setNarration({ voice: e.target.value as TtsVoice })}>
                    {status.voices.map((v) => <option key={v} value={v}>{v}{v === "marin" || v === "cedar" ? " (recomendada)" : ""}</option>)}
                  </select>
                </label>
                <label className="est-field">Velocidade: <b className="num">{narration.speed.toFixed(2).replace(".", ",")}×</b>
                  <input type="range" min={0.75} max={1.5} step={0.05} value={narration.speed} disabled={locked} onChange={(e) => setNarration({ speed: Number(e.target.value) })} />
                </label>
              </div>
              <label className="est-field">Como a voz deve soar (opcional)
                <textarea className="input" rows={2} maxLength={1000} disabled={locked} value={narration.instructions} onChange={(e) => setNarration({ instructions: e.target.value })} placeholder="Ex.: narrador de documentário, energia alta, pausas curtas entre as frases" />
              </label>
            </>
          )}
          <label className="est-check">
            <input type="checkbox" checked={project.settings.aiLabel} disabled={locked} onChange={(e) => update((p) => ({ settings: { ...p.settings, aiLabel: e.target.checked } }))} />
            Mostrar “Voz gerada por IA” nos primeiros segundos
          </label>
          <p className="est-hint">{free ? "Avisar que a voz é sintética é boa prática (e o YouTube pede transparência)." : "A OpenAI exige avisar quem assiste que a voz é sintética."} O aviso também entra nos créditos para a descrição do vídeo.</p>
          <div className="est-inline">
            <button className="btn primary" disabled={locked || !canGenerate || !project.scenes.length || voiced.length === project.scenes.length} onClick={() => void runTask("voice")}>
              <Icon name="mic" /> {voiced.length === project.scenes.length && project.scenes.length ? "Narração em dia" : voiced.length ? `Gerar a voz das ${project.scenes.length - voiced.length} cenas que faltam` : "Gerar narração"}
            </button>
            <span className="num muted">{voiced.length} de {project.scenes.length} cenas com voz em dia</span>
          </div>
          {project.scenes.length > 0 && (
            <ol className="est-voice-list">
              {project.scenes.map((s, i) => {
                const current = Boolean(s.audio && s.audio.key === voiceKey(s.text, narration, status.ttsModel));
                return (
                  <li key={s.id}>
                    <b className="num">{i + 1}</b>
                    <span className="est-voice-text">{s.text}</span>
                    {s.audio && current ? (
                      <audio controls preload="none" src={fileUrl("voice", s.audio.file)} aria-label={`Voz da cena ${i + 1}`} />
                    ) : (
                      <span className="pill">{s.audio ? "texto ou voz mudou" : "sem voz"}</span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {narration.mode === "upload" && (
        <section className="panel pad">
          <h2>Seu áudio</h2>
          <label className={`btn est-file${locked ? " disabled" : ""}`}>
            <Icon name="upload" /> {sending === "narration" ? "Enviando…" : narration.upload ? "Trocar áudio" : "Enviar narração (MP3, WAV, M4A)"}
            <input type="file" accept=".mp3,.wav,.m4a,.aac,.ogg,audio/*" disabled={locked || sending !== null} onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void sendAudio(file, "narration");
            }} />
          </label>
          {narration.upload && (
            <>
              <p><b>{narration.upload.name}</b> · <span className="num">{fmtClock(narration.upload.durationSec)}</span></p>
              <audio controls preload="metadata" src={fileUrl("uploads", narration.upload.file)} />
              {Math.abs(total - narration.upload.durationSec) > 1 && project.scenes.length > 0 && (
                <p className="est-warn">As cenas somam {fmtLength(total)} e o áudio tem {fmtLength(narration.upload.durationSec)}. Alinhe para a imagem acompanhar a fala.</p>
              )}
              <button
                className="btn primary"
                disabled={locked || !project.scenes.length}
                onClick={() => update((p) => {
                  const durations = alignToAudio(p.scenes.map((s) => s.text), narration.upload!.durationSec);
                  return { scenes: p.scenes.map((s, i) => ({ ...s, durationSec: Math.max(0.5, durations[i]!), durationSource: "audio" as const })) };
                })}
              >
                Alinhar cenas ao áudio
              </button>
              <p className="est-hint">O alinhamento divide o tempo pelo tamanho do texto de cada cena. Para ajustar uma cena, mude o texto ou junte cenas.</p>
            </>
          )}
        </section>
      )}

      {narration.mode === "none" && (
        <section className="panel pad">
          <p className="muted">Sem narração, cada cena dura o tempo estimado de leitura. Ajuste a duração de cada uma na etapa <b>Cenas e mídia</b>.</p>
        </section>
      )}

      <section className="panel pad">
        <h2><Icon name="music" /> Trilha sonora (opcional)</h2>
        <p className="muted">Use só música com licença para o YouTube, como a Biblioteca de áudio do YouTube Studio. A trilha se repete até o fim do vídeo.</p>
        <div className="est-inline">
          <label className={`btn est-file${locked ? " disabled" : ""}`}>
            <Icon name="upload" /> {sending === "music" ? "Enviando…" : project.settings.music ? "Trocar música" : "Enviar música"}
            <input type="file" accept=".mp3,.wav,.m4a,.aac,.ogg,audio/*" disabled={locked || sending !== null} onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void sendAudio(file, "music");
            }} />
          </label>
          {project.settings.music && (
            <>
              <span><b>{project.settings.music.name}</b></span>
              <label className="est-field est-volume">Volume: <b className="num">{Math.round(project.settings.music.volume * 100)}%</b>
                <input type="range" min={0} max={0.6} step={0.01} value={project.settings.music.volume} disabled={locked}
                  onChange={(e) => update((p) => ({ settings: { ...p.settings, music: p.settings.music && { ...p.settings.music, volume: Number(e.target.value) } } }))} />
              </label>
              <button className="btn ghost sm danger" disabled={locked} onClick={() => update((p) => ({ settings: { ...p.settings, music: null } }))}><Icon name="trash" /> Remover</button>
            </>
          )}
        </div>
      </section>
      {error && <ErrorBox error={error} />}
    </div>
  );
}

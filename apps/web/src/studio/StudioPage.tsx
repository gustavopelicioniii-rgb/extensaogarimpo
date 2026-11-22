import { defaultStudioSettings, STOCK_SOURCES, STUDIO_LANGUAGES, studioStyleDefaults, type NarrationMode, type StockSource, type StudioFormat, type StudioLanguage, type StudioMix, type StudioProject, type StudioProjectSummary, type StudioStatus, type StudioStyleId } from "@minerador/core";
import { useState } from "react";
import { useRoute } from "../lib";
import { STUDIO_STYLES } from "@minerador/core";
import { PageHead } from "../App";
import { Empty, ErrorBox, Loading, useTasks } from "../components";
import { Icon } from "../Icon";
import { api, fmtAgo, href, useApi, type Route } from "../lib";
import { StudioEditor } from "./Editor";
import { StyleGallery } from "./StylePicker";
import { CloudProjects } from "../research/CloudProjects";
import { KEY_LINKS, KeyPill, MixControl, SOURCE_LABEL, fmtLength } from "./shared";
import "./studio.css";

export const LANGUAGE_LABEL: Record<StudioLanguage, string> = { "pt-BR": "Português", "en-US": "Inglês", "es-ES": "Espanhol" };
const LAST_LANGUAGE = "garimpo.estudio.idioma";

function readLanguage(): StudioLanguage {
  try {
    const saved = localStorage.getItem(LAST_LANGUAGE);
    return STUDIO_LANGUAGES.includes(saved as StudioLanguage) ? (saved as StudioLanguage) : "pt-BR";
  } catch {
    return "pt-BR";
  }
}

export function StudioPage({ route }: { route: Route }) {
  // Recarrega quando uma tarefa termina (ex.: a voz grátis acabou de ser instalada).
  const { version } = useTasks();
  const { data: status, error } = useApi<StudioStatus>(`/api/studio?v=${version}`);
  const match = route.path.match(/^\/estudio\/(\d+)$/);
  if (error) return <ErrorBox error={`${error}. Reinicie o servidor do Garimpo para carregar o Estúdio.`} />;
  if (!status) return <Loading />;
  if (!status.enabled) return <CloudProjects key={route.path+route.params.toString()} route={route}/>;
  if (match) return <StudioEditor key={match[1]} id={Number(match[1])} route={route} status={status} />;
  return <ProjectList status={status} />;
}

function KeysNotice({ status }: { status: StudioStatus }) {
  const missing = [!status.keys.pexels && "pexels", !status.keys.pixabay && "pixabay", !status.keys.openai && "openai"].filter(Boolean) as (keyof typeof KEY_LINKS)[];
  if (!missing.length) return null;
  const env = { pexels: "PEXELS_API_KEY", pixabay: "PIXABAY_API_KEY", openai: "OPENAI_API_KEY" };
  const what = { pexels: "vídeos e fotos do Pexels (grátis; o Pexels suspendeu chaves novas por enquanto)", pixabay: "vídeos e fotos do Pixabay (grátis)", openai: "voz da OpenAI (opcional e paga; o Estúdio já tem voz grátis)" };
  return (
    <section className="panel pad est-keys" aria-labelledby="est-keys-title">
      <h2 id="est-keys-title"><Icon name="link" /> Chaves que faltam</h2>
      <p className="muted">Crie a chave no site, coloque a linha no arquivo <code>.env</code> do Garimpo e reinicie o <code>npm run serve</code>. Wikimedia Commons e Internet Archive funcionam sem chave.</p>
      <ul>
        {missing.map((k) => (
          <li key={k}>
            <code>{env[k]}=…</code> <span className="muted">para {what[k]}</span>{" "}
            <a href={KEY_LINKS[k]} target="_blank" rel="noreferrer">Criar chave ↗</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewProject({ status }: { status: StudioStatus }) {
  const route=useRoute();
  const reference=route.params.get("referencia");
  const [title, setTitle] = useState((route.params.get("titulo")??"").slice(0,150));
  const [format, setFormat] = useState<StudioFormat>(route.params.get("formato")==="9:16"?"9:16":"16:9");
  const [language, setLanguage] = useState<StudioLanguage>(({pt:"pt-BR",en:"en-US",es:"es-ES"} as Record<string,StudioLanguage>)[route.params.get("idioma")??""]??readLanguage());
  const [style, setStyle] = useState<StudioStyleId>(reference?(({cars:"cars",sports:"sports",documentary:"documentary"} as Record<string,StudioStyleId>)[route.params.get("estilo")??""]??"documentary"):"classic");
  const [mix, setMix] = useState<StudioMix>(studioStyleDefaults(style, format).mix);
  const [narration, setNarration] = useState<NarrationMode>("tts");
  const [sources, setSources] = useState<StockSource[]>(STOCK_SOURCES.filter((s) => status.keys[s]));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const validReference = Boolean(reference && /^[\w-]{11}$/.test(reference));
  // "Fazer um como este": com a referência, a IA grátis já rascunha o roteiro no mesmo tema.
  const [draftScript, setDraftScript] = useState(validReference && status.keys.claude);
  const [minutes, setMinutes] = useState(8);
  const base = defaultStudioSettings(format, language);

  return (
    <section className="panel pad est-new" aria-labelledby="est-new-title">
      <h2 id="est-new-title"><Icon name="plus" /> Novo vídeo</h2>
      {reference&&/^[\w-]{11}$/.test(reference)&&<p className="est-hint">Referência: <a href={`https://www.youtube.com/watch?v=${reference}`} target="_blank" rel="noreferrer">abrir vídeo original</a>. Revise o idioma e o estilo antes de criar seu projeto.</p>}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || working) return;
          setWorking(true);
          setError("");
          try {
            try {
              localStorage.setItem(LAST_LANGUAGE, language);
            } catch {
              /* sem armazenamento local */
            }
            const project = await api<StudioProject>("/api/studio/projects", {
              method: "POST",
              body: { title, settings: { ...(reference&&/^[\w-]{11}$/.test(reference)?{referenceVideo:reference}:{}),format, language, style, mix, sceneSec: studioStyleDefaults(style, format).sceneSec, sources, narration: { ...base.narration, mode: narration } } },
            });
            if (draftScript && validReference) {
              await api(`/api/studio/projects/${project.id}/tasks/script`, {
                method: "POST",
                body: {
                  topic: title.slice(0, 300),
                  minutes: format === "9:16" ? 1 : minutes,
                  notes: `Vídeo original no mesmo tema: https://www.youtube.com/watch?v=${reference}. Escreva um roteiro próprio, com outra estrutura e outras palavras; não copie falas do original.`,
                },
              }).catch(() => undefined);
            }
            window.location.hash = href(`/estudio/${project.id}`);
          } catch (err) {
            setError((err as Error).message);
            setWorking(false);
          }
        }}
      >
        {validReference && (
          <div className="est-field">
            <label className="search-check">
              <input type="checkbox" checked={draftScript} disabled={!status.keys.claude} onChange={(e) => setDraftScript(e.target.checked)} />
              Rascunhar o roteiro com a IA grátis no mesmo tema{status.keys.claude ? "" : " (configure a IA grátis no servidor)"}
            </label>
            {draftScript && format !== "9:16" && (
              <label className="est-inline">Duração aproximada
                <select className="select" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {[3, 5, 8, 10, 12, 15].map((m) => <option key={m} value={m}>{m} minutos</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="est-field">Título do vídeo
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="Ex.: GTA 6: o guia do dia do lançamento" required />
        </label>
        <div className="est-field-row">
          <div className="est-field">
            <span>Formato</span>
            <div className="seg" role="group" aria-label="Formato">
              <button type="button" className={format === "16:9" ? "on" : ""} aria-pressed={format === "16:9"} onClick={() => setFormat("16:9")}>Longo 16:9</button>
              <button type="button" className={format === "9:16" ? "on" : ""} aria-pressed={format === "9:16"} onClick={() => setFormat("9:16")}>Short 9:16</button>
            </div>
          </div>
          <label className="est-field">Idioma do vídeo
            <select className="select" value={language} onChange={(e) => setLanguage(e.target.value as StudioLanguage)}>
              {STUDIO_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}
            </select>
          </label>
          <label className="est-field">Narração
            <select className="select" value={narration} onChange={(e) => setNarration(e.target.value as NarrationMode)}>
              <option value="tts">Voz por IA (grátis no seu PC ou OpenAI)</option>
              <option value="upload">Meu áudio gravado</option>
              <option value="none">Sem narração</option>
            </select>
          </label>
        </div>
        <details className="studio-style-details"><summary>Estilo do vídeo: <strong>{STUDIO_STYLES[style].name}</strong></summary>
        <StyleGallery value={style} onChange={(id) => {
          setStyle(id);
          setMix(studioStyleDefaults(id, format).mix);
        }} />
        </details>
        <details className="studio-options"><summary>Ajustes de mídia</summary>
        <div className="est-field">
          <span>Do que o vídeo é feito <small className="muted">(em % do tempo)</small></span>
          <MixControl mix={mix} onChange={setMix} status={status} />
        </div>
        <fieldset className="est-field est-sources">
          <legend>Bancos de mídia</legend>
          {STOCK_SOURCES.map((s) => (
            <label key={s} className="est-check">
              <input type="checkbox" checked={sources.includes(s)} disabled={!status.keys[s]} onChange={(e) => setSources((cur) => (e.target.checked ? [...cur, s] : cur.filter((x) => x !== s)))} />
              {SOURCE_LABEL[s]} {!status.keys[s] && <small className="muted">(sem chave)</small>}
            </label>
          ))}
        </fieldset>
        </details>
        {error && <ErrorBox error={error} />}
        <button className="btn primary" disabled={!title.trim() || working}>{working ? "Criando…" : "Criar e escrever o roteiro"} <Icon name="arrow" /></button>
      </form>
    </section>
  );
}

function ProjectList({ status }: { status: StudioStatus }) {
  const { data, error, reload } = useApi<{ items: StudioProjectSummary[] }>("/api/studio/projects");
  return (
    <div className="est">
      <PageHead
        eyebrow="Produzir"
        title="Estúdio de vídeo"
        lede="Monte vídeos narrados com vídeos reais, imagens e cartões de texto de bancos licenciados, e gere o MP4 aqui no seu computador."
      />
      <details className="panel studio-tools-details"><summary>Conexões e bancos de mídia</summary>
      <div className="est-keys-line">
        <KeyPill on={status.keys.pexels} label="Pexels" />
        <KeyPill on={status.keys.pixabay} label="Pixabay" />
        <KeyPill on={status.keys.openai} label="Voz OpenAI" />
        <KeyPill on={status.keys.claude} label="IA de texto" />
      </div>
      <KeysNotice status={status} />
      </details>
      <div className="est-home">
        <NewProject status={status} />
        <section aria-labelledby="est-list-title">
          <div className="section-head"><h2 id="est-list-title">Seus projetos</h2></div>
          {error && <ErrorBox error={error} />}
          {!data && !error && <Loading h={160} />}
          {data && data.items.length === 0 && <Empty title="Nenhum vídeo ainda"><p>Crie o primeiro ao lado: título, formato e a mistura de vídeo, imagem e texto.</p></Empty>}
          {data && data.items.length > 0 && (
            <div className="est-projects">
              {data.items.map((p) => (
                <article key={p.id} className="panel est-project">
                  <a className={`est-project-thumb ${p.format === "9:16" ? "vertical" : ""}`} href={href(`/estudio/${p.id}`)} aria-label={`Abrir ${p.title}`}>
                    {p.thumbUrl ? <img src={p.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name="film" />}
                    {p.rendered && <span className="pill ok">MP4 pronto</span>}
                  </a>
                  <div className="est-project-body">
                    <a href={href(`/estudio/${p.id}`)}><h3>{p.title}</h3></a>
                    <div className="vmeta">
                      <span>{p.format}</span>
                      <span>{p.scenes ? `${p.scenes} cenas · ${fmtLength(p.durationSec)}` : "sem cenas"}</span>
                      <span>{fmtAgo(p.updatedAt)}</span>
                    </div>
                  </div>
                  <button
                    className="btn ghost sm danger"
                    aria-label={`Apagar ${p.title}`}
                    onClick={async () => {
                      if (!window.confirm(`Apagar "${p.title}"? O roteiro, as vozes e o MP4 deste projeto saem do disco.`)) return;
                      try {
                        await api(`/api/studio/projects/${p.id}`, { method: "DELETE" });
                        reload();
                      } catch (err) {
                        window.alert((err as Error).message);
                      }
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

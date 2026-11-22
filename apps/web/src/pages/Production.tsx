import type { VideoCard } from "@minerador/core";
import { useEffect, useState } from "react";
import { PageHead, useMeta } from "../App";
import { ThumbnailHistory } from "../research/CreationPanel";
import { ErrorBox, hideBroken } from "../components";
import { api, fmtC, href, qs, useApi, ytVideo, type Route } from "../lib";

const VIDEO_ID = /^[\w-]{11}$/;
type Transcript = { text: string; source: "manual" | "youtube" | "openai" };
const SOURCES = { manual: "Importação manual", youtube: "Legenda do YouTube", openai: "Transcrição de áudio pela OpenAI" };

function videoRef(input: string) {
  const value = input.trim();
  if (VIDEO_ID.test(value)) return value;
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol)) return null;
    const host = u.hostname.replace(/^(www|m)\./, "");
    const path = u.pathname.split("/").filter(Boolean);
    const id = host === "youtu.be" ? path[0] : host === "youtube.com" ? u.searchParams.get("v") ?? (["shorts", "live", "embed"].includes(path[0] ?? "") ? path[1] : null) : null;
    return id && VIDEO_ID.test(id) ? id : null;
  } catch { return null; }
}

export function ProductionPage({ route, mode }: { route: Route; mode: "thumbs" | "transcricao" }) {
  const id = videoRef(route.params.get("video") ?? "") ?? "";
  const { meta } = useMeta();
  const [input, setInput] = useState(id);
  const [folder, setFolder] = useState("");
  const [query, setQuery] = useState("");
  const [invalid, setInvalid] = useState(false);
  const { data: config, error: configError } = useApi<{ openai: boolean }>("/api/production");
  const { data: videos } = useApi<{ items: VideoCard[] }>(`/api/videos${qs({ q: query, folder, days: 365, shorts: "include", sort: "views", limit: 60 })}`);
  useEffect(() => { setInput(id); setInvalid(false); }, [id]);
  const select = (value: string) => { window.location.hash = href(`/${mode}`, { video: value }); };
  return <>
    <PageHead eyebrow="Produzir" title={mode === "thumbs" ? "Thumbs" : "Transcrição"} lede={mode === "thumbs"
      ? "Escolha um vídeo como referência e transforme a ideia visual em uma capa para o seu conteúdo."
      : "Reúna a legenda ou a transcrição completa do vídeo em um texto que você pode copiar e baixar."} />
    <section className="panel pad studio-picker" aria-label="Selecionar vídeo">
      <div className="studio-fields">
        <label>Pasta<select className="select" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">Toda a base</option>{meta.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label>Buscar por título ou canal<input className="input" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={150} placeholder="Ex.: GTA 6" /></label>
        <label>Vídeos da base<select className="select" value={videos?.items.some((v) => v.videoId === id) ? id : ""} onChange={(e) => select(e.target.value)}>
          <option value="">{videos?.items.length === 0 ? "Nenhum resultado" : "Escolher um vídeo"}</option>
          {videos?.items.map((v) => <option key={v.videoId} value={v.videoId}>{v.title} · {v.channelTitle}</option>)}
        </select></label>
      </div>
      <form className="studio-link" onSubmit={(e) => { e.preventDefault(); const video = videoRef(input); setInvalid(!video); if (video) select(video); }}>
        <label>Ou cole o link do YouTube<input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
        <button className="btn" disabled={!input.trim()}>Usar vídeo</button>
      </form>
      {invalid && <ErrorBox error="Cole um link válido do YouTube ou o ID de 11 caracteres." />}
    </section>
    {configError && <ErrorBox error="Reinicie o servidor do Garimpo para carregar as ferramentas de produção." />}
    <div className="studio-layout">
      {id && <Reference key={id} id={id} />}
      {mode === "thumbs" ? <ThumbTool key={id} id={id} enabled={config?.openai === true} /> : <TranscriptTool key={id} id={id} enabled={config?.openai === true} />}
    </div>
    {mode === "thumbs" && <ThumbnailHistory videoId={id} />}
  </>;
}

function Reference({ id }: { id: string }) {
  const { data } = useApi<{ video: VideoCard | null }>(`/api/production/video/${id}`);
  const v = data?.video;
  return <section className="panel pad studio-reference">
    <h2>Vídeo de referência</h2>
    <a className="thumb" href={ytVideo(id)} target="_blank" rel="noreferrer" aria-label="Abrir vídeo no YouTube">
      <img src={v?.thumbUrl ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="Thumbnail original do vídeo" onError={hideBroken} />
    </a>
    <a href={ytVideo(id)} target="_blank" rel="noreferrer">{v?.title ?? "Abrir no YouTube ↗"}</a>
    {v && <div className="vmeta">{v.channelTitle} · {fmtC(v.views)} views</div>}
  </section>;
}

function ThumbTool({ id, enabled }: { id: string; enabled: boolean }) {
  const [brief, setBrief] = useState("");
  const [image, setImage] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  return <section className="panel pad studio-tool">
    <h2>Crie a sua versão</h2>
    <p className="muted">Use a capa como referência de composição, contraste e enquadramento.</p>
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (working || !enabled || !id || !brief.trim()) return;
      setWorking(true); setError("");
      try { const r = await api<{ png: string }>("/api/production/thumbnail", { method: "POST", body: { videoId: id, brief } }); setImage(`data:image/png;base64,${r.png}`); }
      catch (e) { setError((e as Error).message); }
      finally { setWorking(false); }
    }}>
      <label>O que seu vídeo promete?<textarea className="input studio-text" value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={1200} placeholder="Descreva o assunto, o elemento principal e o texto da capa, se quiser usar um." required /></label>
      {!enabled && <p className="muted">Para gerar aqui, configure <code>OPENAI_API_KEY</code> no <code>.env</code> e reinicie o Garimpo.</p>}
      <div className="studio-actions">
        <button className="btn primary" disabled={!enabled || !id || !brief.trim() || working}>{working ? "Gerando thumbnail…" : "Gerar thumbnail"}</button>
        {image && <a className="btn" href={image} download={`thumb-${id}.png`}>Baixar PNG</a>}
      </div>
    </form>
    {working && <p role="status" className="search-progress">A OpenAI está preparando a imagem. A geração pode levar alguns minutos.</p>}
    {error && <ErrorBox error={error} />}
    {image && <img className="studio-output" src={image} alt="Thumbnail gerada" />}
  </section>;
}

function TranscriptTool({ id, enabled }: { id: string; enabled: boolean }) {
  const { data, reload, loading, error: loadError } = useApi<{ transcript: Transcript | null }>(id ? `/api/production/transcript/${id}` : null);
  const [draft, setDraft] = useState<string | null>(null);
  const [result, setResult] = useState<Transcript | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const transcript = result ?? data?.transcript;
  const text = draft ?? transcript?.text ?? "";
  const perform = async (action: () => Promise<Transcript>) => {
    setWorking(true); setError(""); setMessage("");
    try { setResult(await action()); setDraft(null); setMessage(id ? "Transcrição salva no vídeo." : "Transcrição pronta para copiar ou baixar."); }
    catch (e) { setError((e as Error).message); }
    finally { setWorking(false); }
  };
  return <section className="panel pad studio-tool">
    <h2>Texto do vídeo</h2>
    <p className="muted">No YouTube, use <b>Mostrar transcrição</b> quando disponível e copie o texto para cá, ou envie a legenda pelo painel da extensão.</p>
    {id && <div className="studio-actions">
      <a className="btn" href={ytVideo(id)} target="_blank" rel="noreferrer">Abrir no YouTube ↗</a>
      <button className="btn" disabled={loading || working} onClick={() => { setResult(null); reload(); setMessage(""); }}>Recarregar legenda salva</button>
    </div>}
    <label>Transcrição {transcript && draft === null ? `· ${SOURCES[transcript.source]}` : ""}
      <textarea className="input studio-text transcript-text" value={text} onChange={(e) => setDraft(e.target.value)} maxLength={750000} placeholder="Cole aqui a transcrição completa." />
    </label>
    <div className="studio-actions">
      <button className="btn" disabled={!id || !text.trim() || working} onClick={() => void perform(() => api(`/api/production/transcript/${id}`, { method: "POST", body: { text } }))}>Salvar no vídeo</button>
      <button className="btn" disabled={!text.trim()} onClick={async () => { try { await navigator.clipboard.writeText(text); setMessage("Texto copiado."); } catch { setError("Não consegui copiar. Você pode selecionar o texto ou baixar o arquivo."); } }}>Copiar</button>
      <button className="btn" disabled={!text.trim()} onClick={() => {
        const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
        const a = document.createElement("a"); a.href = url; a.download = `transcricao-${id || "audio"}.txt`; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>Baixar TXT</button>
    </div>
    <form className="studio-audio" onSubmit={(e) => {
      e.preventDefault();
      if (!file || !enabled || working) return;
      if (file.size > 25_000_000) { setError("O arquivo deve ter até 25 MB. Comprima ou divida o áudio."); return; }
      void perform(async () => {
        const form = new FormData(); form.set("file", file); if (id) form.set("videoId", id);
        const res = await fetch("/api/production/audio", { method: "POST", body: form });
        const value = await res.json();
        if (!res.ok) throw new Error(value.error ?? "Não foi possível transcrever.");
        return value as Transcript;
      });
    }}>
      <h3>Transcrever arquivo de áudio ou vídeo</h3>
      <label>Arquivo autorizado, até 25 MB<input className="input" type="file" accept=".flac,.mp3,.mp4,.mpeg,.mpga,.m4a,.ogg,.wav,.webm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      {!enabled && <p className="muted">A transcrição de arquivo precisa de <code>OPENAI_API_KEY</code>. A importação de texto funciona sem chave.</p>}
      <button className="btn primary" disabled={!enabled || !file || working}>Enviar à OpenAI e transcrever</button>
    </form>
    {working && <p role="status" className="search-progress">Processando…</p>}
    {id && loading && <p role="status">Buscando a transcrição salva…</p>}
    {message && <p role="status">{message}</p>}
    {(error || loadError) && <ErrorBox error={error || loadError || ""} />}
  </section>;
}

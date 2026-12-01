import { titleToQuery, type RadarFeed, type RadarSettings } from "@minerador/core";
import { DEFAULT_RADAR_PREFERENCES, recommendationReasons } from "@minerador/core";
import { useEffect, useState } from "react";
import { useMeta } from "./App";
import { Avatar, Empty, ErrorBox, Loading, useTasks, VideoTile } from "./components";
import { api, fmtC, fmtDateTime, href, useApi } from "./lib";

export function Radar({ compact = false }: { compact?: boolean }) {
  const [choice,setFormat]=useState<string|null>(null);
  const { version } = useTasks();
  const { data, error, reload } = useApi<RadarFeed>(`/api/radar?v=${version}`);
  const format=choice??(data?.settings.preferences?.format==="shorts"?"shorts":"long");
  useEffect(() => {
    const timer = setInterval(reload, data?.running ? 5000 : 60_000);
    return () => clearInterval(timer);
  }, [data?.running, reload]);
  return <section className="section panel pad radar" id="radar" aria-labelledby="radar-heading">
    <div className="section-head">
      <div>
        <h2 id="radar-heading">Recomendações para modelagem</h2>
        {data?.completedAt && <p className="muted">{data.scanned} canais analisados · {fmtDateTime(data.completedAt)}</p>}
      </div>
      <a className="btn" href={compact ? href("/videos", { aba: "radar" }) : href("/configuracoes", { secao: "alertas" })}>
        {compact ? "Ver recomendações" : "Configurar varredura"}
      </a>
    </div>
    {error ? <ErrorBox error={error} /> : !data ? <Loading h={100} /> : <>
      {data.running && <p role="status">Varredura em andamento…</p>}
      {data.error && !compact && <ErrorBox error={data.error} />}
      <div className="seg" role="group" aria-label="Formato das recomendações">{([["long","Vídeos longos"],["shorts","Shorts"]] as const).map(([id,label])=><button key={id} className={format===id?"on":""} aria-pressed={format===id} onClick={()=>setFormat(id)}>{label}</button>)}</div>
      {!data.videos.some(v=>v.isShort===(format==="shorts"))&&<p>Nenhuma referência neste formato. Troque a aba ou ajuste seu radar.</p>}
      {data.videos.length ? <>
        {!compact && <p className="muted">Referências da última coleta, filtradas pelas preferências salvas. A separação entre longos e Shorts é estimada pela duração.</p>}
        <div className="grid radar-videos">{data.videos.filter(v=>v.isShort===(format==="shorts")).slice(0, compact ? 5 : undefined).map((video) => <div key={video.videoId}>
          <VideoTile v={video} showPace /><details className="recommendation-reasons"><summary>Por que este vídeo?</summary><ul>{recommendationReasons(video).map(reason=><li key={reason}>{reason}</li>)}</ul></details>
          <span className="pill">{video.isFaceless === true ? "Sem rosto" : "Formato a verificar"}</span>
          {!compact && <a className="radar-model" href={href("/moldes", { video: video.videoId })}>Modelar título</a>}
        </div>)}</div>
        {!compact && <div className="section">
          <h3>Canais para estudar</h3>
          <div className="radar-channels">{data.channels.filter(({video})=>video.isShort===(format==="shorts")).map(({ channel, video }) => <article className="panel pad" key={channel.channelId}>
            <a className="chan" href={href(`/canal/${channel.channelId}`)}><Avatar src={channel.avatarUrl} /><strong>{channel.title}</strong></a>
            <p className="muted">{channel.subs === null ? "Inscritos indisponíveis" : `${fmtC(channel.subs)} inscritos`}</p>
            <a href={href("/descoberta", { q: titleToQuery(video.title) || video.title.slice(0, 200) })}>Buscar canais parecidos</a>
          </article>)}</div>
        </div>}
      </> : <Empty title={data.completedAt ? "Nenhuma referência encontrada nesta varredura" : "Aguardando a primeira varredura"} />}
    </>}
  </section>;
}

export function RadarSettingsPanel() {
  const { meta } = useMeta();
  const { tasks, start, version } = useTasks();
  const { data, error, reload } = useApi<RadarFeed>(`/api/radar?v=${version}`);
  const [draft, setDraft] = useState<RadarSettings | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (!data?.running) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [data?.running, reload]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const settings = draft ?? data.settings;
  const preferences = settings.preferences ?? DEFAULT_RADAR_PREFERENCES;
  const queued = tasks.some((task) => task.kind === "radar" && (task.status === "queued" || task.status === "running"));
  const execute = async (action: () => Promise<void>) => {
    setPending(true); setMessage(""); setFailure("");
    try { await action(); } catch (err) { setFailure((err as Error).message); }
    finally { setPending(false); }
  };
  return <section className="panel pad radar-settings">
    <h2>Varredura diária</h2>
    <p className="muted">{data.scheduled ? "Agendamento disponível neste servidor." : "O agendador está desligado neste servidor."} Na Vercel, a coleta roda na faixa das 6h de Brasília.</p>
    <p className="muted">A busca prioriza canais sem rosto. Os idiomas e o formato seguem suas preferências abaixo. Canais ainda sem classificação aparecem como “Formato a verificar”.</p>
    <form className="filters" onSubmit={(event) => {
      event.preventDefault();
      void execute(async () => {
        await api("/api/radar/settings", { method: "PUT", body: settings });
        reload();
        setMessage("Configurações salvas.");
      });
    }}>
      <label className="search-check"><input type="checkbox" checked={settings.enabled} onChange={(e) => setDraft({ ...settings, enabled: e.target.checked })} /> Ativar varredura diária</label>
      <label className="radar-limit">Máximo de canais por varredura<input className="input" type="number" required min={2} max={50} value={Number.isNaN(settings.channelLimit) ? "" : settings.channelLimit} onChange={(e) => setDraft({ ...settings, channelLimit: e.target.valueAsNumber })} /></label>
      <fieldset className="radar-personal"><legend>Meu radar</legend>
<label>Tema ou palavra-chave<input className="input" maxLength={100} value={preferences.topic} placeholder="Ex.: classic cars" onChange={e=>setDraft({...settings,preferences:{...preferences,topic:e.target.value}})}/></label>
<fieldset className="language-picks"><legend>Idiomas do áudio</legend>{([["pt","Português"],["en","Inglês"],["de","Alemão"],["ru","Russo"],["es","Espanhol"],["fr","Francês"],["it","Italiano"],["ja","Japonês"],["ko","Coreano"],["zh","Chinês"],["ar","Árabe"],["hi","Hindi"]] as const).map(([code,label])=><label key={code}><input type="checkbox" checked={preferences.languages.includes(code)} disabled={preferences.languages.includes(code)?preferences.languages.length===1:preferences.languages.length>=4} onChange={e=>setDraft({...settings,preferences:{...preferences,languages:e.target.checked?[...preferences.languages,code]:preferences.languages.filter(value=>value!==code)}})}/>{label}</label>)}</fieldset>
<label>Formato<select className="select" value={preferences.format} onChange={e=>setDraft({...settings,preferences:{...preferences,format:e.target.value as typeof preferences.format}})}><option value="all">Longos e Shorts, em abas separadas</option><option value="long">Somente longos</option><option value="shorts">Somente Shorts</option></select></label>
<label>Máximo de inscritos<input className="input" type="number" min={0} value={preferences.maxSubs??""} placeholder="Sem limite" onChange={e=>setDraft({...settings,preferences:{...preferences,maxSubs:e.target.value?e.target.valueAsNumber:null}})}/></label>
<p className="muted">Salvar não inicia uma busca. As preferências filtram a base atual e orientam a próxima coleta. Até quatro idiomas por radar.</p></fieldset>
<button className="btn primary" disabled={pending}>Salvar configurações</button>
    </form>
    <div className="filters">
      <button className="btn" disabled={pending || queued || data.running || !meta.youtubeKey} onClick={() => void execute(async () => {
        await start("radar");
        reload();
        setMessage("Varredura enviada. Acompanhe a tarefa no painel.");
      })}>Varrer agora</button>
      <a className="btn" href={href("/videos", { aba: "radar" })}>Ver recomendações</a>
    </div>
    <p role="status">{message || (data.running ? "Varredura em andamento…" : data.completedAt ? `Última coleta em ${fmtDateTime(data.completedAt)} · ${data.scanned} canais` : "Nenhuma coleta concluída.")}</p>
    {(failure || data.error) && <ErrorBox error={failure || data.error!} />}
  </section>;
}


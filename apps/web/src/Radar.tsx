import { titleToQuery, type RadarFeed, type RadarSettings, type VideoCard } from "@minerador/core";
import { DEFAULT_RADAR_PREFERENCES, recommendationReasons } from "@minerador/core";
import { useEffect, useState, type ReactNode } from "react";
import { useMeta } from "./App";
import { Avatar, Empty, ErrorBox, Loading, useTasks, VideoGrid, VideoTile } from "./components";
import { Icon } from "./Icon";
import { api, fmt, fmtC, fmtDateTime, href, qs, useApi } from "./lib";

/** Uma linha que diz por que o radar está vazio, com o caminho para mudar. */
export function RadarNotice({ data, children }: { data: RadarFeed; children?: ReactNode }) {
  const topic = data.settings.preferences?.topic?.trim();
  return <p className="nx-notice" role="note">
    <Icon name="info" />
    <span>
      {data.running ? "Varredura em andamento." : !data.completedAt ? "O radar ainda não fez a primeira varredura." : <>
        O radar {topic ? <>segue só o tema <b>{topic}</b> e</> : null} não trouxe nada na varredura de {fmtDateTime(data.completedAt)}.</>}
      {" "}{children}
    </span>
    <a href={href("/configuracoes", { secao: "radar" })}>{topic ? "Mudar o tema" : "Configurar"}</a>
  </p>;
}

/** Em alta: o que o radar achou para modelar. Sem achados, os outliers da semana na base. */
export function Radar({ lead }: { lead?: ReactNode }) {
  const [choice, setFormat] = useState<string | null>(null);
  const { version } = useTasks();
  const { data, error, reload } = useApi<RadarFeed>(`/api/radar?v=${version}`);
  const format = choice ?? (data?.settings.preferences?.format === "shorts" ? "shorts" : "long");
  const found = data?.videos.filter((v) => v.isShort === (format === "shorts")) ?? [];
  const base = useApi<{ items: VideoCard[]; total: number }>(data && !found.length
    ? `/api/videos${qs({ days: 7, sort: "outlier", shorts: format === "shorts" ? "only" : "exclude", minOutlier: 2, limit: 24, v: version })}` : null);
  useEffect(() => {
    const timer = setInterval(reload, data?.running ? 5000 : 60_000);
    return () => clearInterval(timer);
  }, [data?.running, reload]);
  return <section className="radar" id="radar" aria-label="Vídeos para modelar">
    <div className="vbar">
      {lead}
      <div className="seg" role="group" aria-label="Formato">{([["long", "Vídeos longos"], ["shorts", "Shorts"]] as const).map(([id, label]) => <button key={id} className={format === id ? "on" : ""} aria-pressed={format === id} onClick={() => setFormat(id)}>{label}</button>)}</div>
      {found.length > 0 && data?.completedAt && <p className="nx-results-count">{fmt(data.scanned)} canais analisados · {fmtDateTime(data.completedAt)}</p>}
    </div>
    {error ? <ErrorBox error={error} /> : !data ? <Loading kind="videos" n={8} /> : <>
      {data.error && <ErrorBox error={data.error} />}
      {found.length ? <>
        <div className="vt-grid">{found.map((video) => <div key={video.videoId} className="radar-item">
          <VideoTile v={video} showPace />
          <details className="recommendation-reasons"><summary>Por que este vídeo?</summary><ul>{recommendationReasons(video).map((reason) => <li key={reason}>{reason}</li>)}</ul></details>
        </div>)}</div>
        <div className="section">
          <h2 className="nx-h2">Canais para estudar</h2>
          <div className="radar-channels">{data.channels.filter(({ video }) => video.isShort === (format === "shorts")).map(({ channel, video }) => <article className="panel pad" key={channel.channelId}>
            <a className="chan" href={href(`/canal/${channel.channelId}`)}><Avatar src={channel.avatarUrl} /><strong>{channel.title}</strong></a>
            <p className="muted">{channel.subs === null ? "Inscritos indisponíveis" : `${fmtC(channel.subs)} inscritos`}</p>
            <a href={href("/descoberta", { q: titleToQuery(video.title) || video.title.slice(0, 200) })}>Buscar canais parecidos</a>
          </article>)}</div>
        </div>
      </> : <>
        <RadarNotice data={data}>Abaixo, os outliers dos últimos 7 dias da sua base.</RadarNotice>
        {base.error ? <ErrorBox error={base.error} /> : !base.data ? <Loading kind="videos" n={8} /> : base.data.items.length ? <>
          <VideoGrid items={base.data.items} showPace />
          {base.data.total > base.data.items.length && <p className="nx-more"><a className="nx-btn" href={href("/videos", { aba: "base", days: 7, shorts: format === "shorts" ? "only" : null, minOutlier: 2 })}>Ver os {fmt(base.data.total)} vídeos</a></p>}
        </> : <Empty title="Nenhum outlier nos últimos 7 dias"><p>Atualize a base ou amplie o período em Todos da base.</p></Empty>}
      </>}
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


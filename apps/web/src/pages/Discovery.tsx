import { CHANNEL_SEARCH_DEFAULTS, type CandidateApi, type DiscoveryVideoFormat, type DiscoveryVideoPage, type DiscoveryVideoSort, type QueryApi, type VideoCard, type RunApi } from "@minerador/core";
import { useState } from "react";
import { useMeta } from "../App";
import { Empty, ErrorBox, Loading, VideoTile, useTasks } from "../components";
import { api, fmt, fmtAgo, fmtDateTime, href, qs, useApi, useQueryState, ytVideo, type Route } from "../lib";
import { readPreferences } from "../preferences";
import { SaveButton } from "../Bookmarks";
import { SearchBudget } from "../SearchBudget";

const DECISION: Record<string, [string, string]> = {
  added: ["adicionado", "ok"],
  skipped: ["aprovado", "gold"],
  known: ["já na base", ""],
  rejected: ["rejeitado", "bad"],
};

export function Candidates({ runId, shortlist = false, days = 30, broaden }: { runId: number; shortlist?: boolean; days?: number; broaden?: { label: string; run: () => void } }) {
  const { data, error } = useApi<{ items: CandidateApi[]; previews?: VideoCard[] }>(`/api/discovery/runs/${runId}${qs({ previewDays: shortlist ? days : null })}`);
  const [showRejected, setShowRejected] = useState(!shortlist);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading h={120} />;

  const approved = data.items.filter((item) => item.decision !== "rejected");
  const rejected = data.items.length - approved.length;
  const items = shortlist ? data.items.filter((item) => item.decision === "rejected") : data.items;
  return (<>
    {shortlist && <div className="search-result-bar">
      <strong>{approved.length} de {data.items.length} canais passaram pelos filtros</strong>
      {rejected > 0 && <button type="button" className="btn sm" onClick={() => setShowRejected(!showRejected)}>
        {showRejected ? "Ocultar rejeitados" : `Ver ${rejected} rejeitados`}
      </button>}
    </div>}
    {shortlist && approved.length > 0 && <div className="discovery-channels">
      {approved.map((channel) => {
        const videos = data.previews?.filter((video) => video.channelId === channel.channelId) ?? [];
        return <article className="discovery-channel" key={channel.channelId}>
          <header>
            <SaveButton kind="channel" id={channel.channelId} data={{title:channel.channelTitle??channel.channelId}}/>
            <h3><a href={channel.decision === "skipped" ? `https://www.youtube.com/channel/${channel.channelId}` : href(`/canal/${channel.channelId}`)}>{channel.channelTitle ?? channel.channelId}</a></h3>
            <span className="muted">{channel.channelSubs === null ? "Inscritos indisponíveis" : `${fmt(channel.channelSubs)} inscritos`}</span>
            {channel.reason?.startsWith("Idioma incerto") && <span className="pill">Idioma não identificado</span>}
          </header>
          {videos.length ? <div className="discovery-previews">{videos.map((video) => <VideoTile key={video.videoId} v={video} hideChannel compact />)}</div>
            : channel.videoId && channel.videoTitle ? <div className="discovery-previews">
              <article className="vt compact">
                <div className="vt-top">
                  <a className="vt-cover" href={ytVideo(channel.videoId)} target="_blank" rel="noreferrer" aria-label={`Assistir: ${channel.videoTitle}`}>
                    <img src={`https://i.ytimg.com/vi/${channel.videoId}/hqdefault.jpg`} alt="" loading="lazy" />
                  </a>
                  <div className="vt-actions">
                    <SaveButton icon kind="video" id={channel.videoId} data={{views:channel.videoViews,publishedAt:channel.videoPublishedAt,title:channel.videoTitle,channelId:channel.channelId,channelTitle:channel.channelTitle??channel.channelId,thumbUrl:`https://i.ytimg.com/vi/${channel.videoId}/hqdefault.jpg`}}/>
                  </div>
                </div>
                <h3 className="vt-title"><a href={ytVideo(channel.videoId)} target="_blank" rel="noreferrer"><span className="vt-clamp">{channel.videoTitle}</span></a></h3>
                <div className="vt-nums"><span><b className="num">{fmt(channel.videoViews)}</b> views</span>{channel.videoPublishedAt && <time dateTime={channel.videoPublishedAt}>{fmtAgo(channel.videoPublishedAt)}</time>}</div>
              </article>
            </div> : <p className="muted">Sem vídeos recentes registrados para este canal.</p>}
        </article>;
      })}
    </div>}
    {shortlist && !approved.length && <Empty title="Nenhum canal passou pelos filtros">
      <p>Amplie o período, reduza o mínimo de views ou inclua canais com idioma incerto. Os motivos de rejeição estão disponíveis acima.</p>
      {broaden && <button className="btn" onClick={broaden.run}>{broaden.label}</button>}
    </Empty>}
    {(!shortlist || showRejected) && items.length > 0 && <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Decisão</th>
            <th>Canal</th>
            <th className="r">Inscritos</th>
            <th>Vídeo que trouxe</th>
            <th className="r">Views</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody>
          {items.map((c) => {
            const [label, cls] = DECISION[c.decision] ?? [c.decision, ""];
            return (
              <tr key={c.channelId}>
                <td>
                  <span className={`pill ${cls}`}>{label}</span>
                </td>
                <td>{c.decision === "added" || c.decision === "known" ? <a href={href(`/canal/${c.channelId}`)}>{c.channelTitle ?? c.channelId}</a> : c.channelTitle ?? c.channelId}</td>
                <td className="r num">{fmt(c.channelSubs)}</td>
                <td className="soft" style={{ maxWidth: 360 }}>
                  {c.videoId ? (
                    <a href={`https://www.youtube.com/watch?v=${c.videoId}`} target="_blank" rel="noreferrer">
                      {c.videoTitle}
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="r num">{fmt(c.videoViews)}</td>
                <td className="muted">{c.reason}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>}
  </>);
}

const LANGUAGES = { pt: "Português", en: "Inglês", de: "Alemão", ru: "Russo", es: "Espanhol", fr: "Francês", it: "Italiano", ja: "Japonês", ko: "Coreano", zh: "Chinês", ar: "Árabe", hi: "Hindi" };
const languageName = (code: string) => LANGUAGES[code as keyof typeof LANGUAGES] ?? code;
const EXAMPLES: Record<string, string> = { pt: "lendas urbanas", en: "internet mysteries", de: "deutsche Stadtgeschichte", ru: "история городов" };
const VIDEO_FORMATS: Record<DiscoveryVideoFormat, string> = { all: "Todos os formatos", long: "Só vídeos longos", shorts: "Só Shorts" };

function SearchForm({ initialQuery, initialVideos, initialReferences }: { initialQuery: string; initialVideos: boolean; initialReferences: boolean }) {
  const { meta } = useMeta();
  const { tasks, start } = useTasks();
  const [form, setForm] = useState<typeof CHANNEL_SEARCH_DEFAULTS>(() => ({ ...CHANNEL_SEARCH_DEFAULTS, query: initialQuery, language: readPreferences().audioLanguage }));
  const [videosMode, setVideosMode] = useState(initialVideos);
  const [videoDays, setVideoDays] = useState(initialReferences ? 0 : 30);
  const [references, setReferences] = useState(initialReferences);
  const [sort, setSort] = useState<DiscoveryVideoSort>("views");
  const [format, setFormat] = useState<DiscoveryVideoFormat>("all");
  const [videoResult, setVideoResult] = useState<(DiscoveryVideoPage & { path: string }) | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [channelDays, setChannelDays] = useState(30);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otherLanguage, setOtherLanguage] = useState(false);
  const task = tasks.find((t) => t.kind === "discover-filtered");
  const busy = sending || (!videosMode && (task?.status === "queued" || task?.status === "running"));
  const progress = sending
    ? "Enviando a busca…"
    : task?.status === "queued"
      ? "Busca na fila. Ela começa assim que a tarefa anterior terminar."
      : task?.log.at(-1) ?? "Consultando o YouTube…";
  const fields = [
    ["minViews", "Views mínimas por vídeo", 1_000_000_000],
    ["minVideos", "Quantidade mínima de vídeos", 20],
  ] as const;

  const videoPath = (filters = form, days = videoDays) => `/api/discovery/videos${qs({
    q: filters.query.trim(), language: filters.language.trim(), days, sort, format,
    license: references ? "cc" : null,
    unknown: filters.includeUncertainLanguage && filters.language.trim() ? 1 : null,
  })}`;
  const filtersChanged = videoResult !== null && videoResult.path !== videoPath();

  const search = async (next = form, days = videoDays) => {
    if (busy || loadingMore || !meta.youtubeKey || (!next.query.trim() && (videosMode || !next.language.trim()))) return;
    setSending(true);
    setError(null);
    try {
      if (videosMode) {
        setVideoResult(null);
        setPageError(null);
        const path = videoPath(next, days);
        const response = await api<DiscoveryVideoPage>(path);
        setVideoResult({ ...response, path });
      } else {
        await start({ search: next });
        setChannelDays(next.days);
      }
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSending(false);
      window.dispatchEvent(new Event("garimpo:quota"));
    }
  };

  const loadMore = async () => {
    if (!videoResult?.nextPageToken || busy || loadingMore || filtersChanged) return;
    setLoadingMore(true);
    setPageError(null);
    try {
      const page = await api<DiscoveryVideoPage>(`${videoResult.path}&${new URLSearchParams({
        pageToken: videoResult.nextPageToken, searchedAt: videoResult.searchedAt,
      })}`);
      const unique = new Map(videoResult.items.map((video) => [video.videoId, video]));
      for (const video of page.items) unique.set(video.videoId, video);
      const metric = sort === "views" ? "views" : "vphLifetime";
      const items = [...unique.values()].sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1));
      setVideoResult({ ...page, items, path: videoResult.path });
    } catch (error) {
      setPageError((error as Error).message);
    } finally {
      setLoadingMore(false);
      window.dispatchEvent(new Event("garimpo:quota"));
    }
  };
  const chips: { label: string; remove: () => void }[] = [];
  if (form.language) chips.push({ label: `Áudio em ${languageName(form.language)}`, remove: () => { setOtherLanguage(false); setForm({ ...form, language: "" }); } });
  if (form.includeUncertainLanguage && form.language) chips.push({ label: "Idioma não identificado", remove: () => setForm({ ...form, includeUncertainLanguage: false }) });
  if (!videosMode) {
    const reset = <K extends keyof typeof form,>(key: K, label: string, value: typeof form[K]) =>
      chips.push({ label, remove: () => setForm({ ...form, [key]: value }) });
    if (form.maxAgeDays < 3650) reset("maxAgeDays", `Canal de até ${form.maxAgeDays} dias`, 3650);
    if (form.minAgeDays > 0) reset("minAgeDays", `Canal de pelo menos ${form.minAgeDays} dias`, 0);
    if (form.days < 365) reset("days", `Vídeos dos últimos ${form.days} dias`, 365);
    if (form.minSubs !== null) reset("minSubs", `A partir de ${fmt(form.minSubs)} inscritos`, null);
    if (form.maxSubs !== null) reset("maxSubs", `Até ${fmt(form.maxSubs)} inscritos`, null);
    if (form.minViews > 1) reset("minViews", `${fmt(form.minViews)} views ou mais`, 1);
    if (form.minVideos > 1) reset("minVideos", `${form.minVideos} vídeos ou mais`, 1);
    if (form.region) reset("region", `Região ${form.region}`, "");
    if (form.requireEvidence) reset("requireEvidence", "Evidência de monetização", false);
  } else {
    if (videoDays > 0 && videoDays < 90) chips.push({ label: `Vídeos dos últimos ${videoDays} dias`, remove: () => setVideoDays(90) });
    if (format !== "all") chips.push({ label: VIDEO_FORMATS[format], remove: () => setFormat("all") });
  }
  const broadAge = form.maxAgeDays < 365 ? 365 : 3650;
  const broaden = form.maxAgeDays < 3650 ? { label: broadAge === 365 ? "Ampliar para 12 meses" : "Aceitar canais de até 10 anos", run: () => {
    const next = { ...form, maxAgeDays: broadAge };
    setForm(next);
    void search(next);
  } } : undefined;

  return (
    <section className="panel channel-search" aria-label="Nova busca">
      <form onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <div className="search-modes" role="group" aria-label="O que você quer descobrir?">
          <button type="button" className={`btn ${videosMode ? "" : "primary"}`} aria-pressed={!videosMode} disabled={sending} onClick={() => { setVideosMode(false); setError(null); }}>Canais</button>
          <button type="button" className={`btn ${videosMode ? "primary" : ""}`} aria-pressed={videosMode} disabled={sending} onClick={() => { setVideosMode(true); setError(null); }}>Vídeos</button>
        </div>
        <div className="discovery-suggestions"><span>Comece por um nicho</span>{["Carros antigos", "Mistérios", "História", "Tecnologia", "GTA 6", "Finanças"].map((topic)=><button type="button" key={topic} onClick={()=>setForm({...form,query:topic})}>{topic}</button>)}</div><div className="search-primary">
          <label className="search-topic">Qual nicho ou assunto você quer explorar? {!videosMode && <span>(opcional com idioma)</span>}
            <input className="input" maxLength={200} placeholder={EXAMPLES[form.language] ?? "Ex.: lendas urbanas"} value={form.query} onChange={(event) => setForm({ ...form, query: event.target.value })} />
          </label>
          <label>Idioma do áudio
            <select className="select" value={otherLanguage ? "custom" : form.language} onChange={(event) => {
              setOtherLanguage(event.target.value === "custom");
              setForm({ ...form, language: event.target.value === "custom" ? "" : event.target.value });
            }}>
              <option value="">Todos os idiomas</option>
              {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              <option value="custom">Outro idioma</option>
            </select>
          </label>
          {videosMode ? <label>Publicado nos últimos
            <select className="select" value={videoDays} onChange={(event) => setVideoDays(Number(event.target.value))}>
              {references && <option value={0}>Qualquer data</option>}
              {[7, 30, 60, 90].map((days) => <option key={days} value={days}>{days} dias</option>)}
            </select>
          </label> : <label>Idade máxima do canal
            <div className="search-days"><input aria-label="Idade máxima do canal em dias" className="input" type="number" required min={1} max={3650} value={Number.isNaN(form.maxAgeDays) ? "" : form.maxAgeDays} onChange={(event) => setForm({ ...form, maxAgeDays: event.target.valueAsNumber })} /><span>dias</span></div>
          </label>}
        </div>
        {otherLanguage && <label className="search-custom">Código do idioma
          <input className="input" required maxLength={35} placeholder="Ex.: nl ou uk" value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })} />
        </label>}
        {videosMode ? <div className="video-search-options">
          <label>Formato
            <select className="select" value={format} onChange={(event) => setFormat(event.target.value as DiscoveryVideoFormat)}>
              {Object.entries(VIDEO_FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div> : null}
        {videosMode ? <details className="search-advanced">
          <summary>Mais filtros</summary>
          <div className="video-search-options">
          <label>Ordenar por
            <select className="select" value={sort} onChange={(event) => setSort(event.target.value as DiscoveryVideoSort)}>
              <option value="views">Visualizações</option><option value="pace">Visualizações por dia</option>
            </select>
          </label>
          {format !== "all" && <small className="muted">O formato é estimado pela duração do vídeo.</small>}
          </div>
          <label className="search-check"><input type="checkbox" checked={references} onChange={(event) => {
            const checked = event.target.checked;
            setReferences(checked);
            setVideoDays(checked ? 0 : 30);
          }} /> Apenas referências Creative Commons</label>
          {form.language && <label className="search-check"><input type="checkbox" checked={form.includeUncertainLanguage} onChange={(event) => setForm({ ...form, includeUncertainLanguage: event.target.checked })} /> Incluir resultados com idioma não identificado</label>}
        </details> : <details className="search-advanced">
          <summary>Mais filtros</summary>
          <div className="channel-ranges">
            <fieldset>
              <legend>Atividade e idade</legend>
              <label>Vídeos nos últimos (dias)<input className="input" type="number" required min={1} max={365} value={Number.isNaN(form.days) ? "" : form.days} onChange={(event) => setForm({ ...form, days: event.target.valueAsNumber })} /></label>
              <label>Idade mínima (dias)<input className="input" type="number" required min={0} max={3650} value={Number.isNaN(form.minAgeDays) ? "" : form.minAgeDays} onChange={(event) => setForm({ ...form, minAgeDays: event.target.valueAsNumber })} /></label>
            </fieldset>
          <fieldset>
            <legend>Inscritos do canal</legend>
            <label>Mínimo<input aria-label="Mínimo de inscritos" className="input" type="number" min={0} max={Number.MAX_SAFE_INTEGER} placeholder="Sem mínimo" value={form.minSubs ?? ""} onChange={(event) => setForm({ ...form, minSubs: event.target.value ? event.target.valueAsNumber : null })} /></label>
            <label>Máximo<input aria-label="Máximo de inscritos" className="input" type="number" min={0} max={Number.MAX_SAFE_INTEGER} placeholder="Sem máximo" value={form.maxSubs ?? ""} onChange={(event) => setForm({ ...form, maxSubs: event.target.value ? event.target.valueAsNumber : null })} /></label>
            <small>Deixe em branco para aceitar qualquer quantidade.</small>
          </fieldset>
          </div>
          <div className="search-fields">
          <label>Região de busca (opcional)
            <input className="input" maxLength={2} placeholder="Ex.: BR, US, DE" value={form.region} onChange={(event) => setForm({ ...form, region: event.target.value.toUpperCase() })} />
          </label>
          {fields.map(([key, label, max]) => (
            <label key={key}>{label}
              <input className="input" type="number" required min={1} max={max} value={Number.isNaN(form[key]) ? "" : form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.valueAsNumber })} />
            </label>
          ))}
          </div>
          <label className="search-check"><input type="checkbox" checked={form.requireEvidence} onChange={(event) => setForm({ ...form, requireEvidence: event.target.checked })} /> Exigir evidência pública de monetização</label>
          {form.language && <label className="search-check"><input type="checkbox" checked={form.includeUncertainLanguage} onChange={(event) => setForm({ ...form, includeUncertainLanguage: event.target.checked })} /> Incluir resultados com idioma não identificado</label>}
        </details>}
        <div className="search-footer">
          <span className="search-help">{videosMode ? "Encontre referências para seu próximo vídeo." : "Encontre canais a partir de um tema ou idioma."}</span>
          <button className="btn primary" disabled={busy || loadingMore || !meta.youtubeKey || (!form.query.trim() && (videosMode || !form.language.trim()))}>
            {busy && <span className="spin search-spin" aria-hidden="true" />}
            {busy ? "Buscando…" : videosMode ? "Buscar vídeos" : "Buscar canais"}
          </button>
        </div>
        {busy && <div className="search-progress" role="status"><span className="spin" aria-hidden="true" /><span>{progress}</span></div>}
        {error && <ErrorBox error={error} />}
        {!videosMode && task?.error && !busy && <ErrorBox error={task.error} />}
      </form>
      {chips.length > 0 && <div className="search-chips" aria-label="Filtros selecionados">
        {chips.map(({ label, remove }) => <button type="button" className="btn sm" key={label} disabled={busy} onClick={remove} aria-label={`Remover filtro ${label}`}>{label} <span aria-hidden="true">×</span></button>)}
      </div>}
      {!busy && !videosMode && task?.runId && <div className="search-results"><Candidates key={task.runId} runId={task.runId} days={channelDays} shortlist broaden={broaden} /></div>}
      {!busy && videosMode && videoResult && <section className="search-results" aria-label="Resultados de vídeos" aria-busy={loadingMore}>
        {filtersChanged && <p className="muted">Filtros alterados. Clique em Buscar vídeos para atualizar.</p>}
        {videoResult.items.length ? <>
          <h2 aria-live="polite">{videoResult.items.length} {videoResult.items.length === 1 ? "vídeo encontrado" : "vídeos encontrados"}</h2>
          <div className="discovery-previews">{videoResult.items.map((video) => <VideoTile key={video.videoId} v={video} showPace pacePerDay referenceOnly={videoResult.path.includes("license=cc")} />)}</div>
        </> : <Empty title={videoResult.nextPageToken ? "Nenhum vídeo passou pelos filtros neste lote" : "Nenhum vídeo encontrado"}>
          {!filtersChanged && !videoResult.nextPageToken && (videoDays > 0 && videoDays < 90
            ? <button className="btn" onClick={() => { setVideoDays(90); void search(form, 90); }}>Buscar nos últimos 90 dias</button>
            : <p>Tente um termo mais curto ou inclua vídeos com idioma não identificado.</p>)}
        </Empty>}
        {videoResult.nextPageToken && !filtersChanged && <div className="search-more">
          <button className="btn" type="button" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore && <span className="spin" aria-hidden="true" />}
            {loadingMore ? "Carregando…" : "Carregar mais vídeos"}
          </button>
          {pageError && <ErrorBox error={pageError} />}
        </div>}
      </section>}
    </section>
  );
}

export function DiscoveryPage({ route }: { route: Route }) {
  const { meta, reloadMeta } = useMeta();
  const { version, start } = useTasks();
  const f = useQueryState(route, { run: "" });
  const { data, error, reload } = useApi<{ queries: QueryApi[]; runs: RunApi[] }>(`/api/discovery?v=${version}`);
  const [form, setForm] = useState({ query: "", niche: "", lang: "pt", region: "BR", duration: "any", days: "" });
  const [msg, setMsg] = useState<string | null>(null);

  const add = async () => {
    try {
      await api("/api/discovery/queries", {
        method: "POST",
        body: { ...form, days: form.days ? Number(form.days) : undefined },
      });
      setForm((s) => ({ ...s, query: "" }));
      setMsg(null);
      reload();
      reloadMeta();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const toggle = async (q: QueryApi) => {
    await api(`/api/discovery/queries/${q.id}`, { method: "PATCH", body: { enabled: !q.enabled } });
    reload();
  };
  const remove = async (q: QueryApi) => {
    if (!window.confirm(`Remover a busca “${q.query}”?`)) return;
    await api(`/api/discovery/queries/${q.id}`, { method: "DELETE" });
    reload();
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((s) => ({ ...s, [k]: e.target.value }));

  return (
    <div>
      <SearchBudget/>
      <SearchForm key={JSON.stringify([route.params.get("q"), route.params.get("modo"), route.params.get("license")])} initialQuery={(route.params.get("q") ?? "").slice(0, 200)} initialVideos={route.params.get("modo") !== "canais"} initialReferences={route.params.get("license") === "cc"} />
      <details className="saved-searches section" open={f.get("run") ? true : undefined}>
      <summary>Buscas salvas e histórico</summary>
      <button className="btn" disabled={!meta.youtubeKey} onClick={() => void start("discover")}>Rodar buscas vencidas</button>
      <form
        className="panel pad filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.query.trim()) void add();
        }}
      >
        <input className="input grow" placeholder="Termo, ex.: lendas urbanas brasileiras" value={form.query} onChange={set("query")} aria-label="Termo da busca" />
        <input className="input" style={{ width: 180 }} list="niches-dl" placeholder="Nicho" value={form.niche} onChange={set("niche")} aria-label="Nicho" />
        <datalist id="niches-dl">
          {meta.niches.map((n) => (
            <option key={n.id} value={n.name} />
          ))}
        </datalist>
        <input className="input" style={{ width: 64 }} placeholder="pt" value={form.lang} onChange={set("lang")} aria-label="Idioma (ISO)" title="Idioma, ISO 639-1" />
        <input className="input" style={{ width: 64 }} placeholder="BR" value={form.region} onChange={set("region")} aria-label="Região (ISO)" title="Região, ISO 3166-1" />
        <select className="select" value={form.duration} onChange={set("duration")} aria-label="Duração">
          <option value="any">Qualquer duração</option>
          <option value="medium">4 a 20 min</option>
          <option value="long">Mais de 20 min</option>
          <option value="short">Menos de 4 min</option>
        </select>
        <input className="input" style={{ width: 90 }} type="number" min={1} placeholder="dias" value={form.days} onChange={set("days")} aria-label="Janela em dias" />
        <button className="btn primary" disabled={!form.query.trim()}>
          Salvar busca
        </button>
      </form>
      {msg && <div className="error-box" style={{ marginTop: 10 }}>{msg}</div>}
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <section className="section">
            <div className="section-head">
              <h2>Buscas</h2>
              <span className="hint">repetidas a cada 48 h (regra discoverQueryIntervalHours)</span>
            </div>
            {data.queries.length === 0 ? (
              <Empty title="Nenhuma busca salva" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Ativa</th>
                      <th>Termo</th>
                      <th>Nicho</th>
                      <th>Opções</th>
                      <th className="r">Execuções</th>
                      <th className="r">Canais trazidos</th>
                      <th>Última</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.queries.map((q) => (
                      <tr key={q.id}>
                        <td>
                          <button className={`pill ${q.enabled ? "ok" : ""}`} style={{ cursor: "pointer", background: "transparent" }} onClick={() => void toggle(q)}>
                            {q.enabled ? "ligada" : "desligada"}
                          </button>
                        </td>
                        <td>
                          <b>{q.query}</b>
                        </td>
                        <td className="soft">{q.nicheName ?? "—"}</td>
                        <td className="muted num" style={{ fontSize: 12 }}>
                          {[q.regionCode, q.language, q.videoDuration !== "any" ? q.videoDuration : null, q.publishedWithinDays ? `${q.publishedWithinDays}d` : null].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="r num">{q.runs}</td>
                        <td className="r num">{q.channelsAdded}</td>
                        <td className="muted">{fmtDateTime(q.lastRunAt)}</td>
                        <td className="r">
                          <button className="btn ghost sm danger" onClick={() => void remove(q)}>
                            Remover
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="section">
            <div className="section-head">
              <h2>Histórico</h2>
              <span className="hint">clique numa execução para ver cada canal avaliado e o motivo</span>
            </div>
            {data.runs.length === 0 ? (
              <Empty title="Nenhuma descoberta executada" />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Quando</th>
                      <th>Tipo</th>
                      <th>Origem</th>
                      <th className="r">Canais vistos</th>
                      <th className="r">Novos</th>
                      <th className="r">Consumo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.runs.map((r) => (
                      <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => f.set({ run: f.get("run") === String(r.id) ? null : String(r.id) })}>
                        <td className="num muted">{r.id}</td>
                        <td>{fmtDateTime(r.startedAt)}</td>
                        <td>
                          <span className="pill">{r.kind}</span>
                          {r.dryRun && <span className="pill gold"> simulação</span>}
                          {r.error && <span className="pill bad" title={r.error}> erro</span>}
                        </td>
                        <td className="soft">{r.source}</td>
                        <td className="r num">{r.channelsSeen}</td>
                        <td className="r num">{r.channelsAdded}</td>
                        <td className="r num">{fmt(r.unitsUsed)} {r.searchCallsUsed==null?"· modelo antigo":`un. gerais · ${fmt(r.searchCallsUsed)} buscas`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {f.get("run") && (
              <div style={{ marginTop: 16 }}>
                <h3 style={{ marginBottom: 10 }}>Execução #{f.get("run")}</h3>
                <Candidates key={f.get("run")} runId={Number(f.get("run"))} shortlist={data.runs.some((r) => String(r.id) === f.get("run") && r.source?.startsWith("Busca de canais · ") && !r.dryRun)} />
              </div>
            )}
          </section>
        </>
      )}
      </details>
    </div>
  );
}




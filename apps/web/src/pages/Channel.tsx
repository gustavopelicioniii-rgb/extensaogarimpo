import type { ChannelCard, ChannelDetail, PublicEvidence, SimilarResponse } from "@minerador/core";
import { ChannelRow } from "../rows";
import { EarningsCard, YppCard } from "./Earnings";
import { useEffect, useState } from "react";
import { useMeta } from "../App";
import { Icon, type IconName } from "../Icon";
import { Avatar, Empty, ErrorBox, Face, Gem, LineChart, Loading, useTasks, VideoGrid, VideoTile } from "../components";
import { ago, api, fmt, fmtC, fmtDate, fmtDateTime, fmtSigned, href, qs, useApi, useRoute, ytChannel, ytVideo } from "../lib";

const EVIDENCE_LABELS: Record<PublicEvidence["kind"], string> = {
  "paid-placement": "Promoção paga declarada",
  membership: "Link para clube de membros",
  patreon: "Patreon citado na descrição",
};
const languageNames = new Intl.DisplayNames("pt-BR", { type: "language" });

const PRESENTER: Record<string, string> = {
  sem_apresentador: "sem apresentador",
  narracao_voz: "só narração",
  avatar_animado: "avatar animado",
  rosto_aparece: "rosto aparece",
  incerto: "incerto",
};

const TABS = [
  ["geral", "Visão geral", "home"], ["videos", "Vídeos", "play"], ["parecidos", "Parecidos", "channels"],
  ["ganhos", "Ganhos", "chart"], ["ajustes", "Notas e ajustes", "gear"],
] as const satisfies readonly [string, string, IconName][];
/** Abas antigas (antes do redesign) continuam abrindo o conteúdo equivalente. */
export const LEGACY_CHANNEL_TABS: Record<string, string> = {
  desempenho: "geral", audiencia: "ganhos", palavras: "videos", estrategia: "ajustes", concorrentes: "parecidos", ideias: "ajustes",
};
export const channelTab = (raw: string | null): string => {
  const key = raw ? LEGACY_CHANNEL_TABS[raw] ?? raw : "geral";
  return TABS.some(([id]) => id === key) ? key : "geral";
};

export function ChannelFinder({ id }: { id?: string }) {
  const route = useRoute();
  const query = route.params.get("q") ?? "";
  const [input, setInput] = useState(() => query || (id ? ytChannel(id) : ""));
  const { version } = useTasks();
  const { data, error, loading } = useApi<{ items: ChannelCard[] }>(id ? null : `/api/channel-analysis/search${qs({ q: query, v: version })}`);
  useEffect(() => {
    if (!id && query && !loading && data?.items.length === 1) window.location.replace(href(`/canal/${data.items[0]!.channelId}`));
  }, [id, query, loading, data]);
  return <>
    <header className="config-header analysis-header">
      <h1><Icon name="trend" />Análise de Canal</h1>
      <p>Compare desempenho, formatos, evolução e oportunidades nos canais coletados pelo Garimpo.</p>
    </header>
    <form className="analysis-search" onSubmit={(event) => {
      event.preventDefault();
      if (input.trim()) window.location.hash = href("/analise", { q: input.trim() });
    }}>
      <div className="analysis-search-field"><Icon name="link" /><input aria-label="Nome, ID ou link do YouTube" type="search" value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder="Cole o link do YouTube ou busque pelo nome do canal" required /></div>
      <button className="btn primary" type="submit"><Icon name="search" />Analisar canal</button>
    </form>
    {!id && (error ? <ErrorBox error={error} /> : loading ? <Loading /> : data?.items.length ? (
      <section className="panel pad analysis-choices">
        <h2>{query ? "Canais encontrados" : "Escolha um canal da base"}</h2>
        {data.items.map((channel) => <a className="chan" key={channel.channelId} href={href(`/canal/${channel.channelId}`)}>
          <Avatar src={channel.avatarUrl} /><strong>{channel.title}</strong><span className="muted">{channel.handle}</span><Icon name="arrow" />
        </a>)}
      </section>
    ) : <Empty title="Nenhum canal da base encontrado"><a className="btn" href={href("/descoberta")}>Descobrir canais</a></Empty>)}
  </>;
}

function AnalysisMetric({ icon, label, value, detail }: { icon: IconName; label: string; value: string; detail?: string }) {
  return <div className="analysis-metric"><Icon name={icon} /><div><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div></div>;
}

function Evolution({ data }: { data: ChannelDetail }) {
  const [metric, setMetric] = useState<"totalViews" | "subs">("totalViews");
  const [days, setDays] = useState(30);
  const end = Date.parse(data.series.at(-1)?.takenAt ?? "");
  const points = data.series.flatMap((point) => {
    const t = Date.parse(point.takenAt);
    const v = point[metric];
    return t >= end - days * 86_400_000 && v !== null ? [{ t, v }] : [];
  });
  return <section className="panel analysis-card">
    <div className="analysis-card-head"><h2><Icon name="trend" />Evolução do canal</h2>
      <div className="analysis-controls">
        <div className="seg" role="group" aria-label="Métrica do gráfico">
          <button type="button" className={metric === "totalViews" ? "on" : ""} aria-pressed={metric === "totalViews"} onClick={() => setMetric("totalViews")}>Visualizações</button>
          <button type="button" className={metric === "subs" ? "on" : ""} aria-pressed={metric === "subs"} onClick={() => setMetric("subs")}>Inscritos</button>
        </div>
        <select className="select" aria-label="Período do gráfico" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 30, 90].map((period) => <option key={period} value={period}>Últimos {period} dias</option>)}
        </select>
      </div>
    </div>
    <LineChart key={`${metric}:${days}`} points={points} label={metric === "subs" ? "Inscritos" : "Visualizações acumuladas"} height={183} />
  </section>;
}

export function ChannelPage({ id }: { id: string }) {
  const { meta, reloadMeta } = useMeta();
  const route = useRoute();
  const { version, start, tasks } = useTasks();
  const { data, error, reload } = useApi<ChannelDetail>(`/api/channels/${encodeURIComponent(id)}?analysis=1&v=${version}`);
  const tab = channelTab(route.params.get("aba"));
  const { data: similar } = useApi<SimilarResponse>(tab === "parecidos" ? `/api/channels/${encodeURIComponent(id)}/similar?limit=8&v=${version}` : null);
  const [note, setNote] = useState("");
  const [niche, setNiche] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  if (error) return <><ChannelFinder key={id} id={id} /><ErrorBox error={error} /></>;
  if (!data) return <><ChannelFinder key={id} id={id} /><Loading h={300} /></>;
  const c = data.channel;
  const refreshing = tasks.some((t) => t.kind === "refresh-channel" && t.label.endsWith(c.channelId) && (t.status === "running" || t.status === "queued"));

  const act = async (fn: () => Promise<unknown>, alsoMeta = false) => {
    setBusy(true);
    setActionError("");
    try {
      await fn();
      reload();
      if (alsoMeta) reloadMeta();
    } catch (error) {
      setActionError((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
    return true;
  };
  const setFace = (value: boolean | null) => act(() => api(`/api/channels/${c.channelId}/faceless`, { method: "POST", body: { value } }));
  const saveNiche = () => act(() => api(`/api/channels/${c.channelId}/niche`, { method: "POST", body: { name: niche ?? "" } }), true).then((ok) => { if (ok) setNiche(null); });
  const toggleFolder = (folderId: number, member: boolean) =>
    act(
      () =>
        member
          ? api(`/api/folders/${folderId}/channels/${c.channelId}`, { method: "DELETE" })
          : api(`/api/folders/${folderId}/channels`, { method: "POST", body: { channelId: c.channelId } }),
      true,
    );
  const addNote = () => act(() => api(`/api/channels/${c.channelId}/notes`, { method: "POST", body: { text: note } })).then((ok) => { if (ok) setNote(""); });

  const channelPath = `/canal/${c.channelId}`;
  const active = tab;
  const top = data.analysis?.mostViewed.length ? data.analysis.mostViewed : data.topVideos;
  const reference = top[0];
  const topic = data.analysis?.keywords[0]?.word ?? c.subniche ?? c.nicheName;
  const format = data.analysis?.formats.find((item) => item.videos >= 2);
  const ideas = [
    ...(topic ? [{ title: `Tema para explorar · ${topic}`, detail: "Use os termos e os títulos do canal como ponto de partida.", link: href("/descoberta", { modo: "videos", q: topic.slice(0, 200) }) }] : []),
    ...(format ? [{ title: `Formato para testar · ${format.name}`, detail: `${fmtC(format.medianViews)} views medianas em ${format.videos} vídeos da amostra.`, link: href(channelPath, { aba: "videos" }) }] : []),
    ...(reference ? [{ title: "Título e capa de referência", detail: reference.title, link: href("/moldes", { video: reference.videoId }) }] : []),
  ];
  const opportunities = <section className="panel analysis-card">
    <div className="analysis-card-head"><h2><Icon name="sparkle" />Oportunidades para modelagem</h2></div>
    {ideas.length ? <ul className="analysis-list">{ideas.map((idea) => <li key={idea.title}><Icon name="sparkle" /><div><strong>{idea.title}</strong><small>{idea.detail}</small></div><a className="btn sm" href={idea.link}>Ver referência</a></li>)}</ul>
      : <p className="muted">As referências aparecem após a coleta dos vídeos do canal.</p>}
  </section>;
  const favorite = data.folders.find((folder) => folder.name === "Favoritos");
  const favoriteChannel = () => favorite ? toggleFolder(favorite.id, favorite.member) : act(async () => {
    const folder = await api<{ id: number }>("/api/folders", { method: "POST", body: { name: "Favoritos" } });
    await api(`/api/folders/${folder.id}/channels`, { method: "POST", body: { channelId: c.channelId } });
  }, true);
  return (
    <div className="channel-analysis">
      <ChannelFinder key={id} id={id} />
      <section className="panel analysis-profile" aria-label="Resumo do canal">
        <div className="analysis-identity"><Avatar src={c.avatarUrl} lg /><div>
          <h2><a href={ytChannel(c.channelId)} target="_blank" rel="noreferrer">{c.title}</a></h2>
          <p>{c.handle ?? c.channelId}</p>
          <p className="muted">{[c.nicheName, c.country].filter(Boolean).join(" · ") || "Canal da base"}</p>
        </div></div>
        <AnalysisMetric icon="user" label="Inscritos" value={c.subsHidden ? "Ocultos" : fmtC(c.subs)} />
        <AnalysisMetric icon="play" label="Vídeos" value={fmt(c.videoCount)} />
        <AnalysisMetric icon="trend" label="Views totais" value={fmtC(c.totalViews)} />
        <AnalysisMetric icon="bolt" label="Maior outlier · 30 dias" value={c.maxOutlier30d == null ? "—" : `${c.maxOutlier30d.toFixed(1)}×`} />
        <button className="btn analysis-favorite" disabled={busy} aria-pressed={Boolean(favorite?.member)} onClick={() => void favoriteChannel()}><Icon name="bookmark" />{favorite?.member ? "Salvo" : "Favoritar"}</button>
      </section>
      <nav className="settings-nav config-tabs analysis-tabs" aria-label="Seções da análise">
        {TABS.map(([key, name, icon]) => <a key={key} href={href(channelPath, { aba: key === "geral" ? null : key })} aria-current={active === key ? "page" : undefined}><Icon name={icon} />{name}</a>)}
      </nav>
      {actionError && <ErrorBox error={actionError} />}
      {active === "geral" && <>
        <div className="analysis-kpis">
          <AnalysisMetric icon="trend" label="Visualizações · 30 dias" value={fmtSigned(c.viewsGrowth30d)} detail={c.viewsGrowth30d == null ? "Histórico insuficiente" : "Variação registrada"} />
          <AnalysisMetric icon="user" label="Inscritos · 30 dias" value={fmtSigned(c.subsGrowth30d)} detail={c.subsGrowth30d == null ? "Histórico insuficiente" : "Variação registrada"} />
          <AnalysisMetric icon="play" label="Vídeos publicados · 30 dias" value={fmt(c.uploadsLast30d)} />
          <AnalysisMetric icon="bolt" label="Mediana de vídeos longos" value={fmtC(c.medianViewsLong)} detail={c.medianViewsShort != null ? `Shorts: ${fmtC(c.medianViewsShort)} de mediana` : "Sem Shorts suficientes para mediana"} />
        </div>
        <div className="analysis-middle">
          <Evolution data={data} />
          <section className="panel analysis-card">
            <div className="analysis-card-head"><h2><Icon name="bolt" />Principais insights</h2></div>
            <ul className="analysis-list">
              <li><Icon name="trend" /><div><strong>Tração recente</strong><small>{c.viewsGrowth7d == null ? "Ainda sem comparação em 7 dias." : `${fmtSigned(c.viewsGrowth7d)} visualizações em 7 dias.`}</small></div></li>
              <li><Icon name="clock" /><div><strong>Frequência de publicação</strong><small>{c.uploadIntervalDays == null ? "Ainda sem intervalo calculado." : `Em média, um vídeo a cada ${c.uploadIntervalDays.toFixed(1)} dias.`}</small></div></li>
              {format && <li><Icon name="play" /><div><strong>Melhor faixa na amostra</strong><small>{format.name} · {fmtC(format.medianViews)} views medianas.</small></div></li>}
              {topic && <li><Icon name="search" /><div><strong>Tema recorrente</strong><small>{topic}</small></div></li>}
            </ul>
          </section>
        </div>
        <div className="analysis-bottom">
          <section className="panel analysis-card">
            <div className="analysis-card-head"><h2><Icon name="play" />Vídeos com melhor desempenho</h2><a href={href(channelPath, { aba: "videos" })}>Ver todos →</a></div>
            {top.length ? <div className="analysis-videos">{top.slice(0, 3).map((video) => <VideoTile key={video.videoId} v={video} hideChannel compact />)}</div> : <Empty title="Sem vídeos coletados" />}
          </section>
          {opportunities}
        </div>
      </>}
      {active === "ganhos" && <>
      <EarningsCard earnings={data.earnings} />
      <YppCard ypp={data.ypp} />
      <section className="panel pad section channel-signals">
        <div>
          <h2>Idioma e país</h2>
          <p>{data.signals.language ? languageNames.of(data.signals.language) : "Idioma incerto"}</p>
          <p className="muted">Amostra de {data.signals.sampleSize} vídeos recentes. {Object.entries(data.signals.audioCounts)
            .map(([code, count]) => `${languageNames.of(code)} (${count})`).join(" · ") || "Áudio sem idioma informado."}</p>
          <p className="muted">País declarado no YouTube · {c.country ?? "Não informado"}</p>
        </div>
        <div>
          <h2>Evidências de monetização</h2>
          {data.signals.evidence.length ? (
            <ul>{data.signals.evidence.map((e) => (
              <li key={e.kind}><a href={ytVideo(e.videoId)} target="_blank" rel="noreferrer">{EVIDENCE_LABELS[e.kind]}</a> · {fmtDate(e.publishedAt)}</li>
            ))}</ul>
          ) : <p className="muted">Nenhuma evidência pública nos vídeos coletados. Atualize o canal para consultar os dados mais recentes.</p>}
          <p className="muted">Receita real, moeda de pagamento e público-alvo · Não verificados. A faixa acima é estimativa.</p>
        </div>
      </section>

      </>}
      {active === "ajustes" && <section className="section two">
        <div className="panel analysis-card">
          <h2>Estratégia e coleta</h2>
          <div className="chan-tags"><Gem rarity={c.rarity} /><Face value={c.isFaceless} source={c.facelessSource} /></div>
          <p>{c.description ?? "Canal sem descrição coletada."}</p>
          {c.contentFormat && <p>Formato: {c.contentFormat}</p>}
          {c.presenter && <p>Apresentação: {PRESENTER[c.presenter] ?? c.presenter}</p>}
          {c.facelessReason && <p className="muted">{c.facelessReason}</p>}
          <button className="btn primary" disabled={!meta.youtubeKey || refreshing || busy} onClick={() => void act(() => start({ channelId: c.channelId }))}>{refreshing ? "Atualizando…" : "Atualizar canal"}</button>
        </div>
        <div className="panel pad" style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <div>
            <h3 style={{ marginBottom: 8 }}>Sem rosto?</h3>
            <div className="seg">
              <button className={c.isFaceless === true && c.facelessSource === "manual" ? "on" : ""} disabled={busy} onClick={() => void setFace(true)}>
                Sim
              </button>
              <button className={c.isFaceless === false && c.facelessSource === "manual" ? "on" : ""} disabled={busy} onClick={() => void setFace(false)}>
                Não
              </button>
              <button className={c.facelessSource !== "manual" ? "on" : ""} disabled={busy} onClick={() => void setFace(null)}>
                Deixar com a IA
              </button>
            </div>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Nicho</h3>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input grow"
                list="niche-list"
                value={niche ?? c.nicheName ?? ""}
                placeholder="Sem nicho"
                onChange={(e) => setNiche(e.target.value)}
                aria-label="Nicho do canal"
              />
              <datalist id="niche-list">
                {meta.niches.map((n) => (
                  <option key={n.id} value={n.name} />
                ))}
              </datalist>
              <button className="btn sm" style={{ height: 34 }} disabled={busy || niche === null} onClick={() => void saveNiche()}>
                Salvar
              </button>
            </div>
          </div>
          <div>
            <h3 style={{ marginBottom: 8 }}>Pastas</h3>
            {data.folders.length === 0 ? (
              <a className="muted" href={href("/pastas")} style={{ fontSize: 12 }}>
                Crie uma pasta para salvar canais →
              </a>
            ) : (
              <div className="folder-toggles">
                {data.folders.map((f) => (
                  <button key={f.id} className={f.member ? "on" : ""} disabled={busy} onClick={() => void toggleFolder(f.id, f.member)}>
                    {f.member ? "✓ " : "+ "}
                    {f.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <dl className="kv">
            <dt>Vídeos</dt>
            <dd className="num">{fmt(c.videoCount)}</dd>
            <dt>Views</dt>
            <dd className="num">{fmt(c.totalViews)}</dd>
            <dt>País</dt>
            <dd>{c.country ?? "—"}</dd>
            <dt>Coletado</dt>
            <dd>
              {ago(c.lastRefreshedAt)}
              {c.refreshIntervalHours ? <span className="muted"> · a cada {fmt(c.refreshIntervalHours)} h</span> : null}
            </dd>
          </dl>
        </div>
      </section>}

      {active === "videos" && <>
      <section className="section"><div className="section-head"><h2>Mais vistos da base</h2></div><VideoGrid items={top} hideChannel /></section>
      <section className="section">
        <div className="section-head">
          <h2>Vídeos que mais passaram do normal</h2>
        </div>
        {data.topVideos.length ? <VideoGrid items={data.topVideos} hideChannel /> : <Empty title="Sem vídeos coletados" />}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Mais recentes</h2>
        </div>
        <VideoGrid items={data.recentVideos} hideChannel />
      </section>

      </>}
      {active === "videos" && <section className="panel analysis-card section">
        <h2>Palavras-chave dos vídeos</h2>
        {data.analysis?.keywords.length ? <div className="chan-tags">{data.analysis.keywords.map(({ word, videos }) =>
          <a className="pill" key={word} href={href("/descoberta", { modo: "videos", q: word.slice(0, 200) })}>{word} · {videos}</a>)}</div> : <p className="muted">Nenhuma tag informada nos vídeos coletados.</p>}
      </section>}
      {active === "parecidos" && <section className="section">
        <div className="section-head">
          <h2>Parecidos na sua base</h2>
          <a className="hint" href={href(`/canal/${c.channelId}/parecidos`)}>
            ver todos{similar ? ` os ${fmt(similar.total)}` : ""} com filtros →
          </a>
        </div>
        {similar && similar.rows.length > 0 ? (
          <div className="crow-list">
            {similar.rows.map((r) => (
              <ChannelRow key={r.channelId} row={r} label={`${Math.round((r.similarity ?? 0) * 100)}%`} />
            ))}
          </div>
        ) : (
          <Empty title="Nenhum parecido ainda">
            <p>A base cresce com a Descoberta.</p>
          </Empty>
        )}
      </section>}
      {active === "ajustes" && <>
      {c.aiSummary && <section className="panel analysis-card section"><h2>Análise da IA</h2><p>{c.aiSummary}</p></section>}
      {c.aiError && <ErrorBox error={c.aiError} />}
      <section className="section">
        <div className="section-head">
          <h2>Notas</h2>
        </div>
        <div className="notes">
          <div style={{ display: "flex", gap: 8 }}>
            <textarea className="input grow" rows={2} placeholder="O que modelar, ideias de título…" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nova nota" />
            <button className="btn" disabled={busy || !note.trim()} onClick={() => void addNote()}>
              Salvar nota
            </button>
          </div>
          {data.notes.map((n) => (
            <div className="note" key={n.id}>
              <div>
                <div style={{ whiteSpace: "pre-wrap" }}>{n.text}</div>
                <time>{fmtDateTime(n.createdAt)}</time>
              </div>
              <button className="btn ghost sm danger" aria-label="Apagar nota" onClick={() => void act(() => api(`/api/notes/${n.id}`, { method: "DELETE" }))}>
                Apagar
              </button>
            </div>
          ))}
        </div>
      </section></>}
    </div>
  );
}

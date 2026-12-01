import type { Overview, RadarFeed } from "@minerador/core";
import { useMeta } from "../App";
import { Icon, type IconName } from "../Icon";
import { VideoHighlights } from "../VideoHighlights";
import { Avatar, Empty, ErrorBox, Loading, useTasks, VideoTile } from "../components";
import { ago, fmt, fmtC, fmtSigned, fmtUsd, href, useApi } from "../lib";

function Metric({ icon, label, value, detail }: { icon: IconName; label: string; value: string; detail: string }) {
  return <div className="home-metric">
    <span className="metric-icon"><Icon name={icon} /></span>
    <div><dt>{label}</dt><dd className="num">{value}</dd><span>{detail}</span></div>
  </div>;
}

export function TodayPage() {
  const { version, start, tasks } = useTasks();
  const { meta } = useMeta();
  const { data, error } = useApi<Overview>(`/api/overview?v=${version}`);
  const { data: radar, error: radarError } = useApi<RadarFeed>(`/api/radar?v=${version}`);
  const spotlight = radar?.videos[0];
  const busy = tasks.some((t) => t.status === "queued" || t.status === "running");

  return <div className="home">
    <header className="home-hero">
      <div className="hero-copy">
        <div className="eyebrow">Tendências do YouTube</div>
        <h1>Encontre sua próxima ideia.</h1>
        <p>Vídeos em alta e canais em crescimento para inspirar seu próximo conteúdo.</p>
        <div className="hero-actions">
          <a className="btn primary" href={href("/oportunidades")}><Icon name="sparkle" /> Quero criar um canal</a><a className="btn" href={href("/acompanhar")}>Acompanhar minhas referências</a>
        </div>
      </div>
    </header>

    {error && <ErrorBox error={error} />}
    {!data && !error && <Loading h={106} />}
    {data && <dl className="home-metrics" aria-label="Visão geral">
      <Metric icon="channels" label="Canais na base" value={fmt(data.counts.channels)} detail={`${fmt(data.counts.faceless)} identificados sem rosto`} />
      <Metric icon="play" label="Vídeos analisados" value={fmt(data.counts.videos)} detail={`Última coleta ${ago(data.lastRefreshAt)}`} />
      <Metric icon="trend" label="Maior ritmo nos destaques" value={fmtC(spotlight?.vph ?? spotlight?.vphLifetime)} detail={spotlight?.vph == null ? "Views/h · média desde a publicação" : "Views/h entre as últimas coletas"} />
    </dl>}

    <section className="section home-shelf">
      <div className="section-head"><h2>Nichos em alta no momento</h2></div>
      {radarError ? <ErrorBox error={radarError} /> : !radar ? <Loading h={140} /> : radar.topics.length
        ? <div className="collection-grid">{radar.topics.slice(0, 4).map((topic) => (
          <a className="collection-card" key={topic.nicheId ?? topic.name} href={topic.nicheId === null
            ? href("/descoberta", { modo: "videos", q: topic.name })
            : href("/canais", { niche: topic.nicheId })}>
            {topic.cover && <img src={topic.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />}
            <span className="collection-card-copy"><strong>{topic.name}</strong><span>{fmtC(topic.pace)} views/h · {topic.count} {topic.count === 1 ? "vídeo" : "vídeos"}</span></span>
          </a>
        ))}</div>
        : <Empty title={radar.completedAt ? "Nenhum nicho nesta coleta" : "Aguardando a primeira varredura"} />}
    </section>

    <section className="section home-shelf">
      <div className="section-head">
        <div><h2>Vídeos bombando agora</h2>{radar?.completedAt && <p>Última varredura {ago(radar.completedAt)}</p>}</div>
        <a className="shelf-link" href={href("/videos", { aba: "radar" })}>Ver mais vídeos <Icon name="arrow" /></a>
      </div>
      {radarError ? <ErrorBox error={radarError} /> : !radar ? <Loading h={170} /> : radar.videos.length
        ? <div className="home-video-grid">{radar.videos.slice(0, 4).map((video) => <VideoTile key={video.videoId} v={video} showPace />)}</div>
        : <Empty title={radar.completedAt ? "Nenhum vídeo nesta coleta" : "Aguardando a primeira varredura"}>
          <a href={href("/configuracoes", { secao: "alertas" })}>Ver status da coleta</a>
        </Empty>}
    </section>

    <details className="panel home-more"><summary>Mais oportunidades da sua base</summary>
    <VideoHighlights folders={meta.folders} />

    {data && <>
      <section className="section home-shelf">
        <div className="section-head">
          <div><h2>TOP 10 do dia</h2><p>Ranking por outlier, recência e tamanho do canal. Sem Shorts.</p></div>
        </div>
        {data.top.length ? <div className="home-video-grid">{data.top.map((v, index) => <VideoTile key={v.videoId} v={v} showPace rank={index + 1} />)}</div> : <Empty title="Nenhum outlier recente na base" />}
      </section>
      <section className="section home-shelf">
        <div className="section-head"><h2>Canais novos crescendo</h2><a className="shelf-link" href={href("/canais", { maxAge: 90, sort: "growth" })}>Ver canais <Icon name="arrow" /></a></div>
        {data.newChannels.length ? <div className="home-channel-grid">{data.newChannels.map((c) => (
          <a key={c.channelId} className="panel pad" href={href(`/canal/${c.channelId}`)}>
            <span className="chan"><Avatar src={c.avatarUrl} /><strong>{c.title}</strong></span>
            <span className="vmeta">{fmtC(c.subs)} inscritos · {fmt(c.ageDays)} dias{c.subsGrowth7d !== null && ` · ${fmtSigned(c.subsGrowth7d)} em 7 d`}</span>
          </a>
        ))}</div> : <Empty title="Nenhum canal com até 30 dias" />}
      </section>
      <details className="section panel pad home-maintenance">
        <summary>Coleta e classificação</summary>
        <p className="muted">IA {fmtUsd(data.aiCostToday)} hoje · {fmtUsd(data.aiCost30d)} em 30 dias</p>
        <div className="hero-actions">
          <button className="btn" disabled={!meta.youtubeKey || busy} onClick={() => void start("refresh-due")}>Atualizar vencidos</button>
          <button className="btn" disabled={!meta.youtubeKey || busy} onClick={() => void start("discover")}>Rodar buscas salvas</button>
          <button className="btn" disabled={!(meta.aiAvailable ?? meta.claudeKey) || busy} onClick={() => void start("classify")}>Classificar com IA</button>
        </div>
      </details>
    </>}
    </details>
  </div>;
}


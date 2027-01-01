import type { Overview, RadarFeed } from "@minerador/core";
import { useState } from "react";
import { useMeta } from "../App";
import { Icon } from "../Icon";
import { RadarNotice } from "../Radar";
import { VideoHighlights } from "../VideoHighlights";
import { Avatar, Empty, ErrorBox, Loading, useTasks, VideoGrid, VideoTile } from "../components";
import { ago, fmt, fmtC, fmtSigned, fmtUsd, href, useApi } from "../lib";

const today = () => new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

/** Relatório do dia: o que rendeu na base, os canais novos que crescem e o que o radar trouxe. */
export function TodayPage() {
  const { version, start, tasks } = useTasks();
  const { meta } = useMeta();
  const { data, error } = useApi<Overview>(`/api/overview?v=${version}`);
  const { data: radar, error: radarError } = useApi<RadarFeed>(`/api/radar?v=${version}`);
  // Os destaques dos canais salvos só são consultados quando a pessoa abre a seção.
  const [more, setMore] = useState(false);
  const busy = tasks.some((t) => t.status === "queued" || t.status === "running");

  return <div className="nx-home">
    <header className="nx-home-head">
      <div>
        <h1 className="nx-section-title">Relatório do dia</h1>
        <p className="nx-sub-line">{today()}{data?.lastRefreshAt ? ` · base atualizada ${ago(data.lastRefreshAt)}` : ""}</p>
      </div>
      <div className="nx-home-actions">
        <a className="nx-btn" href={href("/acompanhar")}><Icon name="bell" /> Pesquisas acompanhadas</a>
        <a className="nx-btn primary" href={href("/oportunidades")}><Icon name="sparkle" /> Quero criar um canal</a>
      </div>
    </header>

    {error && <ErrorBox error={error} />}

    <section>
      <div className="nx-home-sec"><h2 className="nx-h2">Outliers do dia{" "}<small>por outlier, recência e tamanho do canal</small></h2><a className="nx-link" href={href("/videos", { aba: "base" })}>Ver todos <Icon name="arrow" /></a></div>
      {!data ? !error && <Loading kind="videos" n={8} /> : data.top.length
        ? <div className="vt-grid">{data.top.map((v, index) => <VideoTile key={v.videoId} v={v} showPace rank={index + 1} />)}</div>
        : <Empty title="Nenhum outlier recente na base" />}
    </section>

    <section>
      <div className="nx-home-sec"><h2 className="nx-h2">Canais novos crescendo</h2><a className="nx-link" href={href("/canais", { maxAge: 90, sort: "growth" })}>Ver canais <Icon name="arrow" /></a></div>
      {!data ? !error && <Loading kind="rows" n={3} /> : data.newChannels.length ? <div className="nx-new-grid">{data.newChannels.map((c) => (
        <a key={c.channelId} className="nx-new-chan" href={href(`/canal/${c.channelId}`)}>
          <Avatar src={c.avatarUrl} />
          <span><b>{c.title}</b><small>{fmtC(c.subs)} inscritos · {fmt(c.ageDays)} dias{c.subsGrowth7d !== null && ` · ${fmtSigned(c.subsGrowth7d)} em 7 d`}</small></span>
        </a>
      ))}</div> : <Empty title="Nenhum canal com até 30 dias" />}
    </section>

    {radarError && <ErrorBox error={radarError} />}
    {radar && (radar.topics.length > 0 || radar.videos.length > 0 ? <>
      {radar.topics.length > 0 && <section>
        <div className="nx-home-sec"><h2 className="nx-h2">Nichos em alta no radar</h2><a className="nx-link" href={href("/nichos")}>Explorar nichos <Icon name="arrow" /></a></div>
        <div className="collection-grid">{radar.topics.slice(0, 4).map((topic) => (
          <a className="collection-card" key={topic.nicheId ?? topic.name} href={topic.nicheId === null
            ? href("/descoberta", { modo: "videos", q: topic.name })
            : href("/canais", { niche: topic.nicheId })}>
            {topic.cover && <img src={topic.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />}
            <span className="collection-card-copy"><strong>{topic.name}</strong><span>{fmtC(topic.pace)} views/h · {topic.count} {topic.count === 1 ? "vídeo" : "vídeos"}</span></span>
          </a>
        ))}</div>
      </section>}
      {radar.videos.length > 0 && <section>
        <div className="nx-home-sec"><h2 className="nx-h2">Do seu radar{" "}{radar.completedAt && <small>varredura {ago(radar.completedAt)}</small>}</h2><a className="nx-link" href={href("/videos", { aba: "radar" })}>Ver mais <Icon name="arrow" /></a></div>
        <VideoGrid items={radar.videos.slice(0, 4)} showPace />
      </section>}
    </> : <RadarNotice data={radar} />)}

    <details className="home-more" onToggle={(e) => setMore(e.currentTarget.open)}>
      <summary>Destaques dos canais salvos</summary>
      {more && <VideoHighlights folders={meta.folders} />}
    </details>
    {data && <details className="home-maintenance">
      <summary>Coleta e classificação</summary>
      <p className="muted">IA {fmtUsd(data.aiCostToday)} hoje · {fmtUsd(data.aiCost30d)} em 30 dias</p>
      <div className="nx-home-actions">
        <button className="nx-btn" disabled={!meta.youtubeKey || busy} onClick={() => void start("refresh-due")}>Atualizar vencidos</button>
        <button className="nx-btn" disabled={!meta.youtubeKey || busy} onClick={() => void start("discover")}>Rodar buscas salvas</button>
        <button className="nx-btn" disabled={!(meta.aiAvailable ?? meta.claudeKey) || busy} onClick={() => void start("classify")}>Classificar com IA</button>
      </div>
    </details>}
  </div>;
}

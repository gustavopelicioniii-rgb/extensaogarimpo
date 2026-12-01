import { useState } from "react";
import { titleToQuery, type NicheRowApi, type RadarFeed } from "@minerador/core";
import { Icon } from "../Icon";
import { Empty, ErrorBox, Loading, useTasks } from "../components";
import { fmt, fmtC, fmtDateTime, href, qs, useApi, ytVideo } from "../lib";

type Topic = RadarFeed["topics"][number];

function topicSearch(topic: Topic, videos = false) {
  const reference = topic.references[0];
  const query = (reference && titleToQuery(reference.title)) || topic.name;
  return href("/descoberta", { q: query.slice(0, 200), modo: videos ? "videos" : null });
}

const PHASE: Record<string, [string, string]> = {
  nascendo: ["Nascendo", "Poucos canais e muitos novos na base."],
  crescendo: ["Crescendo", "Canais novos e vídeos acima da média."],
  estavel: ["Estável", "Sem sinal forte de crescimento na base."],
  lotado: ["Lotado", "Muitos canais, poucos novos ou outliers baixos."],
  poucos_dados: ["Poucos dados", "Menos de 3 canais na base."],
};

function TopicCard({ topic }: { topic: Topic }) {
  return <article className="panel explore-card">
    <a className="explore-cover" href={topicSearch(topic, true)} aria-label={`Buscar vídeos de ${topic.name}`}>
      {topic.cover && <img src={topic.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />}
    </a>
    <div className="explore-card-body">
      <h3>{topic.name}</h3>
      <div className="explore-signals"><strong>{fmtC(topic.pace)} views/h</strong><span>{topic.channels} {topic.channels === 1 ? "canal na amostra" : "canais na amostra"}</span></div>
      <details>
        <summary>Referências para modelar</summary>
        <ul>{topic.references.map((video) => <li key={video.videoId}>
          <a href={ytVideo(video.videoId)} target="_blank" rel="noreferrer">{video.title}</a>
          <div className="video-produce">
            <a href={href("/moldes", { video: video.videoId })}>Modelar título</a>
            <a href={href("/thumbs", { video: video.videoId })}>Modelar capa</a>
          </div>
        </li>)}</ul>
      </details>
    </div>
  </article>;
}

export function NichesPage() {
  const { version } = useTasks();
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [language, setLanguage] = useState("");
  const [days, setDays] = useState("7");
  const [sort, setSort] = useState("pace");
  const [minChannels, setMinChannels] = useState(1);
  const { data, error } = useApi<{ items: NicheRowApi[] }>(`/api/niches?v=${version}`);
  const { data: radar, error: radarError, loading } = useApi<RadarFeed>(`/api/radar${qs({ v: version, country, language, days })}`);
  const search = query.trim().toLocaleLowerCase("pt-BR");
  const topics = (radar?.topics ?? [])
    .filter((topic) => topic.channels >= minChannels && [topic.name, ...topic.references.map((video) => video.title)]
      .some((text) => text.toLocaleLowerCase("pt-BR").includes(search)))
    .sort((a, b) => sort === "channels" ? b.channels - a.channels || b.pace - a.pace : b.pace - a.pace || b.channels - a.channels);
  const featured = topics[0];
  const opportunities = topics.filter((topic) => topic.channels <= 2 && topic.pace > 0).slice(0, 4);

  return (
    <div className="explore-niches">
      <header className="config-header analysis-header">
        <h1><Icon name="grid" />Explorar Nichos</h1>
        <p>Encontre temas em alta para o seu próximo canal.</p>
      </header>
      <div className="explore-filters" role="group" aria-label="Filtros de nichos">
        <label className="analysis-search-field"><Icon name="search" /><input type="search" aria-label="Buscar nicho ou palavra-chave" placeholder="Buscar nicho ou palavra-chave" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <select className="select" aria-label="País do canal" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">Todos os países</option><option value="BR">Brasil</option><option value="US">Estados Unidos</option>
        </select>
        <select className="select" aria-label="Idioma do áudio" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">Todos os idiomas</option><option value="pt">Português</option><option value="en">Inglês</option>
        </select>
        <select className="select" aria-label="Idade dos vídeos na coleta" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="1">Últimas 24 horas</option><option value="3">Últimos 3 dias</option><option value="7">Últimos 7 dias</option>
        </select>
        <details className="explore-more"><summary className="btn"><Icon name="settings" />Mais filtros</summary>
          <label>Mínimo de canais
            <select className="select" value={minChannels} onChange={(e) => setMinChannels(Number(e.target.value))}>
              <option value="1">1 canal</option><option value="2">2 canais</option><option value="3">3 canais</option>
            </select>
          </label>
        </details>
      </div>
      {radar?.completedAt && <p className="explore-updated muted">Coleta de {fmtDateTime(radar.completedAt)} · {radar.scanned} canais analisados</p>}
      {radarError ? <ErrorBox error={radarError} /> : loading ? <Loading h={220} /> : featured ? <>
        <section className="panel explore-feature" aria-labelledby="featured-niche">
          {featured.cover && <img src={featured.cover} alt="" referrerPolicy="no-referrer" />}
          <div>
            <span className="eyebrow">Nicho em destaque</span>
            <h2 id="featured-niche">{featured.name}</h2>
            {featured.references[0] && <p>{featured.references[0].title}</p>}
            <div className="explore-feature-actions">
              <a className="btn primary" href={topicSearch(featured, true)}>Analisar nicho <Icon name="arrow" /></a>
              <span><Icon name="trend" /> {fmtC(featured.pace)} views/h</span>
              <span><Icon name="channels" /> {featured.channels} {featured.channels === 1 ? "canal na amostra" : "canais na amostra"}</span>
            </div>
          </div>
        </section>
        <section className="explore-trends" aria-labelledby="niche-ideas">
          <div className="explore-section-head">
            <h2 id="niche-ideas"><Icon name="trend" />Nichos em alta</h2>
            <select className="select" aria-label="Ordenar nichos" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="pace">Mais visualizações por hora</option><option value="channels">Mais canais na amostra</option>
            </select>
          </div>
          <div className="explore-card-grid">{topics.map((topic) => <TopicCard key={topic.nicheId ?? topic.name} topic={topic} />)}</div>
        </section>
        {opportunities.length > 0 && <section className="panel explore-opportunities" aria-labelledby="niche-opportunities">
          <div className="explore-section-head"><h2 id="niche-opportunities"><Icon name="sparkle" />Oportunidades para investigar</h2></div>
          <p className="muted">Temas com tração em até dois canais da amostra.</p>
          <ul>{opportunities.map((topic) => <li key={topic.nicheId ?? topic.name}>
            <Icon name="bolt" /><strong>{topic.name}</strong><span className="pill">{topic.channels} {topic.channels === 1 ? "canal" : "canais"}</span>
            <a className="btn sm" href={topic.nicheId === null ? topicSearch(topic) : href("/canais", { niche: topic.nicheId })}>Ver canais <Icon name="arrow" /></a>
          </li>)}</ul>
        </section>}
      </> : <Empty title={radar?.completedAt ? "Nenhum nicho com esses filtros" : "Aguardando a primeira varredura"}>
        {radar?.completedAt ? <button className="btn" onClick={() => { setQuery(""); setCountry(""); setLanguage(""); setDays("7"); setMinChannels(1); }}>Limpar filtros</button>
          : <a className="btn" href={href("/configuracoes", { secao: "alertas" })}>Ver status da coleta</a>}
      </Empty>}
      <section className="section" aria-labelledby="tracked-niches">
      <div className="section-head"><h2 id="tracked-niches">Nichos acompanhados</h2></div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && (
        <Empty title="Nenhum nicho ainda">
          <p>Nichos surgem ao criar buscas na Descoberta ou ao classificar canais com IA.</p>
        </Empty>
      )}
      {data && data.items.length > 0 && (
        <div className="niche-grid reveal">
          {data.items.map((n) => {
            const [label, help] = PHASE[n.phase] ?? [n.phase, ""];
            return (
              <a key={n.id} className="panel niche" href={href("/canais", { niche: n.id })}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}>
                  <h3>{n.name}</h3>
                  <span className={`phase ${n.phase}`} title={help}>
                    {label}
                  </span>
                </div>
                <div className="score-bar">
                  <div className="meter">
                    <i style={{ width: `${n.score}%` }} />
                  </div>
                  <span className="num" style={{ fontSize: 13 }}>
                    {n.score}
                    <span className="muted">/100</span>
                  </span>
                </div>
                <div className="niche-nums">
                  <span>
                    <b>{fmt(n.channels)}</b>canais
                  </span>
                  <span>
                    <b>{Math.round(n.youngShare * 100)}%</b>novos
                  </span>
                  <span>
                    <b>{Math.round(n.hotShare * 100)}%</b>estourando
                  </span>
                  <span>
                    <b>{n.medianOutlier === null ? "—" : `${n.medianOutlier.toFixed(1).replace(".", ",")}×`}</b>outlier méd.
                  </span>
                </div>
                <span className="muted" style={{ fontSize: 12 }}>
                  {fmt(n.faceless)} sem rosto · {n.queries} buscas salvas
                </span>
              </a>
            );
          })}
        </div>
      )}
      </section>
    </div>
  );
}

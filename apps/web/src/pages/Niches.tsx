import { useState } from "react";
import { titleToQuery, type NicheRowApi, type RadarFeed } from "@minerador/core";
import { Icon } from "../Icon";
import { Empty, ErrorBox, Loading, useTasks } from "../components";
import { RadarNotice } from "../Radar";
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

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** Nicho acompanhado: fase, pontuação e os quatro números do grupo. */
function NicheCard({ n }: { n: NicheRowApi }) {
  const [label, help] = PHASE[n.phase] ?? [n.phase, ""];
  return <a className="nc" href={href("/canais", { niche: n.id })}>
    <span className="nc-head"><strong>{n.name}</strong><span className={`nc-phase ${n.phase}`} title={help}>{label}</span></span>
    <span className="nc-score" title="Pontuação do nicho na sua base, de 0 a 100"><i aria-hidden="true"><i style={{ width: `${n.score}%` }} /></i><b className="num">{n.score}</b><small>/100</small></span>
    <span className="nc-nums">
      <span><b className="num">{fmt(n.channels)}</b>canais</span>
      <span title="Canais com pouco tempo de vida"><b className="num">{percent(n.youngShare)}</b>novos</span>
      <span title="Canais com vídeo muito acima do normal"><b className="num">{percent(n.hotShare)}</b>estourando</span>
      <span title="Outlier mediano do nicho"><b className="num">{n.medianOutlier === null ? "—" : `${n.medianOutlier.toFixed(1).replace(".", ",")}×`}</b>outlier</span>
    </span>
    {n.faceless + n.queries > 0 && <small className="nc-foot">{[n.faceless > 0 && `${fmt(n.faceless)} sem rosto`, n.queries > 0 && `${fmt(n.queries)} ${n.queries === 1 ? "busca salva" : "buscas salvas"}`].filter(Boolean).join(" · ")}</small>}
  </a>;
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
  const radarFiltered = Boolean(country || language) || days !== "7" || minChannels > 1;
  const tracked = (data?.items ?? []).filter((n) => n.name.toLocaleLowerCase("pt-BR").includes(search));
  const opportunities = topics.filter((topic) => topic.channels <= 2 && topic.pace > 0).slice(0, 4);

  return (
    <div className="explore-niches">
      <div className="vbar" role="group" aria-label="Filtros de nichos">
        <label className="nx-search full vbar-search"><Icon name="search" /><input type="search" aria-label="Buscar nicho ou palavra-chave" placeholder="Buscar nicho ou palavra-chave" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        {(radarFiltered || featured) && <>
        <select className="select" aria-label="País do canal" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">Todos os países</option><option value="BR">Brasil</option><option value="US">Estados Unidos</option>
        </select>
        <select className="select" aria-label="Idioma do áudio" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">Todos os idiomas</option><option value="pt">Português</option><option value="en">Inglês</option>
        </select>
        <select className="select" aria-label="Idade dos vídeos na coleta" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="1">Últimas 24 horas</option><option value="3">Últimos 3 dias</option><option value="7">Últimos 7 dias</option>
        </select>
        <select className="select" aria-label="Mínimo de canais no tema" value={minChannels} onChange={(e) => setMinChannels(Number(e.target.value))}>
          <option value="1">1 canal ou mais</option><option value="2">2 canais ou mais</option><option value="3">3 canais ou mais</option>
        </select>
        </>}
      </div>
      {featured && radar?.completedAt && <p className="explore-updated muted">Coleta de {fmtDateTime(radar.completedAt)} · {radar.scanned} canais analisados</p>}
      {radarError ? <ErrorBox error={radarError} /> : loading ? null : featured ? <>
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
      </> : radar && (radarFiltered
        ? <p className="nx-notice"><Icon name="info" /><span>Nenhum tema do radar com esses filtros.</span><button className="nx-link" type="button" onClick={() => { setCountry(""); setLanguage(""); setDays("7"); setMinChannels(1); }}>Limpar filtros</button></p>
        : radar.topics.length ? null : <RadarNotice data={radar} />)}
      <section aria-labelledby="tracked-niches">
        <div className="nx-home-sec"><h2 className="nx-h2" id="tracked-niches">Nichos acompanhados{" "}{data ? <small>{fmt(tracked.length)}</small> : null}</h2></div>
        {error && <ErrorBox error={error} />}
        {!data && !error && <Loading kind="rows" n={4} />}
        {data && !tracked.length && (data.items.length
          ? <Empty title="Nenhum nicho com esse nome"><button className="btn" onClick={() => setQuery("")}>Limpar busca</button></Empty>
          : <Empty title="Nenhum nicho ainda"><p>Nichos surgem ao criar buscas na Descoberta ou ao classificar canais com IA.</p></Empty>)}
        {tracked.length > 0 && <div className="nc-grid">{tracked.map((n) => <NicheCard key={n.id} n={n} />)}</div>}
      </section>
    </div>
  );
}

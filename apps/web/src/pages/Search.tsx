import type { ChannelCard, VideoCard } from "@minerador/core";
import { PageHead, useMeta } from "../App";
import { ChannelTable, Empty, ErrorBox, Loading, VideoGrid } from "../components";
import { href, qs, useApi } from "../lib";

export function SearchPage({ query }: { query: string }) {
  const { meta } = useMeta();
  const { data: videos, error: videoError } = useApi<{ items: VideoCard[] }>(query ? `/api/videos${qs({ q: query, days: 365, sort: "views", shorts: "include", limit: 10 })}` : null);
  const { data: channels, error: channelError } = useApi<{ items: ChannelCard[] }>(query ? `/api/channels${qs({ q: query, limit: 10 })}` : null);
  const normalize = (value: string) => value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{Mark}/gu, "");
  const niches = meta.niches.filter((n) => normalize(n.name).includes(normalize(query)));

  return <>
    <PageHead eyebrow="Busca na base" title={query ? `Resultados para “${query}”` : "Buscar no Garimpo"} />
    {query ? <>
      {niches.length > 0 && <section className="section">
        <h2>Nichos</h2>
        <div className="filters">{niches.map((n) => <a className="btn" key={n.id} href={href("/canais", { niche: n.id })}>{n.name}</a>)}</div>
      </section>}
      <section className="section">
        <div className="section-head"><h2>Vídeos</h2><a className="hint" href={href("/videos", { q: query, days: 365, shorts: "include", sort: "views" })}>Ver todos</a></div>
        {videoError ? <ErrorBox error={videoError} /> : !videos ? <Loading /> : videos.items.length ? <VideoGrid items={videos.items} /> : <Empty title="Nenhum vídeo encontrado" />}
      </section>
      <section className="section">
        <div className="section-head"><h2>Canais</h2><a className="hint" href={href("/canais", { q: query })}>Ver todos</a></div>
        {channelError ? <ErrorBox error={channelError} /> : !channels ? <Loading /> : channels.items.length ? <ChannelTable items={channels.items} /> : <Empty title="Nenhum canal encontrado" />}
      </section>
    </> : <Empty title="Digite um título, canal ou nicho na busca acima." />}
  </>;
}

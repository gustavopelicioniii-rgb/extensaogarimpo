import type { ChannelRowApi, SavedResponse, VideoCard } from "@minerador/core";
import { useState } from "react";
import { useMeta } from "../App";
import { Empty, ErrorBox, hideBroken } from "../components";
import { Icon } from "../Icon";
import { fmt, href, useApi } from "../lib";
import { readPreferences } from "../preferences";
import { Banner, ChannelCard, fmtShort, fmtTimes, Meter, NxHead, Skeletons, VideoThumb } from "./ui";

interface FinderNiche {
  id: number;
  name: string;
  channels: number;
  avgViews: number | null;
  avgAgeDays: number | null;
  videos: number;
  maxOutlier: number | null;
  lead: { channelId: string; title: string; avatarUrl: string | null; subs: number | null } | null;
}
interface FinderOverview {
  totalChannels: number;
  added24h: number;
  outliers: { period: string; items: ChannelRowApi[] };
  niches: FinderNiche[];
}

const PERIODS = [
  ["24h", "Últimas 24 horas"],
  ["7d", "7 dias"],
  ["30d", "30 dias"],
  ["90d", "90 dias"],
] as const;
type Period = (typeof PERIODS)[number][0];

function PeriodTabs({ value, onChange, only }: { value: string; onChange: (v: Period) => void; only?: Period[] }) {
  return (
    <div className="nx-tabs" role="tablist" style={{ margin: "10px 18px 0" }}>
      {PERIODS.filter(([id]) => !only || only.includes(id)).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>{label}</button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ visão geral */

export function NicheOverview() {
  const [outliers, setOutliers] = useState<Period>("24h");
  const [niches, setNiches] = useState<Period>("90d");
  const [kind, setKind] = useState<"canal" | "video">("canal");
  const [term, setTerm] = useState("");
  const { data, error, loading, reload } = useApi<FinderOverview>(`/api/finder/overview?outliers=${outliers}&niches=${niches === "90d" ? "tudo" : niches}`, { recoverOnReturn: true });
  const { data: top, error: topError, reload: reloadTop } = useApi<{ items: VideoCard[] }>("/api/videos?days=30&sort=outlier&limit=10&faceless=1", { recoverOnReturn: true });
  const name = readPreferences().name.trim().split(/\s+/)[0];
  return (
    <>
      <Banner
        id="nicho-intro"
        title="Encontre nichos em expansão na sua base"
        text="Os números vêm das coletas do Garimpo. Para trazer canais novos, rode uma pesquisa no YouTube."
        actions={<><a className="nx-btn white sm" href={href("/descoberta", { aba: "canais" })}>Buscar canais</a><a className="nx-btn white sm" href={href("/oportunidades")}>Ver recomendações</a></>}
      />
      <form
        className="nx-searchrow"
        role="search"
        style={{ marginBottom: 22 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!term.trim()) return;
          window.location.hash = kind === "canal" ? href("/nicho/canais/longo", { q: term.trim() }) : href("/buscar", { q: term.trim() });
        }}
      >
        <select className="nx-select" value={kind} aria-label="Pesquisar por" onChange={(e) => setKind(e.target.value as "canal" | "video")}>
          <option value="canal">Canal</option>
          <option value="video">Vídeo</option>
        </select>
        <label className="nx-search">
          <Icon name="search" />
          <input type="search" value={term} maxLength={150} placeholder={kind === "canal" ? "Pesquisar por canal" : "Pesquisar por vídeo"} aria-label="Pesquisar" onChange={(e) => setTerm(e.target.value)} />
        </label>
      </form>

      <NxHead
        title={`Bem-vindo(a)${name ? ` ${name}` : ""}!`}
        sub={data ? <>Total de canais analisados: <b className="num">{fmt(data.totalChannels)}</b>{data.added24h ? <span className="nx-pill-up">+ {fmt(data.added24h)}</span> : null}</> : loading ? "Carregando…" : undefined}
      />
      {error && <ErrorBox error={error} onRetry={reload} />}

      <div className="nx-grid-2">
        <section className="nx-card" aria-labelledby="ov-outliers">
          <div className="nx-card-head">
            <h2 className="nx-h2" id="ov-outliers">Canais de outliers adicionados recentemente</h2>
            <a className="nx-link" href={href("/nicho/canais/longo", { preset: "outliers-recentes" })}>Ver tudo <Icon name="arrow" /></a>
          </div>
          <PeriodTabs value={outliers} onChange={setOutliers} />
          <div className="nx-list">
            {!data && !error && <Skeletons n={2} />}
            {data && data.outliers.period !== outliers && data.outliers.items.length > 0 && <p className="nx-note">Nenhum canal novo nesse período: mostrando os mais recentes da base.</p>}
            {data?.outliers.items.map((r) => (
              <a key={r.channelId} className="nx-list-item" href={href(`/canal/${encodeURIComponent(r.channelId)}`)}>
                <img className="nx-thumb-sq" src={r.videos[0]?.thumbUrl ?? r.avatarUrl ?? ""} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />
                <div className="nx-list-main"><b>{r.title}</b><small>{fmtShort(r.subs)} inscritos{r.nicheName ? ` · ${r.nicheName}` : ""}</small></div>
                <div className="nx-outlier">{fmtTimes(r.maxOutlier30d)}<Meter value={r.maxOutlier30d} /></div>
              </a>
            ))}
            {data && !data.outliers.items.length && <p className="nx-note">Nenhum canal com outlier medido ainda.</p>}
          </div>
        </section>

        <section className="nx-card" aria-labelledby="ov-niches">
          <div className="nx-card-head">
            <h2 className="nx-h2" id="ov-niches">Nichos com alta concorrência futura</h2>
            <a className="nx-link" href={href("/nicho/decks")}>Ver tudo <Icon name="arrow" /></a>
          </div>
          <PeriodTabs value={niches} onChange={setNiches} />
          <div className="nx-list">
            {data?.niches.map((n) => (
              <a key={n.id} className="nx-list-item" href={href("/nicho/canais/longo", { niche: n.id })}>
                <img className="nx-thumb-sq" src={n.lead?.avatarUrl ?? ""} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />
                <div className="nx-list-main"><b>{n.name}</b><small>{n.channels} {n.channels === 1 ? "canal" : "canais"}{n.lead ? ` · ${n.lead.title}` : ""}</small></div>
                <div className="nx-mini-stats">
                  <span>Visualizações médias</span><b>{fmtShort(n.avgViews)}</b><span>Vídeos</span><b>{fmt(n.videos)}</b>
                  <span>Dias desde o início</span><b>{fmt(n.avgAgeDays)}</b><span>Atípico</span><b>{fmtTimes(n.maxOutlier)}</b>
                </div>
              </a>
            ))}
            {data && !data.niches.length && <p className="nx-note">Nenhum nicho com canais nesse período. Classifique os canais em Configurações → IA.</p>}
          </div>
        </section>
      </div>

      <section className="nx-card" style={{ marginTop: 16 }} aria-labelledby="ov-top">
        <div className="nx-card-head">
          <h2 className="nx-h2" id="ov-top">Exceções sem rosto dos últimos 30 dias</h2>
          <a className="nx-link" href={href("/sem-rosto")}>Ver tudo <Icon name="arrow" /></a>
        </div>
        {topError ? <ErrorBox error={topError} onRetry={reloadTop} /> : top?.items.length ? (
          <div className="nx-videos">{top.items.slice(0, 5).map((v) => <VideoThumb key={v.videoId} v={v} />)}</div>
        ) : (
          <p className="nx-note" style={{ padding: "12px 18px 16px" }}>{top ? "Nenhum vídeo de canal sem rosto acima do normal nos últimos 30 dias." : "Carregando…"}</p>
        )}
      </section>
    </>
  );
}

/* ------------------------------------------------------------ niche decks */

function DeckCovers({ niche }: { niche: FinderNiche }) {
  const { data } = useApi<{ items: VideoCard[] }>(`/api/videos?niche=${niche.id}&days=365&sort=outlier&limit=3&shorts=include`);
  const covers = data?.items.filter((v) => v.thumbUrl) ?? [];
  return (
    <div className="nx-deck-covers">
      {covers.map((v) => <img key={v.videoId} src={v.thumbUrl!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hideBroken} />)}
      {niche.maxOutlier !== null && <span className="nx-badge">{fmtTimes(niche.maxOutlier)}</span>}
    </div>
  );
}

export function NicheDecks() {
  const [period, setPeriod] = useState<Period | "tudo">("tudo");
  const { data, error } = useApi<{ items: FinderNiche[] }>(`/api/finder/niches?period=${period}&limit=60`);
  return (
    <>
      <NxHead title="Niche Decks" sub="Cada nicho da sua base em um cartão: capas que mais renderam, canal líder e números do grupo." />
      <div className="nx-seg" style={{ marginBottom: 16 }} role="group" aria-label="Período">
        {(["tudo", "90d", "30d", "7d"] as const).map((p) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>{p === "tudo" ? "Toda a base" : `Entraram em ${p.replace("d", " dias")}`}</button>
        ))}
      </div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Skeletons />}
      {data && !data.items.length && <Empty title="Nenhum nicho ainda">Classifique os canais (Configurações → IA) ou defina o nicho na Análise de Canal.</Empty>}
      <div className="nx-grid-4">
        {data?.items.map((n) => (
          <article key={n.id} className="nx-deck">
            <DeckCovers niche={n} />
            <div className="nx-deck-body">
              <div className="nx-deck-who">
                {n.lead?.avatarUrl && <img src={n.lead.avatarUrl} alt="" referrerPolicy="no-referrer" onError={hideBroken} />}
                <span>{n.lead?.title ?? n.name}{n.channels > 1 ? ` +${n.channels - 1}` : ""}</span>
              </div>
              <div className="nx-deck-topic"><Icon name="layers" /> {n.name}</div>
            </div>
            <div className="nx-deck-stats">
              <div><span>Outlier máximo</span><b>{fmtTimes(n.maxOutlier)}</b></div>
              <div><span>Canais</span><b>{fmt(n.channels)}</b></div>
              <div><span>Vídeos</span><b>{fmt(n.videos)}</b></div>
              <div><span>Visualizações médias</span><b>{fmtShort(n.avgViews)}</b></div>
              <div><span>Dias desde o início</span><b>{fmt(n.avgAgeDays)}</b></div>
              <div><span>Inscritos do líder</span><b>{fmtShort(n.lead?.subs)}</b></div>
            </div>
            <div className="nx-deck-foot">
              <a href={href("/videos", { niche: n.id })}>Pré-visualizar vídeos <Icon name="eye" /></a>
              <a href={href("/nicho/canais/longo", { niche: n.id })}>Ver nicho <Icon name="arrow" /></a>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------ rastreador */

export function ChannelTracker() {
  const { meta } = useMeta();
  const [folder, setFolder] = useState<number | null>(null);
  const { data, error } = useApi<SavedResponse>(`/api/saved${folder ? `?folder=${folder}` : ""}`);
  return (
    <>
      <NxHead
        title="Rastreador de Canal"
        sub="Os canais que você acompanha, com as métricas da última coleta e os vídeos em destaque."
        actions={<a className="nx-btn" href={href("/pastas")}><Icon name="folder" /> Organizar pastas</a>}
      />
      <div className="nx-seg" style={{ marginBottom: 16, flexWrap: "wrap" }} role="group" aria-label="Pasta">
        <button type="button" aria-pressed={folder === null} onClick={() => setFolder(null)}>Todos</button>
        {meta.folders.map((f) => (
          <button key={f.id} type="button" aria-pressed={folder === f.id} onClick={() => setFolder(f.id)}>{f.name} · {f.channels}</button>
        ))}
      </div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Skeletons />}
      {data && !data.rows.length && (
        <Empty title="Nenhum canal rastreado">
          Guarde canais numa pasta pela Análise de Canal ou pela extensão. Eles aparecem aqui com a atualização da base.
        </Empty>
      )}
      {data?.rows.map((row) => <ChannelCard key={row.channelId} row={row} />)}
    </>
  );
}

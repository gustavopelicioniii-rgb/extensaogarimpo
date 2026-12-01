import type { ChannelRowApi } from "@minerador/core";
import { useEffect, useState } from "react";
import { useMeta } from "../App";
import { Empty, ErrorBox } from "../components";
import { Icon } from "../Icon";
import { fmt, qs, useApi, useQueryState, type Route } from "../lib";
import { LANGUAGES } from "./seeds";
import { ChannelCard, Chips, Skeletons, SortBar, useSeen } from "./ui";

type List = "long" | "short" | "real-time" | "terminated";
const LISTS: Record<string, { list: List; title: string; search: string }> = {
  longo: { list: "long", title: "Canais de formato longo", search: "Pesquisar canais de conteúdo longo..." },
  curto: { list: "short", title: "Canais de formato curto", search: "Pesquisar canais de Shorts..." },
  "tempo-real": { list: "real-time", title: "Canais em Tempo Real", search: "Pesquisar canais que postaram nos últimos 7 dias..." },
  encerrados: { list: "terminated", title: "Canais encerrados", search: "Pesquisar canais que saíram do YouTube..." },
};

const PRESETS = [
  { id: "todos", label: "Todos os canais" },
  { id: "outliers-recentes", label: "Valores atípicos adicionados recentemente", hint: "Entraram na base nos últimos 30 dias com vídeo 3× acima do normal" },
  { id: "recentes", label: "Adicionados recentemente", hint: "Entraram na base nos últimos 7 dias" },
  { id: "poucos-inscritos", label: "Muitas visualizações, poucos inscritos", hint: "Média de views por vídeo maior que o número de inscritos" },
  { id: "50-mil", label: "Mais de 50 mil visualizações em média", hint: "Média de views por vídeo acima de 50 mil" },
  { id: "sem-rosto", label: "Canais sem rosto", hint: "Classificados como sem rosto" },
  { id: "novos", label: "Canais novos", hint: "Até 90 dias desde o início" },
  { id: "novos-ritmo", label: "Novos com muitas views", hint: "Até 6 meses de canal e 5 mil views por dia de vida ou mais" },
  { id: "em-alta", label: "Em alta", hint: "Vídeo 5× acima do normal e postou nos últimos 30 dias" },
] as const;
type Preset = (typeof PRESETS)[number]["id"];

const SORTS = [
  { id: "subs", label: "Assinantes" },
  { id: "avg", label: "Visualizações médias por vídeo" },
  { id: "pace", label: "Ritmo (views por dia)" },
  { id: "age", label: "Dias desde o início" },
  { id: "videos", label: "Total de vídeos" },
  { id: "outlier", label: "Valor atípico" },
] as const;
type Sort = (typeof SORTS)[number]["id"] | "last" | "added";

const PAGE = 20;

export function ChannelsFinder({ route, kind }: { route: Route; kind: string }) {
  const cfg = LISTS[kind] ?? LISTS.longo!;
  const { meta } = useMeta();
  const state = useQueryState(route, { q: "", preset: "todos", sort: cfg.list === "real-time" ? "last" : "outlier", dir: "desc", pagina: "0", niche: "", lang: "" });
  const [term, setTerm] = useState(state.get("q"));
  const [hideSeen, setHideSeen] = useState(false);
  const [seen, markSeen] = useSeen();
  useEffect(() => setTerm(state.get("q")), [route.params.get("q")]);

  const page = Math.max(0, Number(state.get("pagina")) || 0);
  const niche = state.get("niche");
  const path = `/api/finder/channels${qs({
    list: cfg.list,
    q: state.get("q"),
    preset: state.get("preset"),
    sort: state.get("sort"),
    dir: state.get("dir"),
    niche: niche || null,
    lang: state.get("lang") || null,
    limit: PAGE,
    offset: page * PAGE,
  })}`;
  const { data, error } = useApi<{ items: ChannelRowApi[]; total: number }>(path);
  const items = (data?.items ?? []).filter((r) => !hideSeen || !seen.has(r.channelId));
  const nicheName = niche ? meta.niches.find((n) => String(n.id) === niche)?.name : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <>
      <div className="nx-toolbar">
        <form
          className="nx-searchrow"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            state.set({ q: term.trim() || null, pagina: null });
          }}
        >
          <label className="nx-search full">
            <Icon name="search" />
            <input type="search" value={term} maxLength={150} placeholder={cfg.search} aria-label={cfg.search} onChange={(e) => setTerm(e.target.value)} />
          </label>
          <select className="nx-select sm" value={niche} aria-label="Nicho" onChange={(e) => state.set({ niche: e.target.value || null, pagina: null })}>
            <option value="">Todos os nichos</option>
            {meta.niches.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </select>
          <select className="nx-select sm" value={state.get("lang")} aria-label="Idioma do áudio" onChange={(e) => state.set({ lang: e.target.value || null, pagina: null })}>
            {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className="nx-btn sm primary" type="submit">Buscar</button>
        </form>
        <Chips label="Filtros rápidos" items={PRESETS.map((p) => ({ ...p }))} value={state.get("preset") as Preset} onChange={(v) => state.set({ preset: v, pagina: null })} />
        <SortBar
          items={[...SORTS]}
          sort={state.get("sort") as Sort as (typeof SORTS)[number]["id"]}
          dir={state.get("dir") === "asc" ? "asc" : "desc"}
          onChange={(sort, dir) => state.set({ sort, dir, pagina: null })}
          extra={
            <button type="button" className="nx-chip" aria-pressed={hideSeen} onClick={() => setHideSeen(!hideSeen)}>
              <Icon name={hideSeen ? "eye" : "eyeOff"} /> {hideSeen ? "Mostrar canais vistos" : "Ocultar canais vistos"}
            </button>
          }
        />
      </div>

      <p className="nx-note" style={{ margin: "0 0 12px" }}>
        {data ? <><b>{fmt(data.total)}</b> {data.total === 1 ? "canal" : "canais"} em {cfg.title.toLowerCase()}{nicheName ? ` · nicho ${nicheName}` : ""}{hideSeen && data.items.length !== items.length ? ` · ${data.items.length - items.length} vistos ocultos` : ""}</> : "Carregando…"}
      </p>

      {error && <ErrorBox error={error} />}
      {!data && !error && <Skeletons />}
      {data && !items.length && (
        <Empty title="Nenhum canal com esses filtros">
          {cfg.list === "terminated" ? "Nenhum canal da base saiu do YouTube." : "Tire um filtro rápido ou mude a busca. Para ampliar a base, use Pesquisa no YouTube."}
        </Empty>
      )}
      {items.map((row) => (
        <ChannelCard key={row.channelId} row={row} seen={seen.has(row.channelId)} onSeen={(v) => markSeen(row.channelId, v)} />
      ))}
      {data && data.total > PAGE && (
        <div className="nx-pager">
          <button className="nx-btn sm" disabled={page === 0} onClick={() => state.set({ pagina: String(page - 1) })}>Anterior</button>
          <span>Página {page + 1} de {pages}</span>
          <button className="nx-btn sm" disabled={page + 1 >= pages} onClick={() => state.set({ pagina: String(page + 1) })}>Próxima</button>
        </div>
      )}
    </>
  );
}

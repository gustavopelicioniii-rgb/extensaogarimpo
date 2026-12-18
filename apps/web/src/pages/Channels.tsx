import type { ChannelCard } from "@minerador/core";
import { useEffect, useState } from "react";
import { PageHead, useMeta } from "../App";
import { ChannelTable, Empty, ErrorBox, Loading, useTasks } from "../components";
import { fmt, qs, useApi, useQueryState, type Route } from "../lib";
import { LANGUAGES } from "../nx/seeds";
import { Seg } from "./Videos";

export function ChannelsPage({ route }: { route: Route }) {
  const { meta } = useMeta();
  const { version } = useTasks();
  const f = useQueryState(route, { sort: "outlier", faceless: "", niche: "", rarity: "", maxAge: "", maxSubs: "", via: "", q: "", monetization: "", lang: "" });
  const currentQuery = f.get("q");
  const [search, setSearch] = useState({ origin: currentQuery, draft: currentQuery });
  const q = search.origin === currentQuery ? search.draft : currentQuery;
  const setQ = (draft: string) => setSearch({ origin: currentQuery, draft });
  const params = {
    sort: f.get("sort"),
    faceless: f.get("faceless"),
    niche: f.get("niche") === "none" ? "" : f.get("niche"),
    noNiche: f.get("niche") === "none" ? "1" : "",
    rarity: f.get("rarity"),
    maxAge: f.get("maxAge"),
    maxSubs: f.get("maxSubs"),
    via: f.get("via"),
    monetization: f.get("monetization"),
    lang: f.get("lang"),
    q: f.get("q"),
  };
  const { data, error, loading } = useApi<{ items: ChannelCard[] }>(`/api/channels${qs({ ...params, limit: 300, v: version })}`);

  useEffect(() => {
    const t = setTimeout(() => q !== f.get("q") && f.set({ q }), 350);
    return () => clearTimeout(t);
  }, [q, currentQuery]);

  return (
    <div>
      <PageHead
        eyebrow="Base de canais"
        title="Canais"
        lede="Compare os canais da sua base e encontre os que estão crescendo."
        actions={
          <a className="btn" href={`/api/channels.csv${qs(params)}`} download>
            Exportar CSV
          </a>
        }
      />
      <div className="filters">
        <select className="select" value={f.get("sort")} onChange={(e) => f.set({ sort: e.target.value })} aria-label="Ordenar canais">
          {[["outlier", "Maior outlier"], ["growth", "Crescimento"], ["subs", "Inscritos"], ["age", "Mais novos"], ["added", "Adicionados"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select className="select" value={f.get("niche")} onChange={(e) => f.set({ niche: e.target.value })} aria-label="Nicho">
          <option value="">Todos os nichos</option>
          <option value="none">Sem nicho</option>
          {meta.niches.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
        <select className="select" value={f.get("lang")} onChange={(e) => f.set({ lang: e.target.value })} aria-label="Idioma">
          {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input className="input grow" placeholder="Buscar canal…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar canal" />
        <details className="list-advanced"><summary>Mais filtros{["rarity", "maxAge", "maxSubs", "via", "faceless", "monetization"].some((key) => f.get(key)) ? " · há filtros ativos" : ""}</summary><div className="filters">
        <select className="select" value={f.get("rarity")} onChange={(e) => f.set({ rarity: e.target.value })} aria-label="Selo">
          <option value="">Qualquer selo</option>
          <option value="lendario">Lendário</option>
          <option value="epico">Épico</option>
          <option value="raro">Raro</option>
        </select>
        <select className="select" value={f.get("maxAge")} onChange={(e) => f.set({ maxAge: e.target.value })} aria-label="Idade">
          <option value="">Qualquer idade</option>
          <option value="30">até 30 dias</option>
          <option value="90">até 90 dias</option>
          <option value="365">até 1 ano</option>
        </select>
        <select className="select" value={f.get("maxSubs")} onChange={(e) => f.set({ maxSubs: e.target.value })} aria-label="Inscritos">
          <option value="">Qualquer tamanho</option>
          <option value="10000">até 10 mil</option>
          <option value="50000">até 50 mil</option>
          <option value="100000">até 100 mil</option>
        </select>
        <select className="select" value={f.get("via")} onChange={(e) => f.set({ via: e.target.value })} aria-label="Origem">
          <option value="">Qualquer origem</option>
          <option value="manual">Adicionado à mão</option>
          <option value="import">Importado</option>
          <option value="search">Busca</option>
          <option value="similar">Similares</option>
          <option value="related">Relacionados</option>
        </select>
        <select className="select" value={f.get("monetization")} onChange={(e) => f.set({ monetization: e.target.value })} aria-label="Monetização">
          <option value="">Qualquer monetização</option>
          <option value="likely">Provavelmente monetizado</option>
          <option value="unlikely">Provavelmente não monetizado</option>
          <option value="unknown">Ainda sem sinal</option>
        </select>
        <Seg value={f.get("faceless")} onChange={(v) => f.set({ faceless: v })} options={[["", "Todos"], ["yes", "Sem rosto"], ["no", "Com rosto"], ["unknown", "Não classificados"]]} />
        </div></details>
      </div>
      {error && <ErrorBox error={error} />}
      {loading && !data && <Loading />}
      {data && data.items.length === 0 && (
        <Empty title="Nenhum canal com esses filtros">
          <p>
            Adicione canais com <code>npm run worker -- add @canal</code> ou pela Descoberta.
          </p>
        </Empty>
      )}
      {data && data.items.length > 0 && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            {fmt(data.items.length)} canais{data.items.length >= 300 ? " (mostrando os 300 primeiros)" : ""}
          </p>
          <ChannelTable items={data.items} />
        </>
      )}
    </div>
  );
}

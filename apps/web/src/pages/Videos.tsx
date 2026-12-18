import type { VideoCard } from "@minerador/core";
import { useEffect, useState } from "react";
import { PageHead, useMeta } from "../App";
import { Radar } from "../Radar";
import { Empty, ErrorBox, Loading, useTasks, VideoGrid } from "../components";
import { api, fmt, href, qs, useQueryState, type Route } from "../lib";
import { LANGUAGES } from "../nx/seeds";

const PAGE = 60;

export function Seg({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="seg" role="group">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export interface VideosPreset {
  /** Só canais salvos em pasta ("Meus outliers"). */
  saved?: boolean;
  /** Começa filtrando só canais sem rosto ("Faceless outliers"). */
  faceless?: boolean;
  eyebrow: string;
  title: string;
  lede: string;
}

export function VideosPage({ route, preset }: { route: Route; preset?: VideosPreset }) {
  if (preset) return <CollectedVideos route={route} preset={preset} />;
  const base = route.params.get("aba") === "base" || (!route.params.has("aba") && ["q", "days", "sort", "shorts", "niche", "maxSubs", "minOutlier", "faceless", "lang"].some((key) => route.params.has(key)));
  return <>
    <nav className="settings-nav" aria-label="Vídeos em alta">
      <a href={href("/videos", { aba: "radar" })} aria-current={!base ? "page" : undefined}>Para modelar</a>
      <a href={href("/videos", { aba: "base" })} aria-current={base ? "page" : undefined}>Vídeos da base</a>
    </nav>
    {base ? <CollectedVideos route={route} /> : <Radar />}
  </>;
}

function CollectedVideos({ route, preset }: { route: Route; preset?: VideosPreset }) {
  const { meta } = useMeta();
  const { version } = useTasks();
  const f = useQueryState(route, { days: "30", sort: "outlier", shorts: "exclude", faceless: preset?.faceless ? "1" : "", niche: "", maxSubs: "", minOutlier: "", q: "", lang: "" });
  const currentQuery = f.get("q");
  const [search, setSearch] = useState({ origin: currentQuery, draft: currentQuery });
  const q = search.origin === currentQuery ? search.draft : currentQuery;
  const setQ = (draft: string) => setSearch({ origin: currentQuery, draft });
  const [items, setItems] = useState<VideoCard[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const params = {
    days: f.get("days"),
    sort: f.get("sort"),
    shorts: f.get("shorts"),
    faceless: f.get("faceless"),
    niche: f.get("niche"),
    maxSubs: f.get("maxSubs"),
    minOutlier: f.get("minOutlier"),
    lang: f.get("lang"),
    q: f.get("q"),
    saved: preset?.saved ? "1" : "",
  };
  const key = qs(params);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ items: VideoCard[]; total: number }>(`/api/videos${qs({ ...params, limit: PAGE })}`)
      .then((r) => alive && (setItems(r.items), setTotal(r.total), setError(null)))
      .catch((e: unknown) => alive && setError((e as Error).message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [key, version]);

  // Busca por texto com pequena espera para não consultar a cada tecla.
  useEffect(() => {
    const t = setTimeout(() => q !== f.get("q") && f.set({ q }), 350);
    return () => clearTimeout(t);
  }, [q, currentQuery]);

  const more = async () => {
    const r = await api<{ items: VideoCard[] }>(`/api/videos${qs({ ...params, limit: PAGE, offset: items.length })}`);
    setItems((cur) => [...cur, ...r.items]);
  };

  return (
    <div>
      <PageHead
        eyebrow={preset?.eyebrow ?? "Vídeos em alta"}
        title={preset?.title ?? "Acima do normal"}
        lede={
          preset?.lede ??
          "Encontre vídeos que superaram o desempenho habitual do canal."
        }
        actions={
          <a className="btn" href={`/api/videos.csv${key}`} download>
            Exportar CSV
          </a>
        }
      />
      <div className="filters">
        <Seg value={f.get("days")} onChange={(v) => f.set({ days: v })} options={[["7", "7 d"], ["14", "14 d"], ["30", "30 d"], ["90", "90 d"], ["365", "1 ano"]]} />
        <Seg value={f.get("sort")} onChange={(v) => f.set({ sort: v })} options={[["outlier", "Outlier"], ["vph", "Views/hora"], ["views", "Views"], ["recent", "Recentes"]]} />
        <select className="select" value={f.get("niche")} onChange={(e) => f.set({ niche: e.target.value })} aria-label="Nicho">
          <option value="">Todos os nichos</option>
          {meta.niches.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
        <select className="select" value={f.get("lang")} onChange={(e) => f.set({ lang: e.target.value })} aria-label="Idioma">
          {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input className="input grow" placeholder="Buscar no título ou canal…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
        <details className="list-advanced"><summary>Mais filtros{f.get("maxSubs") || f.get("minOutlier") || f.get("faceless") || f.get("shorts") !== "exclude" ? " · há filtros ativos" : ""}</summary><div className="filters">
        <select className="select" value={f.get("maxSubs")} onChange={(e) => f.set({ maxSubs: e.target.value })} aria-label="Inscritos">
          <option value="">Qualquer tamanho</option>
          <option value="10000">até 10 mil insc.</option>
          <option value="50000">até 50 mil insc.</option>
          <option value="100000">até 100 mil insc.</option>
        </select>
        <select className="select" value={f.get("minOutlier")} onChange={(e) => f.set({ minOutlier: e.target.value })} aria-label="Outlier mínimo">
          <option value="">Qualquer outlier</option>
          <option value="2">2× ou mais</option>
          <option value="5">5× ou mais</option>
          <option value="10">10× ou mais</option>
        </select>
        <Seg value={f.get("shorts")} onChange={(v) => f.set({ shorts: v })} options={[["exclude", "Sem Shorts"], ["include", "Todos"], ["only", "Só Shorts"]]} />
        <Seg value={f.get("faceless")} onChange={(v) => f.set({ faceless: v })} options={[["", "Qualquer canal"], ["1", "Só sem rosto"]]} />
        </div></details>
      </div>
      {error && <ErrorBox error={error} />}
      {loading && !items.length && <Loading />}
      {!loading && !error && items.length === 0 && (
        <Empty title="Nenhum vídeo com esses filtros">
          <p>Amplie o período ou tire filtros.</p>
        </Empty>
      )}
      {items.length > 0 && (
        <>
          <p className="muted" style={{ marginTop: 0 }}>
            {fmt(total)} vídeos
          </p>
          <VideoGrid items={items} />
          {items.length < total && (
            <div style={{ textAlign: "center", marginTop: 26 }}>
              <button className="btn" onClick={() => void more()}>
                Carregar mais ({fmt(total - items.length)})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

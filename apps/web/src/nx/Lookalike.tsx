/**
 * "Achar parecidos": escolha 1 a 5 canais e veja os parecidos da base (grátis) ou mande buscar
 * mais no YouTube com os filtros (gasta cota, com estimativa antes).
 */
import { LOOKALIKE_ADDED_PREFIX, LOOKALIKE_REJECTION_PREFIX, type ChannelRowApi, type LookalikeResponse, type TaskApi } from "@minerador/core";
import { useEffect, useMemo, useState } from "react";
import { Empty, ErrorBox, useTasks } from "../components";
import { Icon } from "../Icon";
import { api, fmt, href, qs, useApi, useQueryState, type Route } from "../lib";
import { LANGUAGES, MAX_SEEDS, useSeeds, type Seed } from "./seeds";
import { ChannelCard, NxHead, Skeletons } from "./ui";

const SORTS: [string, string][] = [
  ["similar", "Mais parecido"],
  ["pace", "Ritmo (views/dia)"],
  ["age", "Mais novos"],
  ["avg", "Média por vídeo"],
  ["outlier", "Valor atípico"],
];
const AGES: [string, string][] = [
  ["0", "Qualquer idade"],
  ["90", "Até 3 meses"],
  ["180", "Até 6 meses"],
  ["365", "Até 1 ano"],
];
const MIN_VIEWS: [number, string][] = [
  [10_000, "10 mil"],
  [50_000, "50 mil"],
  [100_000, "100 mil"],
  [500_000, "500 mil"],
];

/** Escolher canais pelo nome sem sair da página. */
function SeedPicker({ onPick, disabled }: { onPick: (s: Seed) => void; disabled: boolean }) {
  const [term, setTerm] = useState("");
  const q = term.trim();
  const { data } = useApi<{ items: ChannelRowApi[] }>(q.length >= 2 ? `/api/finder/channels${qs({ list: "long", q, limit: 6, sort: "subs" })}` : null);
  return (
    <div className="nx-seedpick">
      <label className="nx-search">
        <Icon name="search" />
        <input type="search" value={term} disabled={disabled} maxLength={100} placeholder={disabled ? `Máximo de ${MAX_SEEDS} canais` : "Adicionar canal da base pelo nome…"} aria-label="Adicionar canal da base" onChange={(e) => setTerm(e.target.value)} />
      </label>
      {q.length >= 2 && data && (
        <ul className="nx-seedpick-list" role="listbox" aria-label="Canais encontrados">
          {data.items.length ? data.items.map((r) => (
            <li key={r.channelId}>
              <button type="button" onClick={() => { onPick({ id: r.channelId, title: r.title, avatarUrl: r.avatarUrl }); setTerm(""); }}>
                {r.avatarUrl ? <img src={r.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="nx-ph" />}
                <span>{r.title}</span>
                <small>{r.nicheName ?? ""}</small>
              </button>
            </li>
          )) : <li className="nx-note">Nenhum canal da base com esse nome.</li>}
        </ul>
      )}
    </div>
  );
}

function ExpandPanel({ seeds, onStarted, running }: { seeds: Seed[]; onStarted: (t: TaskApi) => void; running: TaskApi | null }) {
  const { start } = useTasks();
  const [language, setLanguage] = useState("");
  const [maxAgeDays, setMaxAge] = useState(180);
  const [minViews, setMinViews] = useState(50_000);
  const [related, setRelated] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Termos da busca: sugeridos pelos títulos que estouraram; dá para editar (ex.: traduzir) ou desligar.
  const seedKey = seeds.map((s) => s.id).join(",");
  const { data: suggested } = useApi<{ items: { query: string; title: string }[] }>(seedKey ? `/api/lookalike/queries${qs({ ids: seedKey })}` : null);
  const [terms, setTerms] = useState<{ text: string; on: boolean; title?: string }[]>([]);
  useEffect(() => {
    if (suggested) setTerms(suggested.items.map((t, i) => ({ text: t.query, on: i < 3, title: t.title })));
  }, [suggested]);
  const queries = [...new Set(terms.filter((t) => t.on && t.text.trim()).map((t) => t.text.trim()))];
  const searches = queries.length;
  const units = searches * 121 + (related ? seeds.length * 11 : 0);
  const go = async () => {
    setError(null);
    try {
      const task = await start({ path: "/api/lookalike/expand", body: { ids: seeds.map((s) => s.id), queries, searches, related, language: language === "nao-pt" ? "" : language, maxAgeDays, minViews, days: 90, minVideos: 2 } });
      if (task) onStarted(task);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <section className="nx-card nx-expand" aria-label="Buscar mais no YouTube">
      <header>
        <b><Icon name="sparkle" /> Buscar mais parecidos no YouTube</b>
        <small>Busca pelo assunto dos vídeos que mais estouraram nos canais escolhidos e lê os canais que eles destacam. Só entram na base os que passarem nos filtros.</small>
      </header>
      <div className="nx-expand-grid">
        <label>Idioma do áudio
          <select className="nx-select sm" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.filter(([v]) => v !== "nao-pt").map(([v, l]) => <option key={v} value={v}>{v ? l : "Mesmo dos vídeos de origem"}</option>)}
          </select>
        </label>
        <label>Canal com até
          <select className="nx-select sm" value={maxAgeDays} onChange={(e) => setMaxAge(Number(e.target.value))}>
            <option value={90}>3 meses</option>
            <option value={180}>6 meses</option>
            <option value={365}>1 ano</option>
            <option value={3650}>Qualquer idade</option>
          </select>
        </label>
        <label>Vídeos com pelo menos
          <select className="nx-select sm" value={minViews} onChange={(e) => setMinViews(Number(e.target.value))}>
            {MIN_VIEWS.map(([v, l]) => <option key={v} value={v}>{l} views</option>)}
          </select>
        </label>
        <label className="nx-check">
          <input type="checkbox" checked={related} onChange={(e) => setRelated(e.target.checked)} /> Canais que eles destacam
        </label>
      </div>
      <div className="nx-terms" role="group" aria-label="Termos da busca no YouTube">
        <span className="nx-terms-label">Termos da busca <small>(assunto dos vídeos que mais estouraram; termos curtos trazem mais canais; edite à vontade)</small></span>
        {terms.map((t, i) => (
          <label key={i} className={t.on ? "nx-term on" : "nx-term"} title={t.title ? `Do título: ${t.title}` : undefined}>
            <input type="checkbox" checked={t.on} aria-label={`Usar o termo ${t.text}`} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
            <input type="text" value={t.text} maxLength={100} aria-label="Termo da busca" onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, text: e.target.value, on: true } : x)))} />
          </label>
        ))}
        {terms.length < 5 && <button className="nx-btn sm ghost" type="button" onClick={() => setTerms([...terms, { text: "", on: true }])}><Icon name="plus" /> Termo</button>}
        {suggested && !terms.length && <span className="nx-note">Os canais escolhidos ainda não têm vídeos longos na base; digite um termo.</span>}
      </div>
      <footer>
        <span className="nx-note">≈ {fmt(units)} unidades de cota{searches ? ` · ${searches} ${searches === 1 ? "busca" : "buscas"} do limite diário` : ""}</span>
        <button className="nx-btn primary" type="button" disabled={!seeds.length || Boolean(running) || (!searches && !related)} onClick={() => void go()}>
          {running ? <><Icon name="refresh" /> Buscando…</> : <><Icon name="search" /> Buscar no YouTube</>}
        </button>
      </footer>
      {running && <p className="nx-note" role="status">{running.log.at(-1) ?? "Na fila…"}</p>}
      {error && <p className="nx-note bad" role="alert">{error}</p>}
    </section>
  );
}

/** Canais que entraram na base durante a busca, lidos do andamento da tarefa ("Novo na base · título · inscritos · ID"). */
function addedFromLog(log: string[]) {
  return log.filter((l) => l.startsWith(LOOKALIKE_ADDED_PREFIX)).map((l) => {
    const parts = l.slice(LOOKALIKE_ADDED_PREFIX.length).split(" · ");
    const id = parts.pop() ?? "";
    const subs = parts.pop() ?? "";
    return { id, subs, title: parts.join(" · ") || id };
  });
}

/** Painel ao vivo: os canais aparecem aqui assim que entram na base, sem esperar a busca terminar. */
function LiveFound({ log, live }: { log: string[]; live: boolean }) {
  const rows = addedFromLog(log);
  const step = [...log].reverse().find((l) => !l.startsWith(LOOKALIKE_ADDED_PREFIX) && !l.startsWith(LOOKALIKE_REJECTION_PREFIX));
  if (!live && !rows.length) return null;
  return (
    <section className="nx-card nx-live" aria-label="Canais encontrados" aria-live="polite">
      <header>
        {live && <span className="nx-live-dot" aria-hidden="true" />}
        <b>{live ? "Encontrados até agora" : "Entraram na base nesta busca"}</b>
        <span className="nx-live-count">{rows.length}</span>
        {live && step && <small>{step}</small>}
      </header>
      {rows.length ? (
        <ul>
          {rows.map((r) => (
            <li key={r.id}><a href={href(`/canal/${r.id}`)}>{r.title}</a><span>{r.subs}</span></li>
          ))}
        </ul>
      ) : (
        <p className="nx-note">Nenhum canal passou nos filtros ainda. Eles aparecem aqui assim que entrarem na base.</p>
      )}
    </section>
  );
}

/** Canais que a busca no YouTube encontrou e os filtros recusaram, com o motivo de cada um. */
function Rejections({ log }: { log: string[] }) {
  const rows = log.filter((l) => l.startsWith(LOOKALIKE_REJECTION_PREFIX)).map((l) => {
    const text = l.slice(LOOKALIKE_REJECTION_PREFIX.length);
    const cut = text.lastIndexOf(": ");
    return cut > 0 ? { title: text.slice(0, cut), reason: text.slice(cut + 2) } : { title: text, reason: "" };
  });
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <section className="nx-card nx-rejections" aria-label="Canais fora dos filtros">
      <header>
        <b>{rows.length === 1 ? "1 canal ficou fora dos filtros" : `${rows.length} canais ficaram fora dos filtros`}</b>
        <small>Para trazer canais assim, aumente “Canal com até” ou diminua “Vídeos com pelo menos”.</small>
      </header>
      <ul>
        {shown.map((r) => <li key={r.title}><b>{r.title}</b><span>{r.reason}</span></li>)}
      </ul>
      {rows.length > shown.length && <button type="button" className="nx-btn sm" onClick={() => setAll(true)}>Ver todos os {rows.length}</button>}
    </section>
  );
}

export function LookalikePage({ route }: { route: Route }) {
  const seedsStore = useSeeds();
  const { tasks, version } = useTasks();
  const state = useQueryState(route, { ids: "", lang: "", maxAge: "0", sort: "similar" });
  const [taskId, setTaskId] = useState<number | null>(null);
  const [since, setSince] = useState<string | null>(null);

  // A URL manda (link de um cartão); sem ids na URL, usa os escolhidos guardados.
  const urlIds = state.get("ids").split(",").filter(Boolean);
  useEffect(() => {
    if (!urlIds.length) return;
    const known = seedsStore.seeds;
    if (urlIds.join(",") !== known.map((s) => s.id).join(",")) seedsStore.set(urlIds.slice(0, MAX_SEEDS).map((id) => known.find((s) => s.id === id) ?? { id, title: id, avatarUrl: null }));
  }, [route.params.get("ids")]);
  const seeds = urlIds.length ? urlIds.map((id) => seedsStore.seeds.find((s) => s.id === id) ?? { id, title: "…", avatarUrl: null }) : seedsStore.seeds;
  const ids = seeds.map((s) => s.id);
  const setSeeds = (next: Seed[]) => {
    seedsStore.set(next);
    state.set({ ids: next.map((s) => s.id).join(",") || null });
  };

  const path = ids.length
    ? `/api/lookalike${qs({ ids: ids.join(","), lang: state.get("lang") || null, maxAge: state.get("maxAge") === "0" ? null : state.get("maxAge"), sort: state.get("sort"), since, v: version })}`
    : null;
  const { data, error, reload } = useApi<LookalikeResponse>(path);

  // Completa nome e avatar dos escolhidos que vieram só pelo ID.
  useEffect(() => {
    if (!data?.seeds.length) return;
    const cur = seedsStore.seeds;
    if (data.seeds.some((r) => cur.find((s) => s.id === r.channelId)?.title !== r.title)) {
      seedsStore.set(ids.map((id) => {
        const r = data.seeds.find((x) => x.channelId === id);
        return r ? { id, title: r.title, avatarUrl: r.avatarUrl } : cur.find((s) => s.id === id) ?? { id, title: id, avatarUrl: null };
      }));
    }
  }, [data]);

  const running = useMemo(() => tasks.find((t) => t.id === taskId && (t.status === "queued" || t.status === "running")) ?? null, [tasks, taskId]);
  const finished = tasks.find((t) => t.id === taskId && (t.status === "done" || t.status === "error")) ?? null;
  const fresh = data?.rows.filter((r) => r.fresh) ?? [];
  // A cada canal novo, a lista de parecidos da base é recarregada (os novos sobem marcados como "Novo na base").
  const liveAdded = addedFromLog(running?.log ?? []).length;
  useEffect(() => {
    if (liveAdded) reload();
  }, [liveAdded]);

  const dismiss = async (row: ChannelRowApi) => {
    await api("/api/lookalike/dismiss", { method: "POST", body: { channelId: row.channelId } });
    reload();
  };

  return (
    <>
      <NxHead
        title="Achar canais parecidos"
        sub="Escolha até 5 canais. A lista mostra os parecidos que já estão na base, de graça; para trazer canais novos, busque no YouTube com os filtros."
      />

      <section className="nx-card nx-seeds" aria-label="Canais escolhidos">
        <div className="nx-seed-list">
          {seeds.map((s) => (
            <span key={s.id} className="nx-seed">
              {s.avatarUrl ? <img src={s.avatarUrl} alt="" referrerPolicy="no-referrer" /> : <span className="nx-ph" />}
              <a href={href(`/canal/${encodeURIComponent(s.id)}`)}>{s.title}</a>
              <button type="button" aria-label={`Tirar ${s.title}`} onClick={() => setSeeds(seeds.filter((x) => x.id !== s.id))}><Icon name="close" /></button>
            </span>
          ))}
          {!seeds.length && <span className="nx-note">Nenhum canal escolhido. Use “Escolher” nos cartões do Localizador ou busque pelo nome.</span>}
        </div>
        <SeedPicker disabled={seeds.length >= MAX_SEEDS} onPick={(s) => !ids.includes(s.id) && setSeeds([...seeds, s])} />
      </section>

      {seeds.length > 0 && (
        <ExpandPanel
          seeds={seeds}
          running={running}
          onStarted={(t) => {
            setTaskId(t.id);
            setSince(new Date(Date.now() - 60_000).toISOString());
          }}
        />
      )}
      {finished && (
        <p className={finished.status === "error" ? "nx-note bad" : "nx-note good"} role="status">
          {finished.status === "error" ? `A busca parou: ${finished.error ?? "erro"}` : finished.log.at(-1)}
          {fresh.length ? ` Os ${fresh.length} canais novos aparecem primeiro, marcados como “Novo na base”.` : ""}
        </p>
      )}
      {(running || finished) && <LiveFound log={(running ?? finished)!.log} live={Boolean(running)} />}
      {(running || finished) && <Rejections log={(running ?? finished)!.log} />}

      {seeds.length > 0 && (
        <div className="nx-toolbar">
          <div className="nx-searchrow">
            <select className="nx-select sm" value={state.get("lang")} aria-label="Idioma" onChange={(e) => state.set({ lang: e.target.value || null })}>
              {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select className="nx-select sm" value={state.get("maxAge")} aria-label="Idade do canal" onChange={(e) => state.set({ maxAge: e.target.value === "0" ? null : e.target.value })}>
              {AGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select className="nx-select sm" value={state.get("sort")} aria-label="Ordenar" onChange={(e) => state.set({ sort: e.target.value })}>
              {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {data && data.dismissed > 0 && (
              <button className="nx-btn sm" type="button" onClick={() => void api("/api/lookalike/dismissed", { method: "DELETE" }).then(reload)}>
                Mostrar {data.dismissed} {data.dismissed === 1 ? "descartado" : "descartados"}
              </button>
            )}
          </div>
        </div>
      )}

      {data && <p className="nx-note" style={{ margin: "0 0 12px" }}><b>{fmt(data.total)}</b> {data.total === 1 ? "canal parecido" : "canais parecidos"} na base{data.total > data.rows.length ? ` · mostrando ${data.rows.length}` : ""}</p>}
      {error && <ErrorBox error={error} />}
      {path && !data && !error && <Skeletons />}
      {data && !data.rows.length && (
        <Empty title="Nenhum parecido na base com esses filtros">
          Tire um filtro ou use “Buscar no YouTube” para trazer canais novos parecidos.
        </Empty>
      )}
      {data?.rows.map((row) => (
        <ChannelCard
          key={row.channelId}
          row={row}
          onDismiss={() => void dismiss(row)}
          badge={
            <span className="nx-tag blue" title={row.sharedTerms?.length ? `Em comum: ${row.sharedTerms.join(", ")}` : "Semelhança de títulos, tags, subnicho e formato"}>
              {Math.round((row.similarity ?? 0) * 100)}% parecido
            </span>
          }
        />
      ))}
    </>
  );
}

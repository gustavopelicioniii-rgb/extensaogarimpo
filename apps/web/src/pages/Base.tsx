import type { AddedDay, ChannelRowApi, FoundGroup, SavedResponse, SimilarResponse } from "@minerador/core";
import { PageHead, useMeta } from "../App";
import { useState } from "react";
import { VideoHighlights } from "../VideoHighlights";
import { Empty, ErrorBox, Loading, useTasks } from "../components";
import { api, fmt, qs, useApi, useQueryState, type Route } from "../lib";
import { ChannelRow, FinderHeader } from "../rows";
import { ChannelListView } from "../nx/ChannelList";
import { FilterCard, FilterRow, FilterTop, PillChoice, PillSelect } from "../nx/ChannelParts";

/* ------------------------------------------------------------ meus canais salvos */

export function SavedPage({ route }: { route: Route }) {
  const [revision, setRevision] = useState(0);
  const { meta, reloadMeta } = useMeta();
  const { version } = useTasks();
  const f = useQueryState(route, { folder: "" });
  const folder = f.get("folder");
  const { data, error, reload } = useApi<SavedResponse>(`/api/saved${qs({ folder, v: version })}`);
  const current = data?.folders.find((x) => String(x.id) === folder);

  const removeFromFolder = async (row: ChannelRowApi) => {
    if (!current) return;
    await api(`/api/folders/${current.id}/channels/${row.channelId}`, { method: "DELETE" });
    reload();
    reloadMeta();
    setRevision((n) => n + 1);
  };

  return (
    <div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {current && data && data.rows.length > 0 && <VideoHighlights key={current.id} folderId={current.id} revision={revision} />}
      {data && data.rows.length === 0 && !folder && (
        <Empty title="Nenhum canal salvo">
          <p>Use “+ Salvar” em qualquer canal (na lista de canais, nos parecidos ou na extensão).</p>
        </Empty>
      )}
      {data && (data.rows.length > 0 || folder) && (
        <ChannelListView
          rows={data.rows}
          route={route}
          defaultSort="entrou"
          onChanged={reload}
          emptyTitle={current ? `Nenhum canal em “${current.name}” com esses filtros` : undefined}
          top={
            <PillSelect
              label="Pasta"
              value={folder}
              onChange={(v) => f.set({ folder: v })}
              options={[["", `Todas (${fmt(meta.counts.saved)})`], ...data.folders.map((x) => [String(x.id), `${x.name} (${x.channels})`] as [string, string])]}
            />
          }
          actions={
            current
              ? (r) => (
                  <button className="btn sm ghost danger" title={`Tirar de “${current.name}”`} aria-label={`Tirar ${r.title} de “${current.name}”`} onClick={() => void removeFromFolder(r)}>
                    ✕
                  </button>
                )
              : undefined
          }
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------ seus canais acharam */

export function FoundPage({ route }: { route: Route }) {
  const { version } = useTasks();
  const f = useQueryState(route, { days: "30" });
  const { data, error, reload } = useApi<{ groups: FoundGroup[] }>(`/api/found${qs({ days: f.get("days"), v: version })}`);
  const total = data?.groups.reduce((s, g) => s + g.found.length, 0) ?? 0;
  return (
    <div>
      <p className="nx-sub-line" style={{ margin: "0 0 16px" }}>
        Canais novos que entraram por causa de um canal da sua base: pelos canais que ele destaca (relacionados) ou por títulos parecidos com os vídeos que estouraram nele (similares).
      </p>
      <FilterCard>
        <FilterRow label="Período">
          <PillChoice items={[["1", "Hoje"], ["7", "7 Dias"], ["30", "30 Dias"], ["365", "1 Ano"]].map(([id, label]) => ({ id: id!, label: label! }))} value={f.get("days")} onChange={(v) => f.set({ days: v })} />
          {data && <span className="gx-filters-total"><b className="num">{fmt(total)}</b> canais achados por <span className="num">{fmt(data.groups.length)}</span> canais seus</span>}
        </FilterRow>
      </FilterCard>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.groups.length === 0 && (
        <Empty title="Nada achado nesse período">
          <p>
            Rode <code>discover similar</code> e <code>discover related</code> (ou o ciclo automático) para seus canais trazerem outros.
          </p>
        </Empty>
      )}
      <div className="crow-list reveal">
        {data?.groups.map((g) => (
          <div className="found-group" key={g.finder.channelId}>
            <FinderHeader row={g.finder} count={g.found.length} />
            <div className="found-children gx-list">
              {g.found.map((r) => (
                <ChannelRow key={r.channelId} row={r} onChanged={reload} note={<>entrou {whenAdded(r.addedAt)} · via {r.discoveredVia ?? "—"}</>} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function whenAdded(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `hoje às ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `ontem às ${time}`;
  return `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} às ${time}`;
}

/* ------------------------------------------------------------ entraram na base */

export function AddedPage({ route }: { route: Route }) {
  const { version } = useTasks();
  const f = useQueryState(route, { days: "7" });
  const { data, error, reload } = useApi<{ days: AddedDay[] }>(`/api/added${qs({ days: f.get("days"), v: version })}`);
  const rows = data?.days.flatMap((d) => d.rows) ?? [];
  return (
    <div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && (
        <ChannelListView
          rows={rows}
          route={route}
          defaultSort="entrou"
          groupByDay
          onChanged={reload}
          emptyTitle="Nenhum canal entrou nesse período"
          top={<PillSelect label="Período" value={f.get("days")} onChange={(v) => f.set({ days: v })} options={[["1", "Hoje"], ["7", "7 dias"], ["30", "30 dias"]]} />}
          note={(r) => (
            <>
              entrou {whenAdded(r.addedAt)} · via {r.discoveredVia ?? "—"}
              {r.foundBy && (
                <>
                  {" "}
                  · achado por <a href={`#/canal/${r.foundBy.channelId}`}>{r.foundBy.title}</a>
                </>
              )}
            </>
          )}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------ canais parecidos */

const SIMILAR_SORTS: [string, string][] = [
  ["similar", "Mais parecido"],
  ["recent", "Publicou por último"],
  ["avg", "Média por vídeo"],
  ["age", "Mais novos"],
  ["views30d", "Views no mês"],
  ["subs", "Inscritos"],
];
const SIMILAR_DAYS: [string, string][] = [
  ["7", "7 Dias"],
  ["30", "1 Mês"],
  ["90", "3 Meses"],
  ["180", "6 Meses"],
  ["365", "1 Ano"],
  ["all", "Qualquer"],
];

export function SimilarPage({ id, route }: { id: string; route: Route }) {
  const { version } = useTasks();
  const f = useQueryState(route, { sort: "similar", days: "all", sameNiche: "" });
  const { data, error, reload } = useApi<SimilarResponse>(
    `/api/channels/${encodeURIComponent(id)}/similar${qs({ sort: f.get("sort"), days: f.get("days"), sameNiche: f.get("sameNiche"), v: version })}`,
  );
  return (
    <div>
      <PageHead
        eyebrow="Canais parecidos"
        title={data ? <>Parecidos com <a href={`#/canal/${encodeURIComponent(data.source.channelId)}`}>{data.source.title}</a></> : "Canais parecidos"}
        lede={data ? `${fmt(data.total)} ${data.total === 1 ? "canal parecido" : "canais parecidos"} na sua base (títulos, tags, subnicho e formato).` : undefined}
      />
      <FilterCard>
        {data?.source.nicheName && (
          <FilterTop>
            <PillSelect
              label="Nicho"
              value={f.get("sameNiche")}
              onChange={(v) => f.set({ sameNiche: v })}
              options={[
                ["", "Qualquer"],
                ["1", `Só ${data.source.nicheName}`],
              ]}
            />
          </FilterTop>
        )}
        <FilterRow label="Ordenar">
          <PillChoice arrow items={SIMILAR_SORTS.map(([id, label]) => ({ id, label }))} value={f.get("sort")} onChange={(v) => f.set({ sort: v })} />
        </FilterRow>
        <FilterRow label="Publicou há">
          <PillChoice items={SIMILAR_DAYS.map(([id, label]) => ({ id, label }))} value={f.get("days")} onChange={(v) => f.set({ days: v })} />
        </FilterRow>
      </FilterCard>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.rows.length === 0 && (
        <Empty title="Nenhum parecido com esses filtros">
          <p>A base cresce com a Descoberta; tente “Qualquer” no período ou no nicho.</p>
        </Empty>
      )}
      <div className="gx-list reveal">
        {data?.rows.map((r) => (
          <ChannelRow
            key={r.channelId}
            row={r}
            onChanged={reload}
            label={
              <span title={r.sharedTerms?.length ? `Em comum: ${r.sharedTerms.join(", ")}` : undefined}>
                {Math.round((r.similarity ?? 0) * 100)}% parecido{r.sharedTerms?.length ? ` · ${r.sharedTerms.slice(0, 3).join(", ")}` : ""}
              </span>
            }
          />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ a extensão */

/** Navegadores conectados: a extensão usa um código próprio, que dá para cancelar sem trocar a senha. */
function ExtensionAccess() {
  const { data, reload } = useApi<{ connected: number; lastUsedAt: string | null }>("/api/extension-access");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  if (!data?.connected) return null;
  const revoke = async () => {
    if (!window.confirm("Cancelar o acesso de todos os navegadores conectados? Para usar a extensão de novo, será preciso informar a senha do painel nela.")) return;
    setBusy(true);
    setFailure("");
    try {
      await api("/api/extension-access", { method: "DELETE" });
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "grid", gap: 6, justifyItems: "start" }}>
      <p className="muted" style={{ margin: 0 }}>
        {data.connected === 1 ? "1 acesso ativo" : `${data.connected} acessos ativos`} da extensão
        {data.lastUsedAt ? `, último uso em ${new Date(data.lastUsedAt).toLocaleString("pt-BR")}` : ""}.
      </p>
      <button type="button" className="btn sm" disabled={busy} onClick={() => void revoke()}>{busy ? "Cancelando…" : "Cancelar acessos da extensão"}</button>
      {failure && <ErrorBox error={failure} />}
    </div>
  );
}

export function ExtensionPage({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className="reveal">
      {!embedded && <PageHead
        eyebrow="No YouTube"
        title="A extensão"
        lede="Salve vídeos e canais nos Salvos, compare referências e prepare projetos diretamente do YouTube."
      />}
      <div className="two">
        <div className="panel pad" style={{ display: "grid", gap: 10 }}>
          <h3>Instalar (Chrome, Edge ou Brave)</h3>
          <a className="btn primary" href="/garimpo-extension.zip" download>Baixar extensão</a>
          <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
            <li>
              Baixe e extraia o ZIP. No computador de desenvolvimento, você também pode usar <code className="num">npm run ext:build</code>.
            </li>
            <li>
              Abra <code className="num">chrome://extensions</code> e ligue o <b>Modo do desenvolvedor</b>.
            </li>
            <li>
              Clique em <b>Carregar sem compactação</b> e escolha a pasta extraída que contém <code className="num">manifest.json</code>, ou <code className="num">apps/extension/dist</code> no projeto local.
            </li>
            <li>No menu da extensão, escolha <b>Site oficial</b> e conecte com a senha do painel. O computador não precisa manter um servidor ligado nesse modo.</li>
          </ol>
          <ExtensionAccess />
          <p className="muted" style={{ margin: 0 }}>
            Depois de um build novo, clique em ↻ no cartão da extensão e recarregue o YouTube.
          </p>
        </div>
        <div className="panel pad" style={{ display: "grid", gap: 8 }}>
          <h3>O que aparece</h3>
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
            <li>Selo em cada capa: outlier (canais da base) ou views ÷ inscritos (canais de fora).</li>
            <li>Vídeo: views exatas, views/hora, normal do canal, tags, capa e transcrição.</li>
            <li>Canal: números, pastas e “Medir este canal”.</li>
            <li>Busca: média, mediana, recentes, canais pequenos com 100 mil+.</li>
            <li>Filtros: ordena e filtra os vídeos da página, com planilha.</li>
            <li>Captura passiva: as views exatas dos vídeos que você abre viram snapshot, sem cota.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

import type { AddedDay, ChannelRowApi, FoundGroup, SavedResponse, SimilarResponse } from "@minerador/core";
import { PageHead, useMeta } from "../App";
import { useState } from "react";
import { VideoHighlights } from "../VideoHighlights";
import { Empty, ErrorBox, Loading, useTasks } from "../components";
import { api, fmt, qs, useApi, useQueryState, type Route } from "../lib";
import { ChannelRow, FinderHeader } from "../rows";
import { Seg } from "./Videos";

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
      <PageHead
        eyebrow="A minha base"
        title="Canais salvos"
        lede="Os canais que você guardou nas pastas, com os números do dia e os vídeos de destaque de cada um."
      />
      {data && (
        <div className="filters">
          <Seg
            value={folder}
            onChange={(v) => f.set({ folder: v })}
            options={[["", `Todas (${fmt(meta.counts.saved)})`], ...data.folders.map((x) => [String(x.id), `${x.name} (${x.channels})`] as [string, string])]}
          />
        </div>
      )}
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {current && data && data.rows.length > 0 && <VideoHighlights key={current.id} folderId={current.id} revision={revision} />}
      {data && data.rows.length === 0 && (
        <Empty title="Nenhum canal salvo">
          <p>Use “+ Salvar” em qualquer canal (na lista de canais, nos parecidos ou na extensão).</p>
        </Empty>
      )}
      {data && data.rows.length > 0 && (
        <div className="crow-list reveal">
          {data.rows.map((r) => (
            <ChannelRow
              key={r.channelId}
              row={r}
              onChanged={reload}
              actions={
                current ? (
                  <button className="btn sm ghost danger" title={`Tirar de “${current.name}”`} onClick={() => void removeFromFolder(r)}>
                    ✕
                  </button>
                ) : null
              }
            />
          ))}
        </div>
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
      <PageHead
        eyebrow="A minha base"
        title="Seus canais acharam"
        lede="Canais novos que entraram por causa de um canal da sua base: pelos canais que ele destaca (relacionados) ou por títulos parecidos com os vídeos que estouraram nele (similares)."
      />
      <div className="filters">
        <Seg value={f.get("days")} onChange={(v) => f.set({ days: v })} options={[["1", "Hoje"], ["7", "7 dias"], ["30", "30 dias"], ["365", "1 ano"]]} />
        {data && <span className="muted">{fmt(total)} canais achados por {fmt(data.groups.length)} canais seus</span>}
      </div>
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
            <div className="found-children">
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

/* ------------------------------------------------------------ entraram hoje */

function dayLabel(day: string): string {
  const today = new Date().toLocaleDateString("sv-SE");
  const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("sv-SE");
  if (day === today) return "Hoje";
  if (day === yesterday) return "Ontem";
  return new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

export function AddedPage({ route }: { route: Route }) {
  const { version } = useTasks();
  const f = useQueryState(route, { days: "7" });
  const { data, error, reload } = useApi<{ days: AddedDay[] }>(`/api/added${qs({ days: f.get("days"), v: version })}`);
  return (
    <div>
      <PageHead eyebrow="Caçar" title="Entraram na base" lede="Canais que entraram por busca, similares, relacionados, extensão ou à mão — os mais recentes primeiro." />
      <div className="filters">
        <Seg value={f.get("days")} onChange={(v) => f.set({ days: v })} options={[["1", "Hoje"], ["7", "7 dias"], ["30", "30 dias"]]} />
      </div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.days.length === 0 && <Empty title="Nenhum canal entrou nesse período" />}
      {data?.days.map((d) => (
        <section key={d.day}>
          <div className="day-head">
            <h2>{dayLabel(d.day)}</h2>
            <span>{fmt(d.rows.length)} canais</span>
          </div>
          <div className="crow-list">
            {d.rows.map((r) => (
              <ChannelRow
                key={r.channelId}
                row={r}
                onChanged={reload}
                note={
                  <>
                    entrou {whenAdded(r.addedAt)} · via {r.discoveredVia ?? "—"}
                    {r.foundBy && (
                      <>
                        {" "}
                        · achado por <a href={`#/canal/${r.foundBy.channelId}`}>{r.foundBy.title}</a>
                      </>
                    )}
                  </>
                }
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ canais parecidos */

export function SimilarPage({ id, route }: { id: string; route: Route }) {
  const { version } = useTasks();
  const f = useQueryState(route, { sort: "similar", days: "all", sameNiche: "" });
  const { data, error, reload } = useApi<SimilarResponse>(
    `/api/channels/${encodeURIComponent(id)}/similar${qs({ sort: f.get("sort"), days: f.get("days"), sameNiche: f.get("sameNiche"), v: version })}`,
  );
  return (
    <div>
      <PageHead
        eyebrow={data ? data.source.title : "Canal"}
        title="Canais parecidos"
        lede={data ? `${fmt(data.total)} ${data.total === 1 ? "canal parecido" : "canais parecidos"} na sua base (títulos, tags, subnicho e formato).` : undefined}
        actions={
          data?.source.nicheName ? (
            <Seg
              value={f.get("sameNiche")}
              onChange={(v) => f.set({ sameNiche: v })}
              options={[
                ["", "Qualquer nicho"],
                ["1", `Só ${data.source.nicheName}`],
              ]}
            />
          ) : null
        }
      />
      <div className="filters">
        <span className="muted">Ordenar por</span>
        <Seg
          value={f.get("sort")}
          onChange={(v) => f.set({ sort: v })}
          options={[
            ["similar", "Mais parecido"],
            ["recent", "Publicou por último"],
            ["avg", "Média por vídeo"],
            ["age", "Mais novos"],
            ["views30d", "Views no mês"],
            ["subs", "Inscritos"],
          ]}
        />
      </div>
      <div className="filters">
        <span className="muted">Publicou nos últimos</span>
        <Seg
          value={f.get("days")}
          onChange={(v) => f.set({ days: v })}
          options={[
            ["7", "7 dias"],
            ["30", "1 mês"],
            ["90", "3 meses"],
            ["180", "6 meses"],
            ["365", "1 ano"],
            ["all", "Tudo"],
          ]}
        />
      </div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.rows.length === 0 && (
        <Empty title="Nenhum parecido com esses filtros">
          <p>A base cresce com a Descoberta; tente “Tudo” ou “Qualquer nicho”.</p>
        </Empty>
      )}
      <div className="crow-list reveal">
        {data?.rows.map((r) => (
          <ChannelRow
            key={r.channelId}
            row={r}
            onChanged={reload}
            label={
              <span title={r.sharedTerms?.length ? `Em comum: ${r.sharedTerms.join(", ")}` : undefined}>
                {Math.round((r.similarity ?? 0) * 100)}%{r.sharedTerms?.length ? <span className="muted"> · {r.sharedTerms.slice(0, 4).join(", ")}</span> : null}
              </span>
            }
          />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ a extensão */

export function ExtensionPage({ embedded = false }: { embedded?: boolean }) {
  return (
    <div className="reveal">
      {!embedded && <PageHead
        eyebrow="No YouTube"
        title="A extensão"
        lede="Salve vídeos e canais na Biblioteca, compare referências e prepare projetos diretamente do YouTube."
      />}
      <div className="two">
        <div className="panel pad" style={{ display: "grid", gap: 10 }}>
          <h3>Instalar (Chrome, Edge ou Brave)</h3>
          <a className="btn primary" href="/garimpo-extension.zip" download>Baixar extensão 0.4.0</a>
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

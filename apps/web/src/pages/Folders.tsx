import type { FolderApi, FolderDetail } from "@minerador/core";
import { useState } from "react";
import { PageHead, useMeta } from "../App";
import { VideoHighlights } from "../VideoHighlights";
import { ChannelTable, Empty, ErrorBox, Loading, useTasks } from "../components";
import { api, fmt, href, useApi } from "../lib";

export function FoldersPage() {
  const { reloadMeta } = useMeta();
  const { data, error, reload } = useApi<{ items: FolderApi[] }>("/api/folders");
  const [name, setName] = useState("");
  const create = async () => {
    await api("/api/folders", { method: "POST", body: { name } });
    setName("");
    reload();
    reloadMeta();
  };
  return (
    <div>
      <PageHead eyebrow="Pastas" title="Seus achados" lede="Guarde canais para acompanhar. Cada pasta mostra os canais da base mais parecidos com o conjunto — os “parecidos com os meus”." />
      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void create();
        }}
      >
        <input className="input" style={{ width: 280 }} placeholder="Nome da pasta nova…" value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da pasta" />
        <button className="btn primary" disabled={!name.trim()}>
          Criar pasta
        </button>
      </form>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && (
        <Empty title="Nenhuma pasta">
          <p>Crie uma acima e salve canais pela ficha de cada canal.</p>
        </Empty>
      )}
      {data && data.items.length > 0 && (
        <div className="niche-grid reveal">
          {data.items.map((f) => (
            <a key={f.id} className="panel niche" href={href("/salvos", { folder: f.id })}>
              <h3>{f.name}</h3>
              <span className="muted">{fmt(f.channels)} canais</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function FolderPage({ id }: { id: number }) {
  const [revision, setRevision] = useState(0);
  const { reloadMeta } = useMeta();
  const { version } = useTasks();
  const { data, error, reload } = useApi<FolderDetail>(`/api/folders/${id}?v=${version}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const remove = async (channelId: string) => {
    await api(`/api/folders/${id}/channels/${channelId}`, { method: "DELETE" });
    reload();
    reloadMeta();
    setRevision((n) => n + 1);
  };
  const destroy = async () => {
    if (!window.confirm(`Apagar a pasta “${data.folder.name}”? Os canais continuam na base.`)) return;
    await api(`/api/folders/${id}`, { method: "DELETE" });
    reloadMeta();
    window.location.hash = "/pastas";
  };
  return (
    <div>
      <PageHead
        eyebrow="Pasta"
        title={data.folder.name}
        lede={`${fmt(data.channels.length)} canais salvos.`}
        actions={
          <button className="btn danger" onClick={() => void destroy()}>
            Apagar pasta
          </button>
        }
      />
      {data.channels.length > 0 && <VideoHighlights key={id} folderId={id} revision={revision} />}
      {data.channels.length === 0 ? (
        <Empty title="Pasta vazia">
          <p>Abra a ficha de um canal e clique no nome desta pasta.</p>
        </Empty>
      ) : (
        <ChannelTable
          items={data.channels}
          extra={(c) => (
            <button className="btn ghost sm danger" onClick={() => void remove(c.channelId)}>
              Tirar
            </button>
          )}
        />
      )}
      <section className="section">
        <div className="section-head">
          <h2>Parecidos com os desta pasta</h2>
          <span className="hint">comparação de texto, sem custo de API</span>
        </div>
        {data.similar.length ? (
          <ChannelTable
            items={data.similar}
            extra={(c) => {
              const s = data.similar.find((x) => x.channelId === c.channelId)!;
              return (
                <span className="muted" style={{ fontSize: 12 }}>
                  <span className="num">{Math.round(s.similarity * 100)}%</span> · {s.sharedTerms.slice(0, 3).join(", ")}
                </span>
              );
            }}
          />
        ) : (
          <Empty title="Nada parecido ainda" />
        )}
      </section>
    </div>
  );
}

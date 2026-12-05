import { useState } from "react";
import { PageHead } from "../App";
import { ErrorBox, Loading } from "../components";
import { api, useApi } from "../lib";

interface Blocked {
  channelId: string;
  title: string | null;
  reason: string;
  blockedAt: string;
}

/** Canais apagados e bloqueados a pedido (emissoras, grande mídia, notícias…): ver e desfazer. */
export function BlockedPage() {
  const { data, error, reload } = useApi<{ items: Blocked[] }>("/api/blocked");
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState("");
  const unblock = async (item: Blocked) => {
    if (!window.confirm(`Desbloquear "${item.title ?? item.channelId}"? Ele poderá voltar para a base numa próxima descoberta. Os vídeos apagados não voltam.`)) return;
    setBusy(item.channelId);
    setFailure("");
    try {
      await api(`/api/blocked/${encodeURIComponent(item.channelId)}`, { method: "DELETE" });
      reload();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div>
      <PageHead
        eyebrow="Minha base"
        title="Canais bloqueados"
        lede="Canais que você tirou da base. Nenhuma descoberta traz eles de volta. Emissoras de TV e canais de notícias também são recusados automaticamente, mesmo sem estar nesta lista."
      />
      {(error || failure) && <ErrorBox error={error || failure} />}
      {!data && !error && <Loading />}
      {data && !data.items.length && <div className="panel pad section"><h2>Nenhum canal bloqueado</h2><p>Para bloquear, use o comando <code>npm run worker -- block UC… --reason "motivo"</code>.</p></div>}
      {data && data.items.length > 0 && (
        <div className="panel section">
          <table className="nx-table">
            <thead><tr><th>Canal</th><th>Motivo</th><th>Bloqueado em</th><th /></tr></thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.channelId}>
                  <td><a href={`https://www.youtube.com/channel/${item.channelId}`} target="_blank" rel="noreferrer">{item.title ?? item.channelId}</a></td>
                  <td>{item.reason}</td>
                  <td>{new Date(item.blockedAt).toLocaleDateString("pt-BR")}</td>
                  <td><button type="button" className="btn sm" disabled={busy === item.channelId} onClick={() => void unblock(item)}>{busy === item.channelId ? "Desbloqueando…" : "Desbloquear"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { ErrorBox, Loading } from "../components";
import { api, fmtDateTime, href, useApi } from "../lib";

interface AlertItem { id: number; kind: "outlier" | "weekly"; title: string; body: string; url: string | null; createdAt: string; seenAt: string | null; sentAt: string | null; sendError: string | null }
interface AlertsResponse { items: AlertItem[]; unseen: number; delivery: string[] }

/** Configurações → Preferências e alertas: alertas de outlier e resumo semanal. */
export function AlertsPanel() {
  const { data, error, reload } = useApi<AlertsResponse>("/api/alerts");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, ok: (r: unknown) => string) => {
    setBusy(true);
    try {
      setMessage(ok(await work()));
      reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return <section className="nx-card nx-card-pad" style={{ display: "grid", gap: 12 }}>
    <div className="settings-card-head"><h2 className="nx-h2">Alertas de outlier e resumo semanal</h2>{data && data.unseen > 0 && <span className="pill ok">{data.unseen} novos</span>}</div>
    <p className="nx-sub-line">
      Avisa quando um vídeo de canal salvo passa de 5× o normal do canal (ajuste em <a href={href("/configuracoes", { secao: "uso" })}>Uso e cota → Plano de uso</a>) e
      monta um resumo da base uma vez por semana. Roda no ciclo automático e no cron diário da nuvem.
    </p>
    {error && <ErrorBox error={error} />}
    {!data && !error && <Loading />}
    {data && <>
      <p className="muted">
        Envio: {data.delivery.length ? data.delivery.map((d) => d === "telegram" ? "Telegram" : "Webhook").join(" e ") : "só no painel"}.
        {!data.delivery.length && <> Para receber no celular, defina <code>TELEGRAM_BOT_TOKEN</code> e <code>TELEGRAM_CHAT_ID</code> (ou <code>ALERT_WEBHOOK_URL</code>, ex.: Discord) no servidor.</>}
      </p>
      <div className="workbench-actions">
        <button className="btn primary sm" disabled={busy} onClick={() => void act(() => api("/api/alerts/run", { method: "POST" }), (r) => { const x = r as { outliers: number; weekly: boolean; sent: number }; return `${x.outliers} alertas novos${x.weekly ? " e o resumo semanal" : ""}${x.sent ? ` · ${x.sent} enviados` : ""}.`; })}>Procurar agora</button>
        <button className="btn sm" disabled={busy || !data.delivery.length} onClick={() => void act(() => api("/api/alerts/test", { method: "POST" }), () => "Mensagem de teste enviada.")}>Enviar teste</button>
        <button className="btn ghost sm" disabled={busy || !data.unseen} onClick={() => void act(() => api("/api/alerts/seen", { method: "POST" }), () => "Todos marcados como vistos.")}>Marcar como vistos</button>
        {message && <span className="muted" role="status">{message}</span>}
      </div>
      {data.items.length
        ? <ul className="alerts-list">{data.items.map((a) => <li key={a.id} className={a.seenAt ? "" : "unseen"}>
            <div><strong>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.title}</a> : a.title}</strong><small className="muted"> · {fmtDateTime(a.createdAt)}{a.sentAt ? " · enviado" : a.sendError ? ` · falha no envio: ${a.sendError}` : ""}</small></div>
            <p>{a.body}</p>
          </li>)}</ul>
        : <p className="muted">Nenhum alerta ainda. Salve canais em pastas para acompanhá-los.</p>}
    </>}
  </section>;
}

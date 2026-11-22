import type { MoldApi, VideoCard } from "@minerador/core";
import { Fragment, useState } from "react";
import { PageHead, useMeta } from "../App";
import { Assay, Empty, ErrorBox, Loading, useTasks } from "../components";
import { qs, useApi, useQueryState, ytVideo, type Route } from "../lib";
import { Seg } from "./Videos";

/** Destaca os [MARCADORES] do molde. */
function Template({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <span className="tpl">
      {parts.map((p, i) => (p.startsWith("[") && p.endsWith("]") ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </span>
  );
}

export function MoldsPage({ route }: { route: Route }) {
  const { meta } = useMeta();
  const { version, start, tasks } = useTasks();
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const task = tasks.find((t) => t.kind === "titles");
  const busy = sending || task?.status === "queued" || task?.status === "running";
  const f = useQueryState(route, { days: "90", minCount: "1", niche: "" });
  const { data, error } = useApi<{ items: MoldApi[] }>(`/api/molds${qs({ days: f.get("days"), minCount: f.get("minCount"), niche: f.get("niche"), v: version })}`);
  const referenceId = route.params.get("video");
  const externalTitle = route.params.get("titulo")?.slice(0,500);
  const reference = useApi<{ video: VideoCard | null; template: string | null }>(referenceId && /^[\w-]{11}$/.test(referenceId)
    ? `/api/production/video/${referenceId}?v=${version}` : null);
  return (
    <div>
      <PageHead
        eyebrow="Moldes de título"
        title="O que faz clicar"
        lede={(meta.aiAvailable ?? meta.claudeKey) ? "A IA extrai estruturas reutilizáveis dos títulos que mais se destacaram." : "A extração local identifica estruturas como listas, perguntas e tutoriais nos títulos dos vídeos coletados."}
        actions={
          <button className="btn primary" disabled={busy} onClick={async () => {
            setSending(true); setSubmitError("");
            try { await start("titles"); } catch (e) { setSubmitError((e as Error).message); } finally { setSending(false); }
          }}>
            {busy ? "Extraindo…" : "Extrair moldes novos"}
          </button>
        }
      />
      {referenceId && <section className="panel pad" aria-label="Vídeo de referência">
        <h2>Vídeo de referência</h2>
        {reference.error ? <ErrorBox error={reference.error} /> : reference.loading && /^[\w-]{11}$/.test(referenceId) ? <Loading h={48} /> : reference.data?.video ? <>
          <a href={ytVideo(reference.data.video.videoId)} target="_blank" rel="noreferrer">{reference.data.video.title}</a>
          <p>{reference.data.template ? <Template text={reference.data.template} /> : "Ainda sem molde para este título."}</p>
        </> : externalTitle && referenceId && /^[\w-]{11}$/.test(referenceId) ? <>
          <a href={ytVideo(referenceId)} target="_blank" rel="noreferrer">{externalTitle}</a>
          <p>Referência externa selecionada. Compare o título com os moldes dos vídeos já analisados na base.</p>
        </> : <p>Vídeo de referência indisponível.</p>}
      </section>}
      {busy && <p className="search-progress" role="status"><span className="spin" />{task?.log.at(-1) ?? "Preparando os títulos…"}</p>}
      {task?.status === "done" && !busy && <p className="muted" role="status">{task.log.slice(-2).join(" ")}</p>}
      {(submitError || task?.error) && <ErrorBox error={submitError || task?.error || ""} />}
      <div className="filters">
        <Seg value={f.get("days")} onChange={(v) => f.set({ days: v })} options={[["30", "30 d"], ["90", "90 d"], ["365", "1 ano"]]} />
        <Seg value={f.get("minCount")} onChange={(v) => f.set({ minCount: v })} options={[["1", "Todos"], ["2", "2+ vídeos"], ["3", "3+ vídeos"]]} />
        <select className="select" value={f.get("niche")} onChange={(e) => f.set({ niche: e.target.value })} aria-label="Nicho">
          <option value="">Todos os nichos</option>
          {meta.niches.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </div>
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && (
        <Empty title="Nenhum molde ainda">
          <p>Clique em “Extrair moldes novos” ou mostre também os moldes com um vídeo só.</p>
        </Empty>
      )}
      {data && data.items.length > 0 && (
        <div className="panel reveal">
          {data.items.map((m) => (
            <div className="mold" key={m.template}>
              <div className="mold-stat">
                <div className="big num">{m.avgOutlier.toFixed(1).replace(".", ",")}×</div>
                <div className="muted" style={{ fontSize: 11 }}>
                  médio · máx {m.maxOutlier.toFixed(0)}×
                </div>
              </div>
              <div>
                <Template text={m.template} />
                <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                  <span className="pill">{m.videos} vídeos</span>
                  <span className="pill">{m.channels} canais</span>
                  {m.trigger && <span className="pill gold">{m.trigger}</span>}
                </div>
                <ul>
                  {m.examples.map((e) => (
                    <li key={e.videoId} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <Assay value={e.outlier} />
                      <a href={ytVideo(e.videoId)} target="_blank" rel="noreferrer">
                        {e.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


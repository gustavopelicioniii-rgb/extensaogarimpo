import { PILOT_DAYS, PILOT_SEARCH_LIMIT, type PilotSearchStats, type PilotStatus } from "@minerador/core";
import { useEffect, useState } from "react";
import { ErrorBox } from "./components";
import { api, fmt, useApi, ytChannel } from "./lib";
import "./discovery-pilot.css";

const metrics: [keyof PilotSearchStats, string][] = [
  ["searches", "Buscas"], ["candidates", "Candidatos novos"], ["duplicates", "Repetidos ou conhecidos"],
  ["approved", "Aprovações na triagem"], ["added", "Entraram na base"],
];
const languages: Record<string, string> = { en: "Inglês", pt: "Português", "pt/en": "Repescagem" };
const dayLabel = (day: string) => day.split("-").slice(1).reverse().join("/");
const roundLabel = { running: "Em andamento", done: "Concluída", partial: "Parcial" };

function Counts({ stats }: { stats: PilotSearchStats }) {
  return <dl className="pilot-counts">
    {metrics.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{fmt(stats[key])}</dd></div>)}
  </dl>;
}

export function DiscoveryPilotPanel() {
  const { data, error, reload } = useApi<PilotStatus>("/api/discovery/pilot", { recoverOnReturn: true });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const active = Boolean(data?.endsBefore && data.today < data.endsBefore);
  const latest = data?.rounds[0];
  const hasRound = latest !== undefined;
  const running = latest?.status === "running" || Boolean(latest?.classifying);
  useEffect(() => {
    if (!active && !running) return;
    const timer = setInterval(reload, running || !hasRound ? 4000 : 30_000);
    return () => clearInterval(timer);
  }, [active, running, hasRound, reload]);

  async function submit(action: "start" | "classify") {
    setStarting(true);
    setStartError("");
    try {
      await api("/api/discovery/pilot/" + action, { method: "POST" });
      reload();
    } catch (e) {
      setStartError(e instanceof Error ? e.message : "Não foi possível iniciar o piloto.");
    } finally {
      setStarting(false);
    }
  }

  return <section className="panel config-card pilot-panel" id="piloto-base" aria-labelledby="pilot-heading">
    <div className="pilot-head">
      <div>
        <h2 id="pilot-heading">Ampliação da base</h2>
        <p className="muted">{PILOT_DAYS} dias de coleta, com até {PILOT_SEARCH_LIMIT} buscas diárias em inglês e português.</p>
      </div>
      {data && !data.startedDay && <button type="button" className="btn primary" disabled={starting} onClick={() => void submit("start")}>
        {starting ? "Iniciando…" : "Iniciar piloto"}
      </button>}
      {data?.startedDay && <span className="pill">{active ? "Piloto ativo" : "Piloto encerrado"}</span>}
    </div>
    {error && <ErrorBox error={error} onRetry={reload} />}
    {startError && <ErrorBox error={startError} />}
    {!data && !error && <p role="status">Carregando coleta…</p>}
    {data?.startedDay && <>
      <p className="muted">{data.rounds.length} de {PILOT_DAYS} rodadas registradas desde {dayLabel(data.startedDay)}.
        {data.scheduled ? " A coleta automática acompanha o Radar diário." : " Execute no site oficial para usar o agendamento na nuvem."}</p>
      {!latest && <p role="status">Aguardando o início da primeira rodada.</p>}
      {latest && <div className="pilot-latest">
        <h3>Rodada de {dayLabel(latest.day)} <span className="pill">{roundLabel[latest.status]}</span></h3>
        <Counts stats={latest} />
        <p className="muted">{fmt(latest.classified)} canais classificados pela IA gratuita nesta rodada.</p>
        {latest.classifying
          ? <p role="status">Classificando canais…</p>
          : latest.classificationNote && <p className="muted">{latest.classificationNote}</p>}
        {latest.day === data.today && latest.status !== "running" && !latest.classifying
          && latest.classified === 0 && latest.classificationNote && <div>
            <button type="button" className="btn" disabled={starting} onClick={() => void submit("classify")}>
              {starting ? "Iniciando…" : "Tentar classificação novamente"}
            </button>
          </div>}
        {latest.error && <p role="status">{latest.error}</p>}
      </div>}
      {data.segments.length > 0 && <details>
        <summary>Rendimento por nicho e idioma</summary>
        <div className="pilot-segments">
          {data.segments.map(item => <article key={`${item.language}/${item.topic}`} className="pilot-latest">
            <h3>{item.topic} <span className="pill">{languages[item.language] ?? item.language}</span></h3>
            <Counts stats={item} />
          </article>)}
        </div>
      </details>}
      {data.rounds.length > 1 && <details>
        <summary>Rodadas anteriores</summary>
        <div className="pilot-segments">
          {data.rounds.slice(1).map(round => <article key={round.day} className="pilot-latest">
            <h3>{dayLabel(round.day)} <span className="pill">{roundLabel[round.status]}</span></h3>
            <Counts stats={round} />
            <p className="muted">{fmt(round.classified)} canais classificados.</p>
            {round.error && <p>{round.error}</p>}
          </article>)}
        </div>
      </details>}
      {data.queue.length > 0 && <details>
        <summary>Candidatos recentes para triagem</summary>
        <ul className="pilot-queue">
          {data.queue.map(item => <li key={item.channelId}>
            <a href={ytChannel(item.channelId)} target="_blank" rel="noreferrer">{item.title ?? item.channelId}</a>
            <span className="pill">{item.status}</span>
            <small className="muted">{item.source}{item.reason && ` · ${item.reason}`}</small>
          </li>)}
        </ul>
      </details>}
    </>}
  </section>;
}

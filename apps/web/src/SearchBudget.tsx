import { href, useApi, ago, fmt } from "./lib";
import type { Overview } from "@minerador/core";
import { useEffect } from "react";

/** Medidor de uma cota: quanto ainda dá para usar hoje. */
function Meter({ label, available, used, limit, unit, exhausted }: { label: string; available: number; used: number; limit: number; unit: string; exhausted?: boolean }) {
  const left = limit > 0 ? Math.max(0, Math.min(1, available / limit)) : 0;
  const tone = exhausted || left < 0.1 ? "low" : left < 0.3 ? "mid" : "ok";
  return (
    <div className="budget-meter">
      <div className="budget-meter-head">
        <span>{label}</span>
        <b>{fmt(available)} <small>{unit} livres</small></b>
      </div>
      <div className={`budget-bar ${tone}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={available}>
        <i style={{ width: `${left * 100}%` }} />
      </div>
      <small className="budget-meter-foot">{fmt(used)} de {fmt(limit)} usados{exhausted ? " · esgotado hoje" : ""}</small>
    </div>
  );
}

/** Cota do YouTube e tamanho da base, mostrados como medidores. */
export function SearchBudget() {
  const { data, error, reload } = useApi<Overview>("/api/overview");
  useEffect(() => {
    window.addEventListener("garimpo:quota", reload);
    return () => window.removeEventListener("garimpo:quota", reload);
  }, [reload]);
  const q = data?.quota;
  return (
    <section className="search-budget" aria-label="Cota do YouTube">
      <header className="budget-head">
        <div>
          <h3>Cota do YouTube hoje</h3>
          {q && <p>Renova à meia-noite do Pacífico · {fmt(data!.counts.videos)} vídeos na base · última coleta {ago(data!.lastRefreshAt)}</p>}
        </div>
        <a className="budget-link" href={href("/configuracoes", { secao: "regras" })}>Ajustar limites</a>
      </header>
      {data && q ? (
        <div className="budget-meters">
          {q.search ? (
            <Meter label="Buscas no YouTube" available={q.search.available} used={q.search.used} limit={q.search.limit} unit="buscas" exhausted={q.search.exhausted} />
          ) : (
            <p className="budget-note">Reinicie o servidor para ver o limite de buscas.</p>
          )}
          <Meter label="Consultas gerais" available={q.available} used={q.used} limit={q.limit} unit="unidades" exhausted={q.exhausted} />
        </div>
      ) : (
        <p className="budget-note">{error ? "Não foi possível consultar a cota agora." : "Consultando a cota…"}</p>
      )}
      <details className="budget-help">
        <summary>Como a cota é contada</summary>
        <ul>
          <li>Cada página de pesquisa no YouTube gasta uma busca. Detalhar vídeos e canais gasta consultas gerais.</li>
          <li>Pesquisar na sua base e nos favoritos não gasta cota.</li>
          {q && <li>Reserva de segurança: {q.search ? `${fmt(q.search.reserve)} buscas e ` : ""}{fmt(q.reserve ?? 0)} unidades, que o Garimpo não usa.</li>}
          <li>É uma estimativa do Garimpo: se a mesma chave for usada em outro programa, o saldo real pode ser menor.</li>
          {q?.legacyAccounting && <li>O consumo antigo misturava buscas e consultas, então o saldo fica conservador até a próxima renovação.</li>}
        </ul>
      </details>
    </section>
  );
}

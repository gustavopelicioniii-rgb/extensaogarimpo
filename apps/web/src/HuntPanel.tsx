import { HUNT_LANGUAGE_LABEL, HUNT_LANGUAGES, type HuntStatus } from "@minerador/core";
import { ErrorBox } from "./components";
import { fmt, fmtDateTime, href, useApi } from "./lib";

const dayLabel = (day: string) => day.split("-").slice(1).reverse().join("/");

/** Configurações → Uso e cota: o que a caça diária (histórias, documentários e animação 2D) (agendada no PC) trouxe nos últimos dias. */
export function HuntPanel() {
  const { data, error } = useApi<HuntStatus>("/api/hunt");
  const today = data?.days[0];
  return (
    <section className="nx-card nx-card-pad hunt-panel">
      <div className="hunt-head">
        <div>
          <h2 className="nx-h2">Caça diária de canais</h2>
          <p className="nx-sub-line">
            Roda no seu PC todo dia às 7h (ou quando ele ligar) e gasta a cota do dia procurando canais de histórias,
            documentários e animação 2D em inglês, português, espanhol, alemão, russo e italiano. Canais de react, de música e de filmes completos
            são recusados. O que sobrar da cota atualiza a base inteira. Deixa 5 buscas e 1.500 unidades de reserva.
          </p>
        </div>
        <a className="nx-btn sm" href={href("/descoberta/historico")}>Ver buscas</a>
      </div>
      {error && <ErrorBox error={error} />}
      {data && !data.days.length && <p className="nx-note">Nenhuma caça registrada nos últimos 7 dias. Ela começa no próximo horário agendado.</p>}
      {data && data.days.length > 0 && (
        <>
          <p className="nx-note">Última busca {fmtDateTime(data.lastRunAt)}.</p>
          {today && (
            <div className="hunt-langs" role="list" aria-label="Buscas por idioma no dia mais recente">
              {HUNT_LANGUAGES.map((lang) => (
                <div key={lang} role="listitem" className="hunt-lang">
                  <span>{HUNT_LANGUAGE_LABEL[lang]}</span>
                  <b>{fmt(today.byLanguage[lang]?.searches ?? 0)}</b>
                  <small>{fmt(today.byLanguage[lang]?.added ?? 0)} novos</small>
                </div>
              ))}
            </div>
          )}
          <div className="nx-table-wrap">
            <table className="nx-table">
              <thead><tr><th>Dia</th><th className="num">Buscas</th><th className="num">Canais novos</th><th className="num">Unidades</th></tr></thead>
              <tbody>
                {data.days.map((d) => (
                  <tr key={d.day}><td>{dayLabel(d.day)}</td><td className="num">{fmt(d.searches)}</td><td className="num">{fmt(d.added)}</td><td className="num">{fmt(d.units)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

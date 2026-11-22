import type { RuleApi } from "@minerador/core";
import { useState } from "react";
import { PageHead } from "../App";
import { ErrorBox, Loading } from "../components";
import { api, useApi } from "../lib";

const GROUPS: [string, RegExp][] = [
  ["Métricas e coleta", /^(short|baseline|vph|refresh|maxVideos|playlist|videoSnapshot)/],
  ["Cota do YouTube", /^(dailyQuota|quotaReserve|dailySearchQuota|searchQuotaReserve)/],
  ["Fila de prioridade", /^(hot|cold)/],
  ["Descoberta", /^discover/],
  ["IA", /^ai/],
  ["Painel", /^(rarity|scheduler)/],
  ["Extensão", /^ext/],
  ["Estimativa de ganhos (US$ por mil views)", /^rpm/],
  ["Alertas", /^alert/],
];

function RuleRow({ r, onSaved }: { r: RuleApi; onSaved: () => void }) {
  const [value, setValue] = useState(String(r.value));
  const [error, setError] = useState<string | null>(null);
  const save = async (v: number | null) => {
    try {
      await api(`/api/rules/${r.key}`, { method: "PUT", body: { value: v } });
      setError(null);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const dirty = value !== String(r.value);
  return (
    <tr>
      <td className="num">{r.key}</td>
      <td>
        <input className="input num" style={{ width: 120 }} value={value} onChange={(e) => setValue(e.target.value)} aria-label={r.key} />
        {error && <div className="down" style={{ fontSize: 12 }}>{error}</div>}
      </td>
      <td className="muted num">{r.defaultValue}</td>
      <td className="r" style={{ whiteSpace: "nowrap" }}>
        <button className="btn sm" disabled={!dirty} onClick={() => void save(Number(value.replace(",", ".")))}>
          Salvar
        </button>{" "}
        <button className="btn ghost sm" disabled={!r.changed} onClick={() => (setValue(String(r.defaultValue)), void save(null))}>
          Padrão
        </button>
      </td>
    </tr>
  );
}

export function RulesPage({ embedded = false }: { embedded?: boolean }) {
  const { data, error, reload } = useApi<{ items: RuleApi[] }>("/api/rules");
  return (
    <div>
      {!embedded && <PageHead
        eyebrow="Regras"
        title="Ajustes finos"
        lede="As mesmas regras do comando `rules`. Mudanças nas métricas valem para as próximas coletas; para recalcular o que já existe, rode `npm run worker -- recalc`."
      />}
      {embedded && <p className="muted">As mudanças nas métricas valem para as próximas coletas. Para recalcular os dados existentes, use <code>npm run worker -- recalc</code>.</p>}
      {error && <ErrorBox error={error} />}
      {!data && !error && <Loading />}
      {data &&
        GROUPS.map(([title, re]) => {
          const rows = data.items.filter((r) => re.test(r.key));
          if (!rows.length) return null;
          return (
            <section className="section" key={title}>
              <div className="section-head">
                <h2>{title}</h2>
              </div>
              {title==="Cota do YouTube"&&<p className="muted">Limites locais: dailySearchQuota/searchQuotaReserve controlam buscas; dailyQuota/quotaReserve controlam unidades gerais. Ajustar aqui não aumenta a cota concedida pelo Google. Confirme os limites efetivos no Cloud Console.</p>}
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Regra</th>
                      <th>Valor</th>
                      <th>Padrão</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <RuleRow key={`${r.key}:${r.value}`} r={r} onSaved={reload} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
    </div>
  );
}

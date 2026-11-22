import { MONETIZATION_LABEL, MONTHLY_VIEWS_SOURCE_LABEL, type ChannelEarnings, type RuleApi } from "@minerador/core";
import { useState } from "react";
import { Icon } from "../Icon";
import { ErrorBox, Loading } from "../components";
import { api, fmtC, fmtDateTime, href, useApi } from "../lib";

export const usd = (n: number) =>
  `US$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: n < 10 ? 2 : 0, maximumFractionDigits: n < 10 ? 2 : 0 })}`;

/** Cartão "Monetização e ganhos estimados" da análise do canal. */
export function EarningsCard({ earnings }: { earnings: ChannelEarnings | undefined }) {
  if (!earnings) return null;
  const { monetization: m, estimate: e } = earnings;
  const tone = m.status === "likely" ? "ok" : m.status === "unlikely" ? "off" : "";
  return <section className="panel analysis-card earnings-card">
    <div className="analysis-card-head">
      <h2><Icon name="chart" />Monetização e ganhos estimados</h2>
      <a href={href("/configuracoes", { secao: "ganhos" })}>Ajustar RPM →</a>
    </div>
    <div className="earnings-row">
      <span className={`earnings-status ${tone}`}>{MONETIZATION_LABEL[m.status]}</span>
      {e ? <strong className="earnings-value">{usd(e.min)} – {usd(e.max)}<small>{m.status === "likely" ? " por mês (estimativa)" : " por mês, se monetizado"}</small></strong>
        : <span className="muted">Sem views do mês para estimar.</span>}
    </div>
    <ul className="earnings-reasons">{m.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    {e && <p className="muted">
      {fmtC(e.monthlyViews)} views/mês ({MONTHLY_VIEWS_SOURCE_LABEL[e.source]}){e.shortShare > 0 ? `, ${Math.round(e.shortShare * 100)}% de Shorts` : ""}.
      {" "}RPM {usd(e.rpm.longMin)}–{usd(e.rpm.longMax)} em longos{e.rpmSource === "niche" ? " (do nicho)" : ""} e {usd(e.rpm.shortMin)}–{usd(e.rpm.shortMax)} em Shorts.
    </p>}
    <p className="muted">
      {m.check ? `Anúncios conferidos pela extensão em ${fmtDateTime(m.check.checkedAt)}.` : "A extensão confere os anúncios quando você abre o canal no YouTube."}
      {" "}O YouTube não publica receita nem monetização de terceiros: isto é uma estimativa.
    </p>
  </section>;
}

const RPM_FIELDS: [string, string][] = [
  ["rpmLongMin", "Longos · mínimo"],
  ["rpmLongMax", "Longos · máximo"],
  ["rpmShortMin", "Shorts · mínimo"],
  ["rpmShortMax", "Shorts · máximo"],
];

interface NicheRpm { id: number; name: string; rpmMin: number | null; rpmMax: number | null; channels: number }

const parse = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

function NicheRow({ n, onSaved }: { n: NicheRpm; onSaved: () => void }) {
  const [min, setMin] = useState(n.rpmMin === null ? "" : String(n.rpmMin));
  const [max, setMax] = useState(n.rpmMax === null ? "" : String(n.rpmMax));
  const [error, setError] = useState<string | null>(null);
  const save = async (rpmMin: number | null, rpmMax: number | null) => {
    try {
      await api(`/api/earnings/niches/${n.id}`, { method: "PUT", body: { rpmMin, rpmMax } });
      setError(null);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const dirty = min !== (n.rpmMin === null ? "" : String(n.rpmMin)) || max !== (n.rpmMax === null ? "" : String(n.rpmMax));
  return <tr>
    <td>{n.name}<div className="muted" style={{ fontSize: 12 }}>{n.channels} canais</div></td>
    <td><input className="input num" style={{ width: 90 }} inputMode="decimal" placeholder="padrão" value={min} onChange={(e) => setMin(e.target.value)} aria-label={`RPM mínimo de ${n.name}`} /></td>
    <td><input className="input num" style={{ width: 90 }} inputMode="decimal" placeholder="padrão" value={max} onChange={(e) => setMax(e.target.value)} aria-label={`RPM máximo de ${n.name}`} />
      {error && <div className="down" style={{ fontSize: 12 }}>{error}</div>}</td>
    <td className="r" style={{ whiteSpace: "nowrap" }}>
      <button className="btn sm" disabled={!dirty} onClick={() => void save(parse(min), parse(max))}>Salvar</button>{" "}
      <button className="btn ghost sm" disabled={n.rpmMin === null} onClick={() => { setMin(""); setMax(""); void save(null, null); }}>Padrão</button>
    </td>
  </tr>;
}

function DefaultRpm() {
  const { data, error, reload } = useApi<{ items: RuleApi[] }>("/api/rules");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const rules = Object.fromEntries(data.items.map((r) => [r.key, r]));
  const save = async () => {
    try {
      for (const [key, value] of Object.entries(draft)) await api(`/api/rules/${key}`, { method: "PUT", body: { value: Number(value.replace(",", ".")) } });
      setDraft({});
      setMessage("RPM padrão salvo.");
      reload();
    } catch (err) {
      setMessage((err as Error).message);
    }
  };
  const reset = async () => {
    for (const [key] of RPM_FIELDS) await api(`/api/rules/${key}`, { method: "PUT", body: { value: null } });
    setDraft({});
    setMessage("Voltou ao padrão.");
    reload();
  };
  return <div className="earnings-defaults">
    {RPM_FIELDS.map(([key, label]) => <label key={key}>{label}
      <input className="input num" inputMode="decimal" value={draft[key] ?? String(rules[key]?.value ?? "")} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
      <small className="muted">padrão {rules[key]?.defaultValue}</small>
    </label>)}
    <div className="earnings-actions">
      <button className="btn primary sm" disabled={!Object.keys(draft).length} onClick={() => void save()}>Salvar</button>
      <button className="btn ghost sm" disabled={!RPM_FIELDS.some(([k]) => rules[k]?.changed)} onClick={() => void reset()}>Voltar ao padrão</button>
      {message && <span className="muted" role="status">{message}</span>}
    </div>
  </div>;
}

/** Configurações → Ganhos estimados. */
export function EarningsSettings() {
  const niches = useApi<{ items: NicheRpm[] }>("/api/earnings/niches");
  return <div className="settings-stack">
    <section className="nx-card nx-card-pad" style={{ display: "grid", gap: 12 }}>
      <h2 className="nx-h2">RPM padrão</h2>
      <p className="nx-sub-line">
        RPM é quanto o criador recebe a cada mil views, em US$. A estimativa mensal é views do mês ÷ 1.000 × RPM, com Shorts à parte.
        Os valores iniciais são faixas largas e genéricas. Troque pelo RPM real que você vê no YouTube Studio dos seus canais.
      </p>
      <DefaultRpm />
    </section>
    <section className="nx-card nx-card-pad" style={{ display: "grid", gap: 12 }}>
      <h2 className="nx-h2">RPM por nicho (vídeos longos)</h2>
      <p className="nx-sub-line">Nichos sem valor usam o padrão. Shorts sempre usam o padrão.</p>
      {niches.error && <ErrorBox error={niches.error} />}
      {!niches.data && !niches.error && <Loading />}
      {niches.data && (niches.data.items.length
        ? <div className="table-wrap"><table>
          <thead><tr><th>Nicho</th><th>Mínimo (US$)</th><th>Máximo (US$)</th><th /></tr></thead>
          <tbody>{niches.data.items.map((n) => <NicheRow key={`${n.id}:${n.rpmMin}:${n.rpmMax}`} n={n} onSaved={niches.reload} />)}</tbody>
        </table></div>
        : <p className="muted">Nenhum nicho cadastrado ainda.</p>)}
    </section>
  </div>;
}

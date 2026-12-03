import { MONETIZATION_LABEL, MONTHLY_VIEWS_SOURCE_LABEL, YPP, YPP_STATUS_LABEL, type ChannelEarnings, type RuleApi, type YppRecord, type YppStatus } from "@minerador/core";
import { useState } from "react";
import { Icon } from "../Icon";
import { Avatar, ErrorBox, Loading } from "../components";
import { api, fmt, fmtC, fmtDateTime, href, useApi } from "../lib";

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
      <a href={href("/configuracoes", { secao: "ia" })}>Ajustar RPM →</a>
    </div>
    <div className="earnings-row">
      <span className={`earnings-status ${tone}`}>{MONETIZATION_LABEL[m.status]}</span>
      {e ? <strong className="earnings-value">{usd(e.min)} – {usd(e.max)}<small>{m.status === "likely" ? " por mês (estimativa)" : " por mês, se monetizado"}</small></strong>
        : <span className="muted">Sem views do mês para estimar.</span>}
    </div>
    <ul className="earnings-reasons">{m.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    {e && <p className="muted">
      {fmtC(e.monthlyViews)} views/mês ({MONTHLY_VIEWS_SOURCE_LABEL[e.source]}){e.shortShare > 0 ? `, ${Math.round(e.shortShare * 100)}% de Shorts` : ""}.
      {" "}RPM {usd(e.rpm.longMin)}–{usd(e.rpm.longMax)} em longos{e.rpmSource === "niche" ? " (do nicho)" : e.rpmSource === "reference" ? " (referência do nicho e país)" : ""} e {usd(e.rpm.shortMin)}–{usd(e.rpm.shortMax)} em Shorts.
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

/* ------------------------------------------------ varredura de monetização (YPP + RPM) */

interface YppItem extends YppRecord {
  channelId: string; title: string; handle: string | null; avatarUrl: string | null; nicheName: string | null; country: string | null;
}

const YPP_TONE: Record<YppStatus, string> = { monetized: "ok", eligible: "ok", likely: "ok", near: "", far: "off", unknown: "" };
const YPP_SHORT: Record<YppStatus, string> = { monetized: "Monetizado", eligible: "Já cumpre", likely: "Provavelmente cumpre", near: "Perto", far: "Longe", unknown: "Sem dados" };
const RPM_SOURCE: Record<string, string> = { niche: "do nicho", reference: "referência do nicho e país", default: "padrão" };

/** Barra de progresso do melhor caminho: 4 mil horas ou 10 mi de views em Shorts. */
function YppProgress({ y }: { y: YppRecord }) {
  const hours = y.watchHours.mid / YPP.full.watchHours, shorts = y.shortsViews90d / YPP.full.shortsViews90d;
  const best = Math.min(1, Math.max(hours, shorts));
  return <div title={y.reasons.join("\n")}>
    <div className="ypp-bar"><i style={{ width: `${Math.round(best * 100)}%` }} /></div>
    <small className="muted">{shorts > hours ? `${fmtC(y.shortsViews90d)} / 10 mi views em Shorts` : `${fmtC(y.watchHours.mid)} / 4 mil horas`}</small>
  </div>;
}

/** Cartão do canal: requisitos do Programa de Parcerias pela última varredura. */
export function YppCard({ ypp }: { ypp: YppRecord | null | undefined }) {
  if (!ypp) return null;
  return <section className="panel analysis-card earnings-card">
    <div className="analysis-card-head"><h2><Icon name="chart" />Requisitos do Programa de Parcerias</h2><a href={href("/monetizacao")}>Ver todos →</a></div>
    <div className="earnings-row">
      <span className={`earnings-status ${YPP_TONE[ypp.status]}`}>{YPP_STATUS_LABEL[ypp.status]}</span>
      {ypp.entryTier && ypp.status !== "monetized" && <span className="earnings-status">Nível de entrada atingido</span>}
    </div>
    <YppProgress y={ypp} />
    <ul className="earnings-reasons">{ypp.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    <p className="muted">
      Média de views dos longos do ano: {fmtC(ypp.medianViewsLong)} · {fmt(ypp.uploads90d)} envios em 90 dias · RPM {usd(ypp.rpm.min)}–{usd(ypp.rpm.max)} ({RPM_SOURCE[ypp.rpm.source] ?? ypp.rpm.source}).
      {" "}Horas = views × duração × retenção típica; calculado em {fmtDateTime(ypp.computedAt)}.
    </p>
  </section>;
}

const STATUS_FILTERS: [string, string][] = [["", "Todos"], ["eligible,likely", "Cumprem"], ["near", "Perto"], ["far", "Longe"], ["monetized", "Monetizados"]];
const SORTS: [string, string][] = [["earnings", "Maior ganho"], ["rpm", "Maior RPM"], ["hours", "Mais horas"], ["subs", "Mais inscritos"]];

/** Página Monetização: todos os canais com requisitos do YPP, RPM e ganhos estimados. */
export function MonetizationPage() {
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("earnings");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const { data, error, reload } = useApi<{ items: YppItem[]; total: number; computedAt: string | null }>(
    `/api/monetization?${new URLSearchParams({ status, sort, q, limit: "50", offset: String(page * 50) })}`);
  const sweep = async () => { setBusy(true); try { await api("/api/monetization/sweep", { method: "POST" }); reload(); } finally { setBusy(false); } };
  return <div className="page">
    <h1 className="nx-h1">Monetização estimada</h1>
    <p className="nx-sub-line">
      Requisitos do Programa de Parcerias (1.000 inscritos + 4.000 horas em 12 meses ou 10 milhões de views de Shorts em 90 dias), RPM e ganhos do mês.
      Tudo é estimativa: o YouTube não publica horas assistidas nem receita de canais alheios.
    </p>
    <div className="earnings-actions" style={{ flexWrap: "wrap", margin: "10px 0" }}>
      {STATUS_FILTERS.map(([v, label]) => <button key={v} className={`btn sm ${status === v ? "primary" : "ghost"}`} onClick={() => { setStatus(v); setPage(0); }}>{label}</button>)}
      <select className="input" value={sort} onChange={(e) => { setSort(e.target.value); setPage(0); }} aria-label="Ordenar">
        {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <input className="input" placeholder="Nome ou @ do canal" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
      <button className="btn sm" disabled={busy} onClick={() => void sweep()}>{busy ? "Calculando…" : "Recalcular agora"}</button>
      {data?.computedAt && <span className="muted">Atualizado em {fmtDateTime(data.computedAt)} · {fmt(data.total)} canais</span>}
    </div>
    {error ? <ErrorBox error={error} /> : !data ? <Loading /> : !data.items.length
      ? <p className="muted">Nada com esses filtros. Se a lista está vazia, clique em Recalcular agora.</p>
      : <div className="table-wrap"><table>
        <thead><tr>
          <th>Canal</th><th>Situação</th><th className="r">Inscritos</th><th>Horas / Shorts</th>
          <th className="r">Média views</th><th className="r">RPM longos</th><th className="r">Ganho do mês</th>
        </tr></thead>
        <tbody>{data.items.map((y) => <tr key={y.channelId}>
          <td><a className="cell-chan" href={href(`/canal/${y.channelId}`)}><Avatar src={y.avatarUrl} />
            <span><b>{y.title}</b><small>{[y.nicheName, y.country].filter(Boolean).join(" · ") || y.handle || y.channelId}</small></span></a></td>
          <td><span className={`earnings-status ${YPP_TONE[y.status]}`} title={YPP_STATUS_LABEL[y.status]} style={{ whiteSpace: "nowrap" }}>{YPP_SHORT[y.status]}</span>{y.partial && <small className="muted"> · parcial</small>}</td>
          <td className="r num">{fmt(y.subs)}</td>
          <td><YppProgress y={y} /></td>
          <td className="r num">{fmtC(y.medianViewsLong)}</td>
          <td className="r num" title={RPM_SOURCE[y.rpm.source] ?? y.rpm.source}>{usd(y.rpm.min)}–{usd(y.rpm.max)}</td>
          <td className="r num">{y.earnings ? `${usd(y.earnings.min)}–${usd(y.earnings.max)}` : "—"}</td>
        </tr>)}</tbody>
      </table></div>}
    {data && data.total > 50 && <div className="earnings-actions" style={{ marginTop: 10 }}>
      <button className="btn sm ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>← Anterior</button>
      <span className="muted">Página {page + 1} de {Math.ceil(data.total / 50)}</span>
      <button className="btn sm ghost" disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>Próxima →</button>
    </div>}
  </div>;
}

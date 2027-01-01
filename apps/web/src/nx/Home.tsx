import type { AddedDay, Overview } from "@minerador/core";
import { useMeta } from "../App";
import { Avatar, ErrorBox, Loading, MonetizationPill, useTasks, VideoGrid } from "../components";
import { Icon, type IconName } from "../Icon";
import { ago, fmt, fmtDateTime, href, useApi } from "../lib";
import { readPreferences } from "../preferences";
import { GlobalSearch } from "./Shell";
import { fmtShort, fmtTimes } from "./ui";

interface AlertItem { id: number; kind: "outlier" | "weekly"; title: string; body: string; url: string | null; createdAt: string; seenAt: string | null }

/** Selo de outlier na escala do PRD (5.1): cinza, vermelho claro, vermelho e vermelho escuro. */
export function outlierBadgeClass(value: number | null | undefined): string {
  if (value == null || value < 2) return "nx-ox nx-ox0";
  if (value < 5) return "nx-ox nx-ox1";
  if (value < 10) return "nx-ox nx-ox2";
  return "nx-ox nx-ox3";
}

function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

/** Atalhos logo abaixo da busca. */
const QUICK_LINKS: { label: string; icon: IconName; path: string; params?: Record<string, string> }[] = [
  { label: "Outliers da semana", icon: "trend", path: "/videos", params: { aba: "base", days: "7" } },
  { label: "Canais em alta", icon: "bolt", path: "/nicho/canais/longo", params: { preset: "em-alta" } },
  { label: "Canais sem rosto", icon: "eyeOff", path: "/nicho/canais/longo", params: { preset: "sem-rosto" } },
  { label: "Nichos", icon: "target", path: "/nichos" },
  { label: "Relatório do dia", icon: "calendar", path: "/hoje" },
];

/** Início: busca no centro, outliers logo abaixo, depois o que mudou na base. */
export function Home() {
  const { meta } = useMeta();
  const { version } = useTasks();
  const overview = useApi<Overview>(`/api/overview?v=${version}`);
  const alerts = useApi<{ items: AlertItem[]; unseen: number }>(`/api/alerts?v=${version}`);
  const data = overview.data;
  const added = useApi<{ days: AddedDay[] }>(`/api/added?days=1&v=${version}`);
  // A API devolve as últimas 24 horas por dia; aqui só entra o dia de hoje em Brasília.
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const today = added.data?.days.filter((d) => d.day === todayKey).flatMap((d) => d.rows) ?? [];
  const name = readPreferences().name.trim().split(/\s+/)[0];
  const quota = data?.quota;
  const usedPct = quota && quota.limit ? Math.min(100, Math.round((quota.used / quota.limit) * 100)) : 0;
  return (
    <div className="nx-home">
      <header className="nx-hero">
        <h1 className="nx-section-title">{greeting()}{name ? `, ${name}` : ""}</h1>
        <p className="nx-sub-line">O que você quer garimpar hoje?</p>
        <GlobalSearch hero />
        <nav className="nx-hero-links" aria-label="Atalhos">
          {QUICK_LINKS.map((l) => <a key={l.label} className="nx-chip" href={href(l.path, l.params)}><Icon name={l.icon} /> {l.label}</a>)}
        </nav>
      </header>

      {overview.error && <ErrorBox error={overview.error} onRetry={overview.reload} />}

      <section>
        <div className="nx-home-sec"><h2 className="nx-h2">Outliers de hoje{" "}{data?.lastRefreshAt ? <small>atualizado {ago(data.lastRefreshAt)}</small> : null}</h2><a className="nx-link" href={href("/videos", { aba: "base" })}>Ver todos <Icon name="arrow" /></a></div>
        {!data && !overview.error ? <Loading kind="videos" n={8} />
          : data?.top.length ? <VideoGrid items={data.top.slice(0, 8)} />
          : data && <p className="nx-note">Rode uma atualização da base para ver os destaques do dia.</p>}
      </section>

      <div className="nx-kpis">
        <a className="nx-kpi" href={href("/entraram", { days: 1 })} title="Ver os canais que entraram na base">
          <small>Canais na base</small>
          <b>{data ? fmt(data.counts.channels) : "—"}</b>
          {(() => {
            const n = added.data ? today.length : meta.counts.addedToday;
            return <span className={n ? "up" : ""}>{n ? `+${fmt(n)} hoje · ver os novos` : `${data ? fmt(data.counts.faceless) : "—"} sem rosto`}</span>;
          })()}
        </a>
        <a className="nx-kpi" href={href("/videos")}>
          <small>Vídeos acompanhados</small>
          <b>{data ? fmt(data.counts.videos) : "—"}</b>
          <span>{data ? `${fmt(data.counts.niches)} nichos` : "—"}</span>
        </a>
        <a className="nx-kpi" href={href("/configuracoes", { secao: "uso" })}>
          <small>Cota do YouTube hoje</small>
          <b>{quota ? fmt(quota.available) : "—"}</b>
          <span className={quota?.exhausted ? "bad" : "warn"}>{quota ? (quota.exhausted ? "esgotada até a virada do dia" : `disponíveis de ${fmt(quota.limit)}`) : "—"}</span>
          <i className="nx-kpi-bar" aria-hidden="true"><i style={{ width: `${usedPct}%` }} /></i>
        </a>
        <a className="nx-kpi" href={href("/configuracoes", { secao: "alertas" })}>
          <small>Alertas novos</small>
          <b>{alerts.data ? fmt(alerts.data.unseen) : "—"}</b>
          <span>{alerts.data?.items[0] ? `último ${ago(alerts.data.items[0].createdAt)}` : "nenhum ainda"}</span>
        </a>
      </div>

      {today.length > 0 && (
        <section>
          <div className="nx-home-sec">
            <h2 className="nx-h2">Entraram hoje <span className="nx-home-pill">{fmt(today.length)}</span></h2>
            <a className="nx-link" href={href("/entraram", { days: 1 })}>Ver todos <Icon name="arrow" /></a>
          </div>
          <div className="nx-new-grid">
            {[...today].sort((a, b) => (b.subs ?? 0) - (a.subs ?? 0)).slice(0, 12).map((c) => (
              <a key={c.channelId} className="nx-new-chan" href={href(`/canal/${c.channelId}`)}>
                <Avatar src={c.avatarUrl} />
                <span>
                  <b>{c.title}</b>
                  <small>{c.subsHidden ? "inscritos ocultos" : `${fmtShort(c.subs)} inscritos`}{c.language ? ` · ${c.language.toUpperCase()}` : ""}{c.nicheName ? ` · ${c.nicheName}` : ""}</small>
                </span>
                {c.maxOutlier30d != null && c.maxOutlier30d >= 2 && <span className={outlierBadgeClass(c.maxOutlier30d)}>{fmtTimes(c.maxOutlier30d)}</span>}
              </a>
            ))}
          </div>
        </section>
      )}

      <div className="nx-home-cols">
        <section className="nx-card nx-card-pad">
          <div className="nx-home-sec"><h2 className="nx-h2">Canais novos que crescem</h2><a className="nx-link" href={href("/entraram")}>Ver em Minha base <Icon name="arrow" /></a></div>
          {data?.newChannels.length ? (
            <div className="nx-table-wrap">
              <table className="nx-table">
                <thead><tr><th>Canal</th><th className="num">Inscritos</th><th className="num">Maior outlier</th><th>Monetização</th></tr></thead>
                <tbody>
                  {data.newChannels.slice(0, 5).map((c) => (
                    <tr key={c.channelId}>
                      <td><a className="nx-home-chan" href={href(`/canal/${c.channelId}`)}><Avatar src={c.avatarUrl} /><span>{c.title}</span></a></td>
                      <td className="num">{c.subsHidden ? "ocultos" : fmtShort(c.subs)}</td>
                      <td className="num">{c.maxOutlier30d != null ? <span className={outlierBadgeClass(c.maxOutlier30d)}>{fmtTimes(c.maxOutlier30d)}</span> : "—"}</td>
                      <td><MonetizationPill status={c.monetization} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="nx-note">{data ? "Os canais novos aparecem aqui depois da próxima descoberta." : "Carregando…"}</p>
          )}
        </section>

        <section className="nx-card nx-card-pad">
          <div className="nx-home-sec"><h2 className="nx-h2">Alertas</h2><a className="nx-link" href={href("/configuracoes", { secao: "alertas" })}>Ver todos <Icon name="arrow" /></a></div>
          {alerts.error && <ErrorBox error={alerts.error} />}
          {alerts.data && !alerts.data.items.length && <p className="nx-note">Sem alertas. Eles chegam quando um vídeo de canal salvo passa muito do normal.</p>}
          <ul className="nx-alerts">
            {(alerts.data?.items ?? []).slice(0, 4).map((a) => (
              <li key={a.id} className={a.seenAt ? "" : "new"}>
                <span className="nx-alert-icon" aria-hidden="true"><Icon name={a.kind === "weekly" ? "calendar" : "trend"} /></span>
                <div>
                  <b>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.title}</a> : a.title}</b>
                  <small>{a.body.split("\n")[0]} · {fmtDateTime(a.createdAt)}</small>
                </div>
              </li>
            ))}
          </ul>
          <a className="nx-home-ext" href={href("/extensao")}><Icon name="puzzle" /><span><b>Extensão do Chrome</b><small>Instale ou ajuste os recursos no YouTube</small></span><Icon name="arrow" /></a>
        </section>
      </div>
    </div>
  );
}

import type { ChannelRowApi } from "@minerador/core";
import { useState, type ReactNode } from "react";
import { Empty } from "../components";
import { fmt, useQueryState, type Route } from "../lib";
import { ChannelRow } from "../rows";
import { AGES, matchesLanguage, matchesText, QUICK_FILTERS, sortRows, SORTS, withinAge } from "./channel-list";
import { LANGUAGES } from "./seeds";
import { FilterCard, FilterRow, FilterSearch, FilterTop, PillChoice, PillSelect, QuickTabs } from "./ChannelParts";

/** Dia (AAAA-MM-DD no fuso do navegador) em que o canal entrou na base. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("sv-SE");

function dayLabel(day: string): string {
  const today = new Date().toLocaleDateString("sv-SE");
  const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("sv-SE");
  if (day === today) return "Hoje";
  if (day === yesterday) return "Ontem";
  return new Date(`${day}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

/**
 * Lista de canais em cartão com abas-filtro (com contagem), busca, nicho, "Ordenar" e
 * "Criado há". Filtra e ordena no navegador o que a tela já carregou.
 */
export function ChannelListView({
  rows,
  route,
  defaultSort = "media",
  groupByDay = false,
  top,
  note,
  actions,
  onChanged,
  emptyTitle = "Nenhum canal com esses filtros",
}: {
  rows: ChannelRowApi[];
  route: Route;
  defaultSort?: string;
  /** Em "Entrou por último", separa os cartões por dia de entrada. */
  groupByDay?: boolean;
  /** Dropdowns da própria tela (Pasta, Período…), antes do Nicho e da busca. */
  top?: ReactNode;
  note?: (row: ChannelRowApi) => ReactNode;
  actions?: (row: ChannelRowApi) => ReactNode;
  onChanged?: () => void;
  emptyTitle?: string;
}) {
  const f = useQueryState(route, { rapido: "todos", ordem: defaultSort, idade: "", nicho: "", idioma: "" });
  const [text, setText] = useState("");
  const quick = QUICK_FILTERS.find((q) => q.id === f.get("rapido")) ?? QUICK_FILTERS[0];
  const niche = f.get("nicho");
  const lang = f.get("idioma");
  // Só os idiomas que aparecem na lista (mais o escolhido, para não sumir da caixa).
  const langs = LANGUAGES.filter(([code]) => !code || code === lang || (code === "nao-pt" ? rows.some((r) => r.language !== "pt") : rows.some((r) => r.language === code)));
  const niches = [...new Set(rows.map((r) => r.nicheName).filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b, "pt-BR"));

  // Cada filtro conta sobre o resultado dos outros, como nas abas do print: a contagem diz quantos sobram ao clicar.
  const base = rows.filter((r) => matchesText(r, text) && (!niche || r.nicheName === niche) && matchesLanguage(r, lang));
  const byQuick = base.filter((r) => quick.test(r));
  const visible = sortRows(byQuick.filter((r) => withinAge(r, f.get("idade"))), f.get("ordem"));
  const quickItems = QUICK_FILTERS.map((q) => ({ id: q.id, label: q.label, count: base.filter((r) => withinAge(r, f.get("idade")) && q.test(r)).length })).filter(
    (q) => q.id === "todos" || q.count > 0 || q.id === quick.id,
  );
  const ageItems = AGES.map((a) => ({ id: a.id, label: a.label, count: byQuick.filter((r) => withinAge(r, a.id)).length }));
  const byDay = groupByDay && f.get("ordem") === "entrou";

  return (
    <>
      <QuickTabs label="Filtros rápidos" items={quickItems} value={quick.id} onChange={(id) => f.set({ rapido: id })} />
      <FilterCard>
        <FilterTop>
          {top}
          {niches.length > 0 && (
            <PillSelect label="Nicho" value={niche} options={[["", "Todos"], ...niches.map((n) => [n, n] as [string, string])]} onChange={(v) => f.set({ nicho: v })} />
          )}
          {langs.length > 1 && <PillSelect label="Idioma" value={lang} options={langs} onChange={(v) => f.set({ idioma: v })} />}
          <FilterSearch value={text} onChange={setText} placeholder="Buscar canal, nicho ou subnicho…" />
          <span className="gx-filters-total" aria-live="polite">
            <b className="num">{fmt(visible.length)}</b> de <span className="num">{fmt(rows.length)}</span> canais
          </span>
        </FilterTop>
        <FilterRow label="Ordenar">
          <PillChoice arrow items={SORTS.map((s) => ({ id: s.id, label: s.label }))} value={f.get("ordem")} onChange={(id) => f.set({ ordem: id })} />
        </FilterRow>
        <FilterRow label="Criado há">
          <PillChoice items={ageItems} value={f.get("idade")} onChange={(id) => f.set({ idade: id })} />
        </FilterRow>
      </FilterCard>
      {visible.length === 0 ? (
        <Empty title={emptyTitle}>
          <p>{rows.length ? "Tire um filtro ou mude a busca." : "Ainda não há canais aqui."}</p>
        </Empty>
      ) : (
        <div className="gx-list">
          {visible.map((r, i) => {
            const day = byDay ? dayOf(r.addedAt) : null;
            const newDay = day !== null && (i === 0 || dayOf(visible[i - 1]!.addedAt) !== day);
            return (
              <div key={r.channelId} style={{ display: "contents" }}>
                {newDay && (
                  <div className="gx-day">
                    <h2>{dayLabel(day!)}</h2>
                    <span>{fmt(visible.filter((x) => dayOf(x.addedAt) === day).length)} canais</span>
                  </div>
                )}
                <ChannelRow row={r} onChanged={onChanged} note={note?.(r)} actions={actions?.(r)} />
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

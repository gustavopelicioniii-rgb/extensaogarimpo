import type { ResearchIntent } from "@minerador/core";
import { Icon } from "../Icon";
import { api } from "../lib";
import { FILTER_DEFAULTS } from "./Filters";

export type AiIntent = ResearchIntent & { aiError?: string };

/** Exemplo mostrado no campo quando a pesquisa por descrição está ligada. */
export const AI_PLACEHOLDER = "Descreva o que procura: canais com menos de 90 dias em inglês sobre carros e motos";

/** Pede ao servidor a leitura do pedido (IA, com regras locais de reserva). */
export function interpretIntent(text: string) {
  return api<AiIntent>("/api/research/intent/ai", { method: "POST", body: { text } });
}

/**
 * Filtros da tela para aplicar a leitura: zera o que o pedido não citou (para um filtro antigo não esconder
 * resultados) e pede a busca automática no YouTube.
 */
export function intentPatch(intent: AiIntent): Record<string, string | null> {
  const patch: Record<string, string | null> = Object.fromEntries(Object.keys(FILTER_DEFAULTS).map((key) => [key, null]));
  return { ...patch, ...intent.criteria, pagina: null, auto: "1" };
}

/** Faixa que mostra o que a IA entendeu, logo abaixo da barra de pesquisa. */
export function IntentSummary({ intent, onEdit, onClose }: { intent: AiIntent; onEdit: () => void; onClose: () => void }) {
  const byAi = intent.method === "ia";
  return (
    <section className="intent-summary" aria-label="Como a pesquisa foi entendida" aria-live="polite">
      <div className="intent-summary-head">
        <Icon name="sparkle" />
        <strong>{byAi ? "A IA entendeu assim" : "Entendido pelas regras locais"}</strong>
        <span className="muted">
          {byAi ? `modelo ${intent.model}` : intent.aiError ? "a IA não respondeu" : "IA não configurada"}
          {intent.estimatedUnits ? ` · cerca de ${intent.estimatedUnits} unidades da cota` : ""}
        </span>
        <span className="intent-summary-actions">
          <button type="button" className="btn ghost sm" onClick={onEdit}>Editar pedido</button>
          <button type="button" className="research-clear" aria-label="Fechar resumo" onClick={onClose}><Icon name="close" /></button>
        </span>
      </div>
      <ul>{intent.explanations.map((line) => <li key={line}>{line}</li>)}</ul>
      {intent.warnings.map((line) => <p key={line} className="intent-summary-warning">{line}</p>)}
      <p className="muted intent-summary-note">Ajuste qualquer filtro abaixo e clique em Pesquisar para repetir a busca.</p>
    </section>
  );
}

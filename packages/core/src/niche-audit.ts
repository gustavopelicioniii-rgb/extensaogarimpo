import { catalogNiche, NICHE_CATALOG } from "./niche-catalog";

/**
 * Auditoria dos rótulos de canal (Fase 1 do plano de IA, 03/12/2026): aponta o que está faltando ou não bate com o
 * conteúdo. É heurística (palavras-chave do catálogo), então devolve suspeitas para conferir, não correções.
 */
export interface LabelAuditInput {
  title: string;
  niche: string | null;
  subniche: string | null;
  contentFormat: string | null;
  videoTitles: readonly string[];
}

export type LabelIssue = "sem_nicho" | "nicho_fora_do_catalogo" | "sem_subnicho" | "sem_formato" | "nicho_nao_bate";

export const LABEL_ISSUE_TEXT: Record<LabelIssue, string> = {
  sem_nicho: "sem nicho",
  nicho_fora_do_catalogo: "nicho fora do catálogo",
  sem_subnicho: "sem subnicho",
  sem_formato: "sem formato",
  nicho_nao_bate: "nicho não bate com subnicho e títulos",
};

export function auditChannelLabel(input: LabelAuditInput): LabelIssue[] {
  const issues: LabelIssue[] = [];
  const niche = (input.niche ?? "").trim();
  if (!niche) issues.push("sem_nicho");
  else if (!(NICHE_CATALOG as readonly string[]).includes(niche)) issues.push("nicho_fora_do_catalogo");
  if (!(input.subniche ?? "").trim()) issues.push("sem_subnicho");
  if (!(input.contentFormat ?? "").trim()) issues.push("sem_formato");
  if (niche && niche !== "Outros" && (NICHE_CATALOG as readonly string[]).includes(niche)) {
    const bySub = catalogNiche(null, input.subniche ?? "");
    const byTitles = catalogNiche(null, `${input.title} ${input.videoTitles.join(" ")}`);
    if (bySub !== niche && byTitles !== niche && !(bySub === "Outros" && byTitles === "Outros")) issues.push("nicho_nao_bate");
  }
  return issues;
}

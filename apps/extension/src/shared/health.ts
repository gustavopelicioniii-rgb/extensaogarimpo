/**
 * Diagnóstico dos pontos de encaixe: cada peça do Garimpo dentro do YouTube registra se achou o
 * lugar dela. O YouTube muda o HTML sem aviso; o menu da extensão mostra o que parou de aparecer.
 */
export const HEALTH_KEY = "grmAnchorHealth";

export const ANCHOR_LABELS: Record<string, string> = {
  "grm-quick": "Cartão \"Análise rápida\" do canal",
  "grm-ch-actions": "Botões no cabeçalho do canal",
  "grm-tabs": "Abas extras do canal",
  "grm-video": "Cartão do vídeo (coluna da direita)",
  "grm-owner-pill": "Pílula ao lado de Inscrever-se",
  "grm-similar-chip": "Atalho \"Vídeos semelhantes\"",
  "grm-nav": "Botão do Garimpo na barra do YouTube",
  "grm-filter-btn": "Botão Filtros ao lado da busca",
};

export interface AnchorStatus {
  ok: boolean;
  at: number;
  /** Tipo de página (watch, channel, search…), sem a URL. */
  page: string;
}
export type AnchorHealth = Record<string, AnchorStatus>;

export async function readHealth(): Promise<AnchorHealth> {
  try {
    return ((await chrome.storage.local.get(HEALTH_KEY))[HEALTH_KEY] as AnchorHealth | undefined) ?? {};
  } catch {
    return {};
  }
}

const last = new Map<string, boolean>();

/** Grava só quando o estado muda (ou a cada hora), para não escrever no storage a cada navegação. */
export async function recordAnchor(id: string, ok: boolean, page: string, now = Date.now()): Promise<void> {
  if (!(id in ANCHOR_LABELS)) return;
  const health = await readHealth();
  const prev = health[id];
  if (last.get(id) === ok && prev && prev.ok === ok && now - prev.at < 3_600_000) return;
  last.set(id, ok);
  health[id] = { ok, at: now, page };
  try {
    await chrome.storage.local.set({ [HEALTH_KEY]: health });
  } catch {
    // Storage indisponível: o diagnóstico é só informativo.
  }
}

/** Itens com falha recente (últimos 7 dias), para o aviso do menu. */
export function failing(health: AnchorHealth, now = Date.now()): string[] {
  return Object.entries(health)
    .filter(([, s]) => !s.ok && now - s.at < 7 * 86_400_000)
    .map(([id]) => ANCHOR_LABELS[id] ?? id);
}

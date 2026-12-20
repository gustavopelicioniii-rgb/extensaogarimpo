/**
 * Diagnóstico dos pontos de encaixe: cada peça do Garimpo dentro do YouTube registra se achou o
 * lugar dela. O YouTube muda o HTML sem aviso; o menu da extensão mostra o que parou de aparecer.
 */
const PREFIX = "grmAnchor:";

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

/** Uma chave por peça: gravações simultâneas não apagam umas às outras. */
const keys = Object.keys(ANCHOR_LABELS).map((id) => PREFIX + id);

export async function readHealth(): Promise<AnchorHealth> {
  try {
    const stored = await chrome.storage.local.get<Record<string, AnchorStatus | undefined>>(keys);
    const health: AnchorHealth = {};
    for (const key of keys) if (stored[key]) health[key.slice(PREFIX.length)] = stored[key];
    return health;
  } catch {
    return {};
  }
}

export async function clearHealth(): Promise<void> {
  // "grmAnchorHealth" é o formato único das versões até 0.11.
  await chrome.storage.local.remove([...keys, "grmAnchorHealth"]);
}

const last = new Map<string, { ok: boolean; at: number }>();

/** Grava só quando o estado muda (ou a cada hora), para não escrever no storage a cada navegação. */
export async function recordAnchor(id: string, ok: boolean, page: string, now = Date.now()): Promise<void> {
  if (!(id in ANCHOR_LABELS)) return;
  const prev = last.get(id);
  if (prev && prev.ok === ok && now - prev.at < 3_600_000) return;
  last.set(id, { ok, at: now });
  try {
    await chrome.storage.local.set({ [PREFIX + id]: { ok, at: now, page } satisfies AnchorStatus });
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

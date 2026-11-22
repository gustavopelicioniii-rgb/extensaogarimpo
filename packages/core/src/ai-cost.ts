/** Preço por 1 milhão de tokens (US$), API da Anthropic, tabela de 03/11/2026. */
export const MODEL_PRICES: Readonly<Record<string, { input: number; output: number }>> = {
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** Custo estimado em US$; null para modelo fora da tabela. */
export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const price = MODEL_PRICES[model];
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

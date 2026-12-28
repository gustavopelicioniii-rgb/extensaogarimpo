/**
 * Roda `fn` com no máximo `limit` itens ao mesmo tempo e devolve os resultados na ordem da entrada.
 * No primeiro erro não começa mais nada, espera o que já estava em andamento e então relança.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0, failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i]!); } catch (error) { failed = true; throw error; }
    }
  };
  const done = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, worker));
  const bad = done.find((r) => r.status === "rejected");
  if (bad) throw bad.reason;
  return out;
}

/** Fila de consulta dos vídeos da página. Com o servidor fora, espera cada vez mais antes de tentar de novo. */
import { lookupChunk, state } from "./state";

const FIRST_WAIT_MS = 5_000;
const MAX_WAIT_MS = 5 * 60_000;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let retryAt = 0;
let onResult: () => void = () => undefined;

/** Espera depois da n-ésima falha seguida: 5 s, 10 s, 20 s… até 5 min. */
export const retryWait = (n: number) => Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** Math.max(0, n - 1));

export function onLookupResult(fn: () => void) {
  onResult = fn;
}

function schedule() {
  if (!state.pending.size || timer || state.dead) return;
  timer = setTimeout(() => void flush(), Math.max(250, retryAt - Date.now()));
}

export function queueLookups(ids: string[]) {
  for (const id of ids) if (!state.data.has(id) && !state.requested.has(id)) state.pending.add(id);
  schedule();
}

async function flush() {
  timer = undefined;
  const ids = [...state.pending];
  state.pending.clear();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    chunk.forEach((id) => state.requested.add(id));
    const res = await lookupChunk(chunk);
    if (!res.ok) {
      chunk.forEach((id) => state.requested.delete(id));
      ids.slice(i).forEach((id) => state.pending.add(id));
      retryAt = Date.now() + retryWait(++failures);
      break;
    }
    failures = 0;
    retryAt = 0;
  }
  schedule();
  onResult();
}

/** Tenta agora, sem esperar (botão "Tentar agora" ou conexão trocada no menu). */
export function retryLookups() {
  failures = 0;
  retryAt = 0;
  clearTimeout(timer);
  timer = undefined;
  schedule();
}

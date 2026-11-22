/** Dados de uma descrição pública que valem ser revisados como divulgação. */
const DISCLOSURE = /\b(patrocinad[oa]s? por|patroc[ií]nio de|parceria paga|publicidade|links? (?:de )?afiliados?|sponsored by|paid (?:partnership|promotion)|affiliate links?|ad disclosure|colaboraci[oó]n pagada|patrocinad[oa] por)\b|#(?:ad|publi|publicidade)\b/iu;

export function findDisclosures(description: string): string[] {
  return [...new Set(description.slice(0, 60_000).split(/\r?\n/).map(s => s.trim()).filter(s => DISCLOSURE.test(s)))]
    .slice(0, 30).map(s => s.slice(0, 600));
}

export function formatTimestamp(seconds: number): string {
  const sec = Math.max(0, Math.floor(seconds));
  const min = Math.floor(sec / 60);
  const tail = String(sec % 60).padStart(2, "0");
  return min < 60 ? `${min}:${tail}` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}:${tail}`;
}

export function readTimestamp(input: string): number | null {
  if (!/^(?:\d{1,3}:)?\d{1,3}:[0-5]\d$/.test(input)) return null;
  const parts = input.split(":").map(Number);
  if (parts.length === 3 && parts[1]! > 59) return null;
  return parts.reduce((a, b) => a * 60 + b, 0);
}

export function suggestAdBreaks(duration: number, markers: readonly number[]): number[] {
  if (!Number.isFinite(duration) || duration < 480) return [];
  const available = [...new Set(markers)].filter(t => Number.isFinite(t) && t >= 120 && t <= duration - 90).sort((a,b) => a-b);
  const selected: number[] = [];
  for (const marker of available) {
    if (selected.length >= 8) break;
    if (marker - (selected.at(-1) ?? -Infinity) >= 240) selected.push(marker);
  }
  return selected;
}

const normalized = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const positive = new Set(["obrigado","obrigada","excelente","otimo","adorei","incrivel","parabens","great","awesome","excellent","love","thanks","amazing","genial","gracias","perfect"]);
const negative = new Set(["pessimo","horrivel","enganoso","errado","decepcionante","terrible","wrong","fake","misleading","awful","disappointing","horrible","falso"]);
const stop = new Set("para por com como mais isso esse essa este esta aquele muito voce sobre video canal fazer pode foram pelo that this with what when where your they have more just from about would please could really into because gracias great thanks obrigado obrigada".split(" "));

export function summarizeComments(comments: readonly string[]) {
  const sentiments = { positive: 0, negative: 0, mixed: 0, unclear: 0 };
  const terms = new Map<string, number>();
  const questions = new Map<string, string>();
  for (const comment of comments.slice(0, 500)) {
    const words = new Set(normalized(comment).match(/[\p{L}]{3,}/gu) ?? []);
    const pos = [...words].some(w => positive.has(w)), neg = [...words].some(w => negative.has(w));
    sentiments[pos && neg ? "mixed" : pos ? "positive" : neg ? "negative" : "unclear"]++;
    for (const term of words) if (term.length >= 4 && !stop.has(term) && !positive.has(term) && !negative.has(term)) terms.set(term, (terms.get(term) ?? 0) + 1);
    const question = comment.match(/[^.!?\n]{5,}\?/u)?.[0].trim();
    if (question && questions.size < 8) questions.set(normalized(question), question.slice(0, 200));
  }
  return {
    sentiments,
    repeated: [...terms].filter(([,count]) => count >= 2).sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0, 8),
    questions: [...questions.values()],
  };
}


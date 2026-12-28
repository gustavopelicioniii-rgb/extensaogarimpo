/**
 * JSON para o Postgres. O jsonb recusa o caractere nulo e metade de um par substituto (emoji cortado ao meio),
 * e um texto assim derrubaria o lote inteiro: esses pedaços saem antes de gravar.
 */
export const json = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "").replace(/\p{Surrogate}/gu, "") : v));

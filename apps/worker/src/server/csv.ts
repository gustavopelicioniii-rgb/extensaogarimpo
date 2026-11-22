/**
 * CSV para o Excel em português: separador ";", vírgula decimal e BOM UTF-8
 * (sem o BOM, o Excel abre os acentos errado).
 */
export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const cell = (v: string | number | boolean | null | undefined): string => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v).replace(".", ",");
    if (typeof v === "boolean") return v ? "sim" : "não";
    const s = String(v);
    // Fórmula começando com = + - @ é neutralizada (injeção de fórmula no Excel).
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

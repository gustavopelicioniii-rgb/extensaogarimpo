/** Telas abertas sem senha. O que não está aqui (gravações, exportações, extensão, fila de vídeo) continua pedindo. */
const PUBLIC_READS = new Set([
  "added", "ai", "alerts", "assessments", "blocked", "bookmarks", "channel-analysis", "channels", "coverage", "discovery", "earnings",
  "extension-access", "finder", "folders", "found", "hunt", "library", "lookalike", "meta", "molds", "monetization", "niches",
  "opportunities", "overview", "production", "radar", "research", "research-jobs", "research-keywords", "research-saved", "rules",
  "saved", "settings", "tasks", "thumbnail-versions", "thumbs", "video-highlights", "videos", "watch-searches",
]);

export function publicRead(method: string, path: string): boolean {
  // Caminho codificado (ex.: %65xport) seria decodificado depois, na rota: não passa.
  if (method !== "GET" || path.includes("%")) return false;
  if (path === "/api/ext/features") return true;
  const [, api, area, ...rest] = path.split("/");
  return api === "api" && PUBLIC_READS.has(area ?? "") && rest[0] !== "export";
}

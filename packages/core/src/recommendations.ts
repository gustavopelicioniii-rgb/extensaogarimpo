import type { VideoCard } from "./api";
export interface RadarPreferences {
  topic: string;
  languages: string[];
  format: "all" | "long" | "shorts";
  maxSubs: number | null;
}
export const DEFAULT_RADAR_PREFERENCES: RadarPreferences = { topic: "", languages: ["pt", "en"], format: "all", maxSubs: null };
export function matchesRadarPreferences(video: VideoCard, preferences?: RadarPreferences): boolean {
  if (!preferences) return true;
  const p = preferences;
  return (!p.topic || `${video.title} ${video.nicheName ?? ""}`.toLocaleLowerCase().includes(p.topic.toLocaleLowerCase()))
    && (!p.languages.length || p.languages.includes((video.audioLanguage ?? "").split("-")[0]!))
    && (p.format === "all" || video.isShort === (p.format === "shorts"))
    && (p.maxSubs === null || (video.subs !== null && video.subs <= p.maxSubs));
}
export function recommendationReasons(video: VideoCard, now = Date.now()): string[] {
  const reasons: string[] = [];
  if (video.outlier !== null && video.outlier >= 2) reasons.push(`${video.outlier.toLocaleString("pt-BR", {maximumFractionDigits:1})}× a mediana do canal`);
  if (video.vph !== null) reasons.push("Ritmo medido entre as últimas coletas");
  else if (video.vphLifetime !== null) reasons.push("Ritmo estimado pela média desde a publicação");
  const age = now - Date.parse(video.publishedAt);
  if (age >= 0 && age <= 7 * 86400000) reasons.push("Publicado nos últimos 7 dias");
  if (video.isFaceless === true) reasons.push("Canal classificado como sem rosto");
  return reasons.length ? reasons : ["Referência da última varredura; sem histórico suficiente para medir crescimento"];
}

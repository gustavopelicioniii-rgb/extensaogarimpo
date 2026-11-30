import { normalizeText } from "@minerador/core";

export const CHANNEL_PATTERNS = {
  documentary: {
    label: "Documentário",
    terms: { pt: "documentário", en: "documentary" },
    match: /\b(?:documenta(?:ry|ries|rio|rios)|docuseries|documentary film)\b/,
  },
  animation: {
    label: "Animação explicativa",
    terms: { pt: "explicado animação 2D", en: "animated explainer" },
    match: /\b(?:(?:2d|whiteboard|map|stickman|stick figure|mapa) animat\w*|animacao 2d|animacoes 2d|animated (?:explain\w*|documentar\w*|history|maps?|storytelling|education)|(?:history|geography|[a-z]+ explained) animated|(?:historia|documentario|mapa) animad[oa]|explicad[oa] (?:em|com) animacao|cartoon explainer|stick ?(?:man|figures?))\b/,
  },
} as const;

export type ChannelPattern = keyof typeof CHANNEL_PATTERNS;
export type PatternLanguage = "pt" | "en";

export function hasChannelPattern(pattern: ChannelPattern, text: string) {
  return CHANNEL_PATTERNS[pattern].match.test(normalizeText(text).replace(/[^\p{L}\p{N}]+/gu, " "));
}

export function detectChannelPattern(text: string): ChannelPattern | null {
  return (["animation", "documentary"] as const).find(pattern => hasChannelPattern(pattern, text)) ?? null;
}

export function patternQuery(topic: string, pattern: ChannelPattern, language: PatternLanguage) {
  return hasChannelPattern(pattern, topic) ? topic.trim() : `${topic.trim()} ${CHANNEL_PATTERNS[pattern].terms[language]}`;
}

export function patternEvidence(
  pattern: ChannelPattern,
  channelDescription: string,
  videos: readonly { id: string; title: string; description?: string; tags?: string[] }[],
) {
  const matched = videos.filter(video => hasChannelPattern(pattern, [video.title, ...(video.tags ?? []), video.description?.slice(0, 700)].join(" ")));
  const declared = hasChannelPattern(pattern, channelDescription);
  return { matched, declared, recurring: matched.length >= 2 && matched.length * 2 >= videos.length };
}

const THEMATIC_SIGNALS = [
  /\b(?:engenharia|engineering|megaprojects?|megaobras?|construction|construcao|infrastruc\w*|infraestrut\w*|bridge[s]?|pontes?|tunnels?|tuneis|dams?|barragens?|obras)\b/,
  /\b(?:countries|nations?|paises|nation|nacoes|geopolitic\w*|maps?|mapas?|territor\w*|borders?|fronteiras?|empires?|imperios?|civilizations?|civilizacoes|geograf\w*|geograph\w*)\b/,
  /\b(?:space|espaco|astronom\w*|planets?|planetas?|galax\w*|spacecraft|rockets?|foguetes?|nasa|spacex)\b/,
  /\b(?:ships?|navios?|shipwreck\w*|naufrag\w*|naval|maritime|maritimo|submarin\w*)\b/,
  /\b(?:cars?|carros?|motorcycles?|motocicletas?|motos?|automot\w*|engine[s]?|motores?|restauracao|restoration)\b/,
];

export function hasRecurringTopic(query: string, titles: readonly string[]) {
  const chosen = THEMATIC_SIGNALS.filter(signal => signal.test(normalizeText(query)));
  if (!chosen.length) return true;
  return titles.filter(title => chosen.some(signal => signal.test(normalizeText(title)))).length >= 2;
}

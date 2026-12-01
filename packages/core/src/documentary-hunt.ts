/**
 * Caça diária (histórias, documentários e animação 2D): termos de busca em seis idiomas, alternados para que cada idioma
 * receba buscas todos os dias e o tema mude de um dia para o outro.
 */
import { DAY_MS } from "./stats";
import { titleToTopicQuery } from "./discovery";

export const HUNT_LANGUAGES = ["en", "pt", "es", "de", "ru", "it"] as const;
export type HuntLanguage = (typeof HUNT_LANGUAGES)[number];

export const HUNT_LANGUAGE_LABEL: Record<HuntLanguage, string> = {
  en: "Inglês", pt: "Português", es: "Espanhol", de: "Alemão", ru: "Russo", it: "Italiano",
};

/** Região que orienta a busca do YouTube para cada idioma (não confirma o país do canal). */
export const HUNT_REGION: Record<HuntLanguage, string> = { en: "US", pt: "BR", es: "MX", de: "DE", ru: "RU", it: "IT" };

/**
 * Os mesmos 16 assuntos, na mesma ordem, em cada idioma: histórias (História, mistérios, mitologia, histórias
 * narradas) e animação 2D de personagens em vários estilos. Música e react ficam de fora (pedido de 01/12/2026).
 */
export const HUNT_THEMES: Record<HuntLanguage, readonly string[]> = {
  en: [
    "ancient history documentary", "world war 2 stories", "medieval history stories", "unsolved mysteries stories",
    "true stories narrated", "scary stories narrated", "bible stories", "mythology stories",
    "history for sleep", "life story biography", "2d animated story", "animated stories cartoon",
    "stickman animation history", "2d animation explained", "animated horror stories", "animated fairy tales",
  ],
  pt: [
    "documentário história antiga", "histórias da segunda guerra mundial", "histórias da idade média", "histórias de mistérios não resolvidos",
    "histórias reais narradas", "histórias de terror narradas", "histórias bíblicas", "histórias da mitologia",
    "história para dormir", "história de vida biografia", "história animada 2d", "histórias animadas desenho",
    "animação stickman história", "animação 2d explicando", "histórias de terror animadas", "contos de fadas animados",
  ],
  es: [
    "documental historia antigua", "historias de la segunda guerra mundial", "historias de la edad media", "historias de misterios sin resolver",
    "historias reales narradas", "historias de terror narradas", "historias bíblicas", "historias de mitología",
    "historia para dormir", "historia de vida biografía", "historia animada 2d", "historias animadas caricatura",
    "animación stickman historia", "animación 2d explicada", "historias de terror animadas", "cuentos de hadas animados",
  ],
  de: [
    "Dokumentation antike Geschichte", "Geschichten Zweiter Weltkrieg", "Geschichten aus dem Mittelalter", "ungelöste Rätsel Geschichten",
    "wahre Geschichten erzählt", "Gruselgeschichten erzählt", "biblische Geschichten", "Mythologie Geschichten",
    "Geschichte zum Einschlafen", "Lebensgeschichte Biografie", "2D animierte Geschichte", "animierte Geschichten Cartoon",
    "Strichmännchen Animation Geschichte", "2D Animation erklärt", "animierte Horrorgeschichten", "animierte Märchen",
  ],
  ru: [
    "документальный фильм древняя история", "истории второй мировой войны", "истории средневековья", "истории нераскрытых тайн",
    "реальные истории рассказ", "страшные истории рассказ", "библейские истории", "мифология истории",
    "история перед сном", "история жизни биография", "2д анимация история", "анимационные истории мультфильм",
    "стикмен анимация история", "2д анимация объяснение", "страшные истории анимация", "анимированные сказки",
  ],
  it: [
    "documentario storia antica", "storie della seconda guerra mondiale", "storie del medioevo", "storie di misteri irrisolti",
    "storie vere narrate", "storie horror narrate", "storie bibliche", "storie di mitologia",
    "storia per dormire", "storia di vita biografia", "storia animata 2d", "storie animate cartone",
    "animazione stickman storia", "animazione 2d spiegata", "storie horror animate", "fiabe animate",
  ],
};

/** Vídeo de um canal de documentário da base, usado para gerar termos com assuntos que já renderam. */
export interface HuntSeed {
  channelId: string;
  title: string;
  language: HuntLanguage;
}

export interface HuntQuery {
  language: HuntLanguage;
  query: string;
  /** Tema da lista fixa ou "Referência da base". */
  topic: string;
  seedId: string | null;
}

export const isHuntLanguage = (value: string | null | undefined): value is HuntLanguage =>
  Boolean(value && (HUNT_LANGUAGES as readonly string[]).includes(value));

/**
 * Plano de buscas do dia: rodízio entre os seis idiomas; em cada idioma, alterna um tema da lista
 * (começando num ponto diferente a cada dia) e um termo tirado de um vídeo de referência da base.
 */
export function huntQueries(day: string, seeds: readonly HuntSeed[], count: number): HuntQuery[] {
  const rotation = Math.floor(Date.parse(day) / DAY_MS);
  const perLanguage = HUNT_LANGUAGES.map((language) => {
    const themes = HUNT_THEMES[language];
    const ordered = themes.map((_, i) => themes[(rotation + i) % themes.length]!);
    const fromSeeds: HuntQuery[] = [];
    const used = new Set(ordered.map((q) => q.toLocaleLowerCase()));
    for (const seed of seeds) {
      if (seed.language !== language) continue;
      const topic = titleToTopicQuery(seed.title, 3);
      if (!topic.includes(" ")) continue;
      const query = topic;
      if (used.has(query.toLocaleLowerCase())) continue;
      used.add(query.toLocaleLowerCase());
      fromSeeds.push({ language, query, topic: "Referência da base", seedId: seed.channelId });
    }
    const out: HuntQuery[] = [];
    for (let i = 0; i < Math.max(ordered.length, fromSeeds.length); i++) {
      if (ordered[i]) out.push({ language, query: ordered[i]!, topic: HUNT_THEMES.en[(rotation + i) % themes.length]!, seedId: null });
      if (fromSeeds[i]) out.push(fromSeeds[i]!);
    }
    return out;
  });
  const plan: HuntQuery[] = [];
  for (let round = 0; plan.length < count && perLanguage.some((rows) => rows[round]); round++)
    for (const rows of perLanguage) if (rows[round] && plan.length < count) plan.push(rows[round]!);
  return plan;
}

/** Resumo da caça para o painel (`GET /api/hunt`). */
export interface HuntDay {
  /** Dia em Brasília, AAAA-MM-DD. */
  day: string;
  searches: number;
  added: number;
  units: number;
  byLanguage: Partial<Record<HuntLanguage, { searches: number; added: number }>>;
}
export interface HuntStatus {
  lastRunAt: string | null;
  days: HuntDay[];
}

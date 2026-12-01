/**
 * Caça diária de documentários: termos de busca em seis idiomas, alternados para que cada idioma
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

/** A palavra "documentário" em cada idioma, somada aos termos que vêm de títulos. */
export const DOCUMENTARY_WORD: Record<HuntLanguage, string> = {
  en: "documentary", pt: "documentário", es: "documental", de: "Dokumentation", ru: "документальный фильм", it: "documentario",
};

/** Os mesmos 15 assuntos de documentário, na mesma ordem, em cada idioma. */
export const DOCUMENTARY_THEMES: Record<HuntLanguage, readonly string[]> = {
  en: [
    "ancient civilizations documentary", "world war 2 documentary", "medieval history documentary", "engineering megaprojects documentary",
    "space exploration documentary", "wildlife nature documentary", "unsolved historical mysteries documentary", "historical disasters documentary",
    "roman empire documentary", "cold war documentary", "history documentary for sleep", "shipwrecks documentary",
    "historical figures biography documentary", "archaeology discoveries documentary", "how it's made factory documentary",
  ],
  pt: [
    "documentário civilizações antigas", "documentário segunda guerra mundial", "documentário história medieval", "documentário megaconstruções engenharia",
    "documentário exploração espacial", "documentário natureza vida selvagem", "documentário mistérios da história", "documentário grandes desastres históricos",
    "documentário império romano", "documentário guerra fria", "documentário história para dormir", "documentário naufrágios",
    "documentário biografia personagens históricos", "documentário descobertas arqueológicas", "documentário como é feito fábrica",
  ],
  es: [
    "documental civilizaciones antiguas", "documental segunda guerra mundial", "documental historia medieval", "documental megaconstrucciones ingeniería",
    "documental exploración espacial", "documental naturaleza vida salvaje", "documental misterios de la historia", "documental grandes desastres históricos",
    "documental imperio romano", "documental guerra fría", "documental historia para dormir", "documental naufragios",
    "documental biografía personajes históricos", "documental descubrimientos arqueológicos", "documental cómo se fabrica",
  ],
  de: [
    "Dokumentation antike Zivilisationen", "Dokumentation Zweiter Weltkrieg", "Dokumentation Mittelalter Geschichte", "Dokumentation Megabauwerke Technik",
    "Dokumentation Weltraumforschung", "Dokumentation Natur Tierwelt", "Dokumentation Rätsel der Geschichte", "Dokumentation historische Katastrophen",
    "Dokumentation Römisches Reich", "Dokumentation Kalter Krieg", "Geschichte Dokumentation zum Einschlafen", "Dokumentation Schiffswracks",
    "Dokumentation Biografie historische Persönlichkeiten", "Dokumentation archäologische Entdeckungen", "Dokumentation wie wird es hergestellt",
  ],
  ru: [
    "документальный фильм древние цивилизации", "документальный фильм вторая мировая война", "документальный фильм средневековье история", "документальный фильм мегасооружения инженерия",
    "документальный фильм освоение космоса", "документальный фильм дикая природа", "документальный фильм тайны истории", "документальный фильм исторические катастрофы",
    "документальный фильм римская империя", "документальный фильм холодная война", "история перед сном документальный", "документальный фильм кораблекрушения",
    "документальный фильм биография исторических личностей", "документальный фильм археологические открытия", "документальный фильм как это сделано",
  ],
  it: [
    "documentario civiltà antiche", "documentario seconda guerra mondiale", "documentario storia medievale", "documentario mega costruzioni ingegneria",
    "documentario esplorazione spaziale", "documentario natura animali selvatici", "documentario misteri della storia", "documentario grandi disastri storici",
    "documentario impero romano", "documentario guerra fredda", "documentario storia per dormire", "documentario naufragi",
    "documentario biografia personaggi storici", "documentario scoperte archeologiche", "documentario come è fatto fabbrica",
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
    const themes = DOCUMENTARY_THEMES[language];
    const ordered = themes.map((_, i) => themes[(rotation + i) % themes.length]!);
    const fromSeeds: HuntQuery[] = [];
    const used = new Set(ordered.map((q) => q.toLocaleLowerCase()));
    for (const seed of seeds) {
      if (seed.language !== language) continue;
      const topic = titleToTopicQuery(seed.title, 3);
      if (!topic.includes(" ")) continue;
      const query = `${topic} ${DOCUMENTARY_WORD[language]}`;
      if (used.has(query.toLocaleLowerCase())) continue;
      used.add(query.toLocaleLowerCase());
      fromSeeds.push({ language, query, topic: "Referência da base", seedId: seed.channelId });
    }
    const out: HuntQuery[] = [];
    for (let i = 0; i < Math.max(ordered.length, fromSeeds.length); i++) {
      if (ordered[i]) out.push({ language, query: ordered[i]!, topic: DOCUMENTARY_THEMES.en[(rotation + i) % themes.length]!, seedId: null });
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

export interface ResearchIntent {
  query: string;
  criteria: Record<string,string>;
  explanations: string[];
  warnings: string[];
  method: "regras-locais-v1" | "ia";
  /** Modelo que interpretou o pedido (só no método "ia"). */
  model?: string;
  /** Buscas enviadas ao YouTube (só no método "ia"). */
  searchTerms?: string[];
  /** Unidades de cota que a busca externa deve gastar. */
  estimatedUnits?: number;
}

const languages: [string,RegExp][] = [
  ["en",/\b(?:ingl[eê]s|english)\b/i],["pt",/\b(?:portugu[eê]s|portuguese)\b/i],
  ["de",/\b(?:alem[aã]o|german|deutsch)\b/i],["es",/\b(?:espanhol|spanish)\b/i],
  ["fr",/\b(?:franc[eê]s|french)\b/i],["ru",/\b(?:russo|russian)\b/i],
];
/** "Canal novo" no Garimpo: até 3 anos de vida (pedido do usuário em 30/11/2026). */
export const NEW_CHANNEL_MAX_AGE_DAYS = 1095;
const amount=(raw:string,suffix:string|undefined)=>Math.round(Number(raw.replace(",","."))*(/milh|million|^m$/i.test(suffix??"")?1e6:/mil|^k$/i.test(suffix??"")?1e3:1));

/** Extrai apenas critérios explícitos. O tema continua livre e o usuário revisa antes de aplicar. */
export function parseResearchIntent(text:string):ResearchIntent {
  let topic=text.trim(); const criteria:Record<string,string>={aba:"videos",fonte:"base"},explanations:string[]=[],warnings:string[]=[];
  const take=(pattern:RegExp,read:(match:RegExpMatchArray)=>void)=>{const match=topic.match(pattern);if(match){read(match);topic=topic.replace(pattern," ");}};
  for(const [code,pattern] of languages)if(pattern.test(topic)){take(new RegExp(`(?:com (?:áudio|audio)|em|in)?\\s*${pattern.source}`,"i"),()=>{criteria.language=code;explanations.push(`Idioma do áudio: ${code}`);});break;}
  take(/\b(?:sem rosto|faceless|canal dark|canais dark|sem aparecer)\b/i,()=>{criteria.faceless="1";explanations.push("Canais classificados sem rosto");});
  if(/\b(?:canal|canais|channels?)\b/i.test(topic))take(/\b(?:com\s+)?(?:menos de|at[eé]|under|less than|younger than|no m[aá]ximo)\s+(\d{1,4})\s*(dias?|days?|semanas?|weeks?|meses|months?)(?:\s+(?:de\s+)?(?:vida|idade|criad[oa]s?|old))?/i,m=>{criteria.aba="canais";criteria.maxAge=String(Math.min(3650,Math.max(1,Number(m[1])*(/week|seman/i.test(m[2]!)?7:/m[eê]s|meses|month/i.test(m[2]!)?30:1))));explanations.push(`Canais com até ${criteria.maxAge} dias`);});
  take(/(?:^|\s)(?:[uú]ltimos?|last)\s+(\d{1,3})\s*(dias?|days?|semanas?|weeks?|meses|months?)\b/i,m=>{criteria.days=String(Math.min(365,Math.max(1,Number(m[1])*(/week|seman/i.test(m[2]!)?7:/m[eê]s|meses|month/i.test(m[2]!)?30:1))));explanations.push(`Publicado nos últimos ${criteria.days} dias`);});
  take(/\b(?:at[eé]|menos de|under|max(?:imum)?|no m[aá]ximo)\s*(\d+(?:[.,]\d+)?)\s*(milh[oõ]es?|milh[aã]o|mil|million|k|m)?\s*(?:inscritos?|subscribers?|subs)\b/i,m=>{criteria.maxSubs=String(Math.min(1e9,amount(m[1]!,m[2])));explanations.push(`Até ${criteria.maxSubs} inscritos`);});
  take(/\b(?:mais de|pelo menos|over|at least|min(?:imum)?)\s*(\d+(?:[.,]\d+)?)\s*(milh[oõ]es?|milh[aã]o|mil|million|k|m)?\s*(?:views|visualiza[çc][oõ]es)\b/i,m=>{criteria.minViews=String(Math.min(1e12,amount(m[1]!,m[2])));explanations.push(`Pelo menos ${criteria.minViews} visualizações`);});
  take(/\b(?:canais? novos?|new channels?)\b/i,()=>{criteria.aba="canais";criteria.maxAge=String(NEW_CHANNEL_MAX_AGE_DAYS);explanations.push("Canais com até 3 anos; ajuste se necessário");});
  take(/\b(?:v[ií]deos? longos?|long(?:-form)? videos?)\b/i,()=>{criteria.aba="videos";explanations.push("Vídeos longos (formato estimado)");});
  take(/\bshorts?\b/i,()=>{criteria.aba="shorts";explanations.push("Shorts (formato estimado)");});
  if(/monetiz|receita|revenue|d[oó]lar|rpm|ganhando/i.test(topic))warnings.push("Monetização, RPM e receita de terceiros não podem ser confirmados pelos dados públicos disponíveis.");
  criteria.q=topic.replace(/\b(?:quero|encontre|buscar|busque|procure|find|show|me|para|refer[eê]ncias?|vídeos|videos|canais|channels|sobre|about|com|que|postam|publicados|nos|in|de)\b/gi," ").replace(/\s+/g," ").trim();
  if(criteria.q.length>200)criteria.q=criteria.q.slice(0,200);
  if(!criteria.q)warnings.push("Nenhum tema foi especificado; a pesquisa usará somente os filtros extraídos.");
  return {query:criteria.q,criteria,explanations,warnings,method:"regras-locais-v1"};
}

/* ---------------- pesquisa descrita, interpretada pela IA ---------------- */

/** Idiomas do áudio aceitos pelos filtros do painel. */
export const INTENT_LANGUAGES = ["pt", "en", "es", "de", "fr", "it", "ru", "ja", "ko", "zh", "ar", "hi"] as const;
/** Regiões de busca oferecidas no painel. */
export const INTENT_REGIONS = ["BR", "US", "GB", "CA", "DE", "RU", "ES", "FR"] as const;

const LANGUAGE_NAME: Record<string, string> = { pt: "português", en: "inglês", es: "espanhol", de: "alemão", fr: "francês", it: "italiano", ru: "russo", ja: "japonês", ko: "coreano", zh: "chinês", ar: "árabe", hi: "hindi" };

/** O que a IA extrai do pedido. `null` = o pedido não falou disso. */
export interface AiIntentFields {
  target: "channels" | "videos" | "shorts";
  /** De 1 a 3 buscas curtas, no idioma do público, cobrindo cada assunto pedido. */
  searchTerms: string[];
  language: string | null;
  region: string | null;
  maxChannelAgeDays: number | null;
  periodDays: number | null;
  minViews: number | null;
  minSubs: number | null;
  maxSubs: number | null;
  faceless: boolean | null;
}

/** Custo aproximado de cada termo buscado: search.list (100) + detalhes de vídeos e canais. */
export const AI_SEARCH_UNITS = 110;

const int = (value: number | null | undefined, min: number, max: number) =>
  value === null || value === undefined || !Number.isFinite(value) ? null : Math.min(max, Math.max(min, Math.round(value)));

/**
 * Junta a leitura da IA com as regras locais (a IA tem preferência; as regras cobrem o que um modelo pequeno
 * deixar passar) e devolve critérios prontos para a pesquisa no YouTube. As explicações são montadas aqui, a
 * partir dos critérios finais, e não pelo modelo.
 */
export function buildAiIntent(text: string, ai: AiIntentFields, model: string): ResearchIntent {
  const rules = parseResearchIntent(text).criteria;
  const explanations: string[] = [];
  const warnings: string[] = [];
  const tab = ai.target === "channels" ? "canais" : ai.target === "shorts" ? "shorts" : "videos";
  const criteria: Record<string, string> = { aba: tab, fonte: "youtube" };

  const seen = new Set<string>();
  const terms = ai.searchTerms
    .map((t) => t.replace(/[|"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80))
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .slice(0, 3);
  if (!terms.length && rules.q) terms.push(rules.q.slice(0, 80));
  // "|" separa os termos: a busca de canais faz uma busca por termo; a de vídeos usa o OU do YouTube.
  criteria.q = terms.join(" | ").slice(0, 200);
  if (terms.length) explanations.push(`Pesquisar no YouTube: ${terms.map((t) => `"${t}"`).join(" e ")}`);
  else warnings.push("Não deu para entender o tema. Escreva sobre o que os canais ou vídeos falam.");

  explanations.push(tab === "canais" ? "Procurar canais" : tab === "shorts" ? "Procurar Shorts" : "Procurar vídeos longos");

  const language = ai.language && (INTENT_LANGUAGES as readonly string[]).includes(ai.language) ? ai.language : rules.language ?? null;
  if (language) {
    criteria.language = language;
    explanations.push(`Áudio em ${LANGUAGE_NAME[language] ?? language}`);
  }
  const region = ai.region && (INTENT_REGIONS as readonly string[]).includes(ai.region.toUpperCase()) ? ai.region.toUpperCase() : null;
  if (region) {
    criteria.country = region;
    explanations.push(`Região da busca: ${region}`);
  }

  // Sem idade no pedido, a pesquisa de canais aceita até 3 anos de vida.
  const maxAge = int(ai.maxChannelAgeDays, 1, 3650) ?? (rules.maxAge ? Number(rules.maxAge) : null) ?? (tab === "canais" ? NEW_CHANNEL_MAX_AGE_DAYS : null);
  if (maxAge !== null) {
    criteria.maxAge = String(maxAge);
    const years = maxAge % 365 === 0 ? maxAge / 365 : null;
    explanations.push(`Canais criados há no máximo ${years ? `${years} ${years === 1 ? "ano" : "anos"}` : `${maxAge} dias`}`);
    if (tab !== "canais") warnings.push("A idade do canal só filtra a pesquisa de canais.");
    else if (maxAge <= NEW_CHANNEL_MAX_AGE_DAYS) explanations.push("Busca pelos envios mais recentes, que trazem mais canais novos");
  }
  // Período dos vídeos: o pedido manda; sem ele, a janela acompanha a idade máxima do canal (até 90 dias).
  const period = int(ai.periodDays, 1, 365) ?? (rules.days ? Number(rules.days) : null) ?? (maxAge !== null ? Math.min(90, maxAge) : 90);
  criteria.days = String(period);
  explanations.push(`Vídeos publicados nos últimos ${period} dias`);

  const minViews = int(ai.minViews, 1, 1e12) ?? (rules.minViews ? Number(rules.minViews) : null);
  if (minViews !== null) {
    criteria.minViews = String(minViews);
    explanations.push(`Pelo menos ${minViews.toLocaleString("pt-BR")} visualizações`);
  }
  let minSubs = int(ai.minSubs, 0, 1e9);
  let maxSubs = int(ai.maxSubs, 0, 1e9) ?? (rules.maxSubs ? Number(rules.maxSubs) : null);
  if (minSubs !== null && maxSubs !== null && minSubs > maxSubs) [minSubs, maxSubs] = [maxSubs, minSubs];
  if (minSubs !== null) {
    criteria.minSubs = String(minSubs);
    explanations.push(`A partir de ${minSubs.toLocaleString("pt-BR")} inscritos`);
  }
  if (maxSubs !== null) {
    criteria.maxSubs = String(maxSubs);
    explanations.push(`Até ${maxSubs.toLocaleString("pt-BR")} inscritos`);
  }

  if (ai.faceless === true || rules.faceless === "1") {
    if (tab === "canais") warnings.push("\"Sem rosto\" não dá para saber antes de coletar: os canais novos entram na base e a IA local classifica o rosto depois.");
    else {
      criteria.faceless = "1";
      explanations.push("Somente canais já classificados como sem rosto");
    }
  }
  if (/monetiz|receita|revenue|d[oó]lar|rpm|ganhando/i.test(text))
    warnings.push("Monetização, RPM e receita de terceiros não podem ser confirmados pelos dados públicos disponíveis.");

  return { query: criteria.q, criteria, explanations, warnings, method: "ia", model, searchTerms: terms,
    // Canais: uma busca por termo. Vídeos: a busca externa de vídeos usa o "|" numa chamada só.
    estimatedUnits: tab === "canais" ? AI_SEARCH_UNITS * Math.max(1, terms.length) : AI_SEARCH_UNITS };
}

/** Sem IA: as regras locais preenchem os mesmos campos, e a pesquisa segue para o YouTube do mesmo jeito. */
export function rulesSearchIntent(text: string): ResearchIntent {
  const c = parseResearchIntent(text).criteria;
  const channels = c.aba === "canais" || /\b(?:canal|canais|channels?)\b/i.test(text);
  const fields: AiIntentFields = {
    target: channels ? "channels" : c.aba === "shorts" ? "shorts" : "videos",
    searchTerms: c.q ? [c.q] : [],
    language: c.language ?? null,
    region: null,
    maxChannelAgeDays: c.maxAge ? Number(c.maxAge) : null,
    periodDays: c.days ? Number(c.days) : null,
    minViews: c.minViews ? Number(c.minViews) : null,
    minSubs: null,
    maxSubs: c.maxSubs ? Number(c.maxSubs) : null,
    faceless: c.faceless === "1" ? true : null,
  };
  const intent = buildAiIntent(text, fields, "");
  return { ...intent, method: "regras-locais-v1", model: undefined };
}

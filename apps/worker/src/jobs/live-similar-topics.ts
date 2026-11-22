import { normalizeText } from "@minerador/core";

// Famílias concretas de assuntos. Usadas como evidência adicional quando títulos
// usam nomes diferentes para o mesmo tipo de projeto. A busca lexical cobre outros nichos.
export const LIVE_TOPICS = [
  { label: "Engenharia e megaprojetos", en: "engineering megaprojects", pt: "engenharia megaobras",
    pattern: /\b(?:megaprojects?|mega projects?|megaobras?|civil engineering|engenharia civil|structural engineering|engenharia estrutural|water engineering|desert engineering|construction projects?|projetos? de engenharia|built.{0,65}\b(?:bridge|dam|tunnel|skyscraper|statue)|construi\w*.{0,65}\b(?:ponte|barragem|tunel|arranha ceu))\b/ },
  { label: "Infraestrutura hídrica", en: "water infrastructure dams aqueducts", pt: "infraestrutura hidrica barragens aquedutos",
    pattern: /\b(?:aqueducts?|aquedutos?|desalination|dessalinizacao|water (?:engineering|project|suppl\w*|crisis|infrastructure|treatment)|recycled.{0,20}water|supplies water|abastecimento de agua|wastewater|sewerage|saneamento|treatment plants?|(?:built|build|china|hydroelectric|gorges|hoover).{0,45}\bdams?|barragens?|hidreletricas?|man made rivers?|underground rivers?|rios? subterraneos?)\b/ },
  { label: "Transportes e obras", en: "transport infrastructure bridges tunnels", pt: "obras de transporte pontes tuneis",
    pattern: /\b(?:bridges?|pontes?|tunnels?|tuneis|tunel|railway|ferrovias?|high.speed rail|metros?|runways?|transport infrastructure|infraestrutura de transporte|subsea cables?|undersea cables?|cabos submarinos?)\b/ },
  { label: "Arquitetura e estruturas", en: "construction architecture skyscrapers", pt: "construcao arquitetura arranha ceus",
    pattern: /\b(?:skyscrapers?|arranha.ceus?|architecture|arquitetura|structural engineering|engenharia estrutural|construction|construcao|built.{0,45}\bstatues?|renovation|reforma estrutural|architectural engineering)\b/ },
  { label: "Indústria e fabricação", en: "manufacturing industrial engineering", pt: "fabricacao engenharia industrial",
    pattern: /\b(?:manufacturing|fabricacao|factories|factory|fabricas?|assembly lines?|linhas? de montagem|manufacturing process|processo industrial|semiconductors?|semicondutores?)\b/ },
  { label: "Automóveis e restauração", en: "classic car restoration", pt: "restauracao carros classicos",
    pattern: /^(?!.*\b(?:disney|pixar|lightning mcqueen|toy cars?|miniature|brinquedos?)\b).*\b(?:classic cars?|carros? classicos?|car restoration|restauracao (?:automotiva|de carros)|muscle cars?|vintage cars?|barn finds?|motorbike restoration|motorcycle restoration)\b/ },
  { label: "Restauração ASMR", en: "ASMR car restoration", pt: "ASMR restauracao de carros",
    pattern: /^(?!.*\b(?:disney|pixar|lightning mcqueen|toy cars?|miniature|brinquedos?)\b).*\b(?:asmr.{0,28}(?:(?:car|motorbike|motorcycle) restoration|restauracao de carros)|(?:car|motorbike|motorcycle) restoration.{0,10}asmr)\b/ },
  { label: "Espaço e exploração", en: "space exploration spacecraft", pt: "exploracao espacial naves",
    pattern: /\b(?:spacecraft|naves? espaciais?|space exploration|exploracao espacial|rockets?|foguetes?|astronauts?|astronautas?|nasa|spacex|satellites?|satelites?)\b/ },
];

export function videoTopics(title: string, tags: readonly string[]) {
  const normalizedTitle = normalizeText(title.replace(/[^\p{L}\p{N}]+/gu, " "));
  const titleTopics = LIVE_TOPICS.filter(({ pattern }) => pattern.test(normalizedTitle)).map(({ label }) => label);
  const tagTopics = LIVE_TOPICS.filter(({ pattern }) => tags.some((tag) => pattern.test(normalizeText(tag)))).map(({ label }) => label);
  return { titleTopics, topics: [...new Set([...titleTopics, ...tagTopics])] };
}

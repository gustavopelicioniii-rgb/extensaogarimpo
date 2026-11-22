export interface ResearchIntent {
  query: string;
  criteria: Record<string,string>;
  explanations: string[];
  warnings: string[];
  method: "regras-locais-v1";
}

const languages: [string,RegExp][] = [
  ["en",/\b(?:ingl[eê]s|english)\b/i],["pt",/\b(?:portugu[eê]s|portuguese)\b/i],
  ["de",/\b(?:alem[aã]o|german|deutsch)\b/i],["es",/\b(?:espanhol|spanish)\b/i],
  ["fr",/\b(?:franc[eê]s|french)\b/i],["ru",/\b(?:russo|russian)\b/i],
];
const amount=(raw:string,suffix:string|undefined)=>Math.round(Number(raw.replace(",","."))*(/milh|million|^m$/i.test(suffix??"")?1e6:/mil|^k$/i.test(suffix??"")?1e3:1));

/** Extrai apenas critérios explícitos. O tema continua livre e o usuário revisa antes de aplicar. */
export function parseResearchIntent(text:string):ResearchIntent {
  let topic=text.trim(); const criteria:Record<string,string>={aba:"videos",fonte:"base"},explanations:string[]=[],warnings:string[]=[];
  const take=(pattern:RegExp,read:(match:RegExpMatchArray)=>void)=>{const match=topic.match(pattern);if(match){read(match);topic=topic.replace(pattern," ");}};
  for(const [code,pattern] of languages)if(pattern.test(topic)){take(new RegExp(`(?:com (?:áudio|audio)|em|in)?\\s*${pattern.source}`,"i"),()=>{criteria.language=code;explanations.push(`Idioma do áudio: ${code}`);});break;}
  take(/\b(?:sem rosto|faceless|canal dark|canais dark|sem aparecer)\b/i,()=>{criteria.faceless="1";explanations.push("Canais classificados sem rosto");});
  take(/(?:^|\s)(?:[uú]ltimos?|last)\s+(\d{1,3})\s*(dias?|days?|semanas?|weeks?|meses|months?)\b/i,m=>{criteria.days=String(Math.min(365,Math.max(1,Number(m[1])*(/week|seman/i.test(m[2]!)?7:/m[eê]s|meses|month/i.test(m[2]!)?30:1))));explanations.push(`Publicado nos últimos ${criteria.days} dias`);});
  take(/\b(?:at[eé]|menos de|under|max(?:imum)?|no m[aá]ximo)\s*(\d+(?:[.,]\d+)?)\s*(milh[oõ]es?|milh[aã]o|mil|million|k|m)?\s*(?:inscritos?|subscribers?|subs)\b/i,m=>{criteria.maxSubs=String(Math.min(1e9,amount(m[1]!,m[2])));explanations.push(`Até ${criteria.maxSubs} inscritos`);});
  take(/\b(?:mais de|pelo menos|over|at least|min(?:imum)?)\s*(\d+(?:[.,]\d+)?)\s*(milh[oõ]es?|milh[aã]o|mil|million|k|m)?\s*(?:views|visualiza[çc][oõ]es)\b/i,m=>{criteria.minViews=String(Math.min(1e12,amount(m[1]!,m[2])));explanations.push(`Pelo menos ${criteria.minViews} visualizações`);});
  take(/\b(?:canais? novos?|new channels?)\b/i,()=>{criteria.aba="canais";criteria.maxAge="180";explanations.push("Canais com até 180 dias; ajuste se necessário");});
  take(/\b(?:v[ií]deos? longos?|long(?:-form)? videos?)\b/i,()=>{criteria.aba="videos";explanations.push("Vídeos longos (formato estimado)");});
  take(/\bshorts?\b/i,()=>{criteria.aba="shorts";explanations.push("Shorts (formato estimado)");});
  if(/monetiz|receita|revenue|d[oó]lar|rpm|ganhando/i.test(topic))warnings.push("Monetização, RPM e receita de terceiros não podem ser confirmados pelos dados públicos disponíveis.");
  criteria.q=topic.replace(/\b(?:quero|encontre|buscar|busque|procure|find|show|me|para|refer[eê]ncias?|vídeos|videos|canais|channels|sobre|about|com|que|postam|publicados|nos|in|de)\b/gi," ").replace(/\s+/g," ").trim();
  if(criteria.q.length>200)criteria.q=criteria.q.slice(0,200);
  if(!criteria.q)warnings.push("Nenhum tema foi especificado; a pesquisa usará somente os filtros extraídos.");
  return {query:criteria.q,criteria,explanations,warnings,method:"regras-locais-v1"};
}

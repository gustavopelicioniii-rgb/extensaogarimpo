/**
 * Catálogo fixo de nichos-mãe (pedido de 03/12/2026). A IA escolhe sempre um destes nomes e põe o recorte
 * específico no subnicho; antes ela criava um nicho novo a cada canal e a base chegou a 248 nichos.
 */
export const NICHE_CATALOG = [
  "Histórias de terror",
  "True crime",
  "Guerras e militar",
  "História e civilizações",
  "Mitologia e religião",
  "Documentários e ciência",
  "Natureza e animais",
  "Viagens e lugares",
  "Animação e desenhos",
  "Infantil",
  "Games",
  "Música",
  "React e entretenimento",
  "Notícias e política",
  "Finanças e negócios",
  "Tecnologia e IA",
  "Esportes",
  "Estilo de vida",
  "Outros",
] as const;
export type CatalogNiche = (typeof NICHE_CATALOG)[number];

/** Regras na ordem em que valem: a primeira que casar decide (ex.: "Histórias de guerra" vai para Guerras). */
const RULES: readonly [CatalogNiche, RegExp][] = [
  ["Histórias de terror", /terror|horror|creepypasta|assombra|paranormal|страшн|grusel/i],
  ["True crime", /crime|gangs?\b|insane cases|investiga[cç][aã]o|mafia(?! attitude)/i],
  ["Guerras e militar", /guerra|\bwar\b|militar|krieg|войн/i],
  ["Mitologia e religião", /mitolog|myth|ramayana|b[ií]bli|bible/i],
  ["Infantil", /infant(il|is)|kids|crian[cç]a|nursery|rhymes|chipmunks/i],
  ["Animação e desenhos", /anima[cçt]|desenho|cartoon|stickman|m[aã]ozinha/i],
  ["React e entretenimento", /rea[cç][oõ]es|react|com[eé]dia|entretenimento|cringe|desafio|pawn stars|tv serials|filmes?\b|movies?|filmein|conversas|entrevistas|compara[cç][aã]o de rostos|\bshorts\b|fam[ií]lia|dance se souber|cinema|pakistan idol|the voice/i],
  ["Música", /m[uú]sic|musik|song|jazz|lo-?fi|bossa|\bdj\b|mix(es)?\b|karaok|cover|hits|phonk|gospel|louvor|adora[cç][aã]o|bhajan|qawwali|sertanejo|forr[oó]|pagode|samba|bolero|r&b|soul|\brap\b|trap|reggae|rock|blues|disco|house|amapiano|sax|vibes|ambience|ambiente|lounge|chillout|retr[oô]|harpa|hinos|lyrics|letras|slowed|kpop|aulas de canto|tihar|diner|\d0'?s|cozy|coffee|caf[eé]|breakfast|kannada|telugu|bollywood|haryanvi|pashto|sinhala|nepali|oromo|vietnamita|folk|tropical|italo|opm|visayan|skusta|dehati|amapiano|tulsi/i],
  ["Games", /gta|game|gaming|minecraft|roblox|resident evil|\brpg\b|fc mobile|ets2|gameplay|hololive/i],
  ["Natureza e animais", /natureza|selvagem|fauna|predador|animais|animal|wildlife|birdwatching|vida na fazenda/i],
  ["Viagens e lugares", /viage|travel|viagem|go asia|wisconsin|destin|beach|pier|lugares/i],
  ["História e civilizações", /civiliza|hist[oó]ri|history|old money|exploradores|cidades/i],
  ["Documentários e ciência", /document|curios|ci[eê]nc|astronom|espa[cç]o|megaprojet|linha de produ|explainer|explora[cç][aã]o|sobreviv|maravilhas|engineering|planeta|mundo oculto/i],
  ["Notícias e política", /not[ií]cia|pol[ií]tic|geopol|black friday|c[aâ]meras de tr[aá]fego/i],
  ["Finanças e negócios", /finan|neg[oó]cio|invest|dinheiro|money/i],
  ["Tecnologia e IA", /tecnolog|\bia\b|\bai\b|tech/i],
  ["Esportes", /esporte|futebol|sport|\bufc\b|nba/i],
  ["Estilo de vida", /estilo de vida|vlog|culin[aá]ria|fashion|moda|autom[oó]ve|real life|vida/i],
];

const lower = new Map(NICHE_CATALOG.map((n) => [n.toLocaleLowerCase("pt-BR"), n]));

/** Nicho-mãe de um nome qualquer (nicho antigo ou resposta da IA); "Outros" quando nada casa. */
export function catalogNiche(name: string | null | undefined, subniche?: string | null): CatalogNiche {
  const clean = (name ?? "").trim();
  const exact = lower.get(clean.toLocaleLowerCase("pt-BR"));
  if (exact) return exact;
  for (const text of [clean, `${clean} ${subniche ?? ""}`]) {
    if (!text.trim()) continue;
    for (const [niche, re] of RULES) if (re.test(text)) return niche;
  }
  return "Outros";
}

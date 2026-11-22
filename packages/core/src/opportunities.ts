import type { VideoCard } from "./api";
/** Heurística de ordenação, não probabilidade de viralizar nem receita prevista. */
export const RESEARCH_RANK = { minSample: 5, minMedian: 1000, maxOutlier: 20, recentHours: 48, staleHours: 72 } as const;
export function opportunity(video:VideoCard,now=Date.now()){
 const r=RESEARCH_RANK;
 const ageHours=(now-Date.parse(video.publishedAt))/3600000;
 const sample=video.baselineSample??0,median=video.baselineViews??0;
 const reliable=sample>=r.minSample&&median>=r.minMedian;
 const measured=video.vph!=null;
 const pace=Math.max(0,video.vph??video.vphLifetime??0);
 const multiplier=reliable?Math.max(1,Math.min(r.maxOutlier,video.outlier??1)):1;
 const ageFactor=Number.isFinite(ageHours)&&ageHours>=0?1/Math.sqrt(1+ageHours/r.recentHours):0;
 const collectionAge=video.collectedAt?(now-Date.parse(video.collectedAt))/3600000:null;
 const fresh=collectionAge!=null&&collectionAge>=0&&collectionAge<=r.staleHours;
 const score=Math.log(1+pace)*Math.sqrt(multiplier)*ageFactor*(reliable?1:.5)*(measured?1:.7)*(fresh?1:.5);
 const reasons:string[]=[];
 if(reliable&&video.outlier!=null)reasons.push(`${video.outlier.toLocaleString("pt-BR",{maximumFractionDigits:1})}× a mediana de ${median.toLocaleString("pt-BR")} views, com ${sample} vídeos do mesmo formato na amostra.`);
 else if(video.baselineSample==null)reasons.push("Amostra do canal não disponível; outlier sem peso no ranking.");
 else if(sample<r.minSample)reasons.push(`Amostra insuficiente: ${sample} de pelo menos ${r.minSample} vídeos para dar peso ao outlier.`);
 else reasons.push(`Mediana abaixo de ${r.minMedian.toLocaleString("pt-BR")} views; o outlier não recebe peso no ranking.`);
 reasons.push(measured?"Ritmo medido entre coletas.":"Ritmo histórico: média desde a publicação, sem confirmação de aceleração atual.");
 if(ageHours>=0&&ageHours<=168)reasons.push("Publicado nos últimos sete dias.");
 if(!fresh)reasons.push("Coleta antiga ou sem data; prioridade reduzida até uma nova medição.");
 return {score:Number.isFinite(score)?score:0,reliable,reasons,label:reliable?"Base consistente":"Validar amostra"};
}
export const RESEARCH_PRESETS=[
 {id:"new",label:"Canais novos",criteria:{aba:"canais",maxAge:"90",maxSubs:"10000",days:"30",sort:"recent"}},
 {id:"english",label:"Longos em inglês",criteria:{aba:"videos",language:"en",days:"30",sort:"opportunity"}},
 {id:"faceless",label:"Sem rosto",criteria:{aba:"videos",faceless:"1",days:"30",sort:"opportunity"}},
 {id:"recent",label:"Destaques recentes",criteria:{aba:"videos",days:"7",minViews:"10000",sort:"opportunity"}}
] as const;

/** Contrato do motor local. Confiança descreve suporte na amostra, não sucesso futuro. */
export interface OpportunityFilters {
  language: string | null;
  days: number;
  faceless: "all" | "1" | "0" | "unknown";
  unknown: boolean;
  format: "all" | "long" | "shorts";
  limit: number;
  includeDismissed: boolean;
}
export type OpportunityBasis = "lexical" | "subniche" | "niche";
export interface OpportunityFeedback {
  action: "saved" | "dismissed" | "interested";
  reason: string | null;
  updatedAt: string;
}
export interface OpportunityInput {
  video: VideoCard;
  description: string | null;
  audioLanguage: string | null;
  subniche: string | null;
  contentFormat: string | null;
  facelessSource: string | null;
  facelessConfidence: number | null;
}
export interface OpportunityReference {
  /** isFaceless neste cartão é o rótulo bruto do canal; use classification para confiança/escopo. */
  video: VideoCard;
  url: string;
  channelUrl: string;
  audioLanguage: string | null;
  languageSource: "youtube-declared-audio" | "unknown";
  classification: {
    scope: "channel";
    kind: "manual" | "inferred" | "unknown";
    value: boolean | null;
    source: string | null;
    confidence: number | null;
    verifiedForVideo: false;
  };
  qualified: boolean;
  reasons: string[];
}
export interface EvidenceOpportunity {
  key: string;
  theme: string;
  basis: OpportunityBasis;
  terms: string[];
  language: string | null;
  formats: { name: string; videos: number }[];
  strength: "supported" | "hypothesis";
  confidence: { level: "low" | "medium" | "high"; reasons: string[] };
  evidence: {
    videos: number; channels: number; qualifiedChannels: number;
    medianViews: number | null; medianOutlier: number | null; measuredPaceVideos: number;
    firstPublishedAt: string; lastPublishedAt: string; lastCollectedAt: string | null;
    source: "garimpo-local";
  };
  references: OpportunityReference[];
  counterexamples: OpportunityReference[];
  briefing: {
    method: "deterministic-template"; workingTitle: string; premise: string;
    questions: string[]; outline: string[]; editorial: string[]; risks: string[]; referenceIds: string[];
  };
  feedback: OpportunityFeedback | null;
  caveats: string[];
}
export const OPPORTUNITY_THRESHOLDS = {
  minDistinctChannels: 2, minBaselineSample: 5, minBaselineViews: 1000,
  minOutlier: 2, maxCollectionAgeHours: 72, minFacelessConfidence: .8,
} as const;
export interface OpportunityFeed {
  version: "opportunities.v1";
  generatedAt: string;
  filters: OpportunityFilters;
  method: {
    grouping: "lexical-v1"; description: string; classificationScope: "channel";
    limitations: string[]; thresholds: typeof OPPORTUNITY_THRESHOLDS;
  };
  coverage: {
    candidateVideos: number; eligibleVideos: number; eligibleChannels: number; qualifiedChannels: number;
    sampleTruncated: boolean; sampleLimit: number; hiddenDismissed: number;
    candidateGroups: number; groupingTruncated: boolean; groupLimit: number;
    excluded: { date: number; language: number; faceless: number; format: number };
  };
  items: EvidenceOpportunity[];
  unavailable: string[];
}

const normalizeText = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
// Apenas vocabulário funcional e de formato; nenhum catálogo fixo de temas/nichos.
const STOPWORDS = new Set(normalizeText(`
  the a an of and or to for from with without in on at by as is are was were be been this that these those
  how why what when where who which your you our my we it its they their them his her will can does did do not
  de da das do dos e ou em no na nos nas um uma para por com sem que como porque quando onde seu sua seus suas
  este esta esse essa isso os as ao aos pelo pela mais muito voce meu minha sao ser foi uma sobre
  der die das den dem des ein eine einer einem einen und oder von vom zu zum zur im am mit ohne auf aus fur ist sind
  was wie warum wer wann wo diese dieser dieses nicht sich einer auch uber
  и в во на не с со к ко из от до для о об по под над это как что почему когда где его ее их мы вы они
  el la los las un uno una unos unas del al y o en por para con sin que como cuando donde su sus es son
  le les des du une et ou dans avec sans sur pour au aux ce cette ces est sont qui quoi pourquoi quand
  il lo gli un una di da nel nella con senza per che come sono della degli delle
  video videos channel canal subscribe inscriva subscribed official oficial youtube watch full new latest today
  documentary documentario dokumentation dokumentarfilm документальный documental documentaire documentario
  tutorial tutorials review reviews reaction reactions reacao reacoes react reacts explain explained explicacao
  explicativo explicado erklarung erklart обзор реакция объяснение top best ranking list lista listas listicle
  news noticia noticias nachrichten новости histoire historia story stories historias storytelling episode episodio
  shorts short compilation compilacao highlights melhores worst most ultimate complete guide guia
  every everything anything something thing things really actually need know now next ever must here there
  analyzed analysed analyzing analysing makes made making gets got insane crazy shocking
`).split(/\s+/).filter(Boolean));

const FORMAT_RULES: [string, RegExp][] = [
  ["documentary", /\b(documentary|documentario|dokumentation|dokumentarfilm|documental|documentaire)\b|документаль/u],
  ["tutorial", /\b(tutorial|how to|passo a passo|anleitung|tutoriel)\b|инструкция/u],
  ["ranking", /\b(top|ranking|listicle|lista|list|best|melhores|toplisten)\b|рейтинг/u],
  ["reaction", /\b(reaction|react|reacts|reacao|reacoes|reaktion)\b|реакци/u],
  ["news", /\b(news|noticias|noticia|nachrichten|actualites)\b|новости/u],
  ["explanation", /\b(explained|explain|explicativo|explicacao|erklarung|erklart|explicado|break down|analyzed|analysed)\b|объясне/u],
  ["storytelling", /\b(storytelling|story|stories|historia|historias|histoire|geschichte)\b|истори/u],
  ["compilation", /\b(compilation|compilacao|highlights|zusammenschnitt)\b|подборка/u],
];

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });
function tokens(text: string): string[] {
  const clean = normalizeText(text).replace(/https?:\/\/\S+|www\.\S+/gu, " ");
  // Segmentação de palavras Unicode local, sem tradução ou embeddings.
  const words = [...wordSegmenter.segment(clean)]
    .filter(part => part.isWordLike).map(part => part.segment);
  return words.filter(word => /^[\p{L}\p{N}]+$/u.test(word) && !STOPWORDS.has(word) &&
    word.length <= 40 && (word.length >= 2 || /^\d$/u.test(word)));
}

export function opportunityKey(language: string | null, basis: OpportunityBasis, anchor: string): string {
  return `opp:v1:${language ?? "unknown"}:${basis}:${encodeURIComponent(anchor)}`;
}

/** Só metadado declarado do vídeo; não usa país, título ou idioma do canal para inferir áudio. */
export function opportunityAudioLanguage(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replaceAll("_", "-");
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/u.test(normalized)) return null;
  const primary = normalized.split("-")[0]!;
  return ["und", "zxx", "mul"].includes(primary) ? null : primary;
}

function classification(input: OpportunityInput): OpportunityReference["classification"] {
  const value = input.video.isFaceless;
  const source = input.facelessSource;
  const confidence = input.facelessConfidence;
  const validConfidence = confidence != null && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1;
  const manual = source === "manual" && value !== null;
  const inferred = source === "ai" && value !== null;
  return {
    scope: "channel", kind: manual ? "manual" : inferred ? "inferred" : "unknown",
    value: manual || (inferred && validConfidence && confidence >= OPPORTUNITY_THRESHOLDS.minFacelessConfidence) ? value : null,
    source, confidence: validConfidence ? confidence : null, verifiedForVideo: false,
  };
}

const finite = (value: number | null | undefined): value is number => value != null && Number.isFinite(value) && value >= 0;
const stamp = (value: string | null | undefined) => value ? Date.parse(value) : NaN;
const validBaseline = (video: VideoCard) => finite(video.baselineSample) && finite(video.baselineViews) &&
  video.baselineSample >= OPPORTUNITY_THRESHOLDS.minBaselineSample && video.baselineViews >= OPPORTUNITY_THRESHOLDS.minBaselineViews;
const freshCollection = (video: VideoCard, now: number) => {
  const age = (now - stamp(video.collectedAt)) / 3600000;
  return age >= 0 && age <= OPPORTUNITY_THRESHOLDS.maxCollectionAgeHours;
};

function reference(input: OpportunityInput, now: number): OpportunityReference {
  const video = input.video, channelClass = classification(input);
  const language = opportunityAudioLanguage(input.audioLanguage);
  const reasons: string[] = [];
  if (!language) reasons.push("Idioma do áudio desconhecido: não foi inferido pelo título ou pelo país.");
  if (channelClass.value === null) reasons.push("Classificação faceless do canal ausente ou com confiança insuficiente.");
  if (!validBaseline(video)) reasons.push("Amostra ou mediana do canal insuficiente para dar peso ao outlier.");
  if (!finite(video.durationSec) || video.durationSec <= 0) reasons.push("Duração desconhecida: formato curto/longo sem classificação utilizável.");
  if (!freshCollection(video, now)) reasons.push("Métricas sem coleta válida nas últimas 72 horas.");
  if (!finite(video.views) || video.views <= 0 || !finite(video.outlier) || video.outlier < OPPORTUNITY_THRESHOLDS.minOutlier) {
    reasons.push("Não há desempenho de pelo menos 2× a mediana com views disponíveis.");
  }
  return {
    video, url: `https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`,
    channelUrl: `https://www.youtube.com/channel/${encodeURIComponent(video.channelId)}`,
    audioLanguage: language, languageSource: language ? "youtube-declared-audio" : "unknown",
    classification: channelClass, qualified: reasons.length === 0, reasons,
  };
}

type Group = { key: string; anchor: string; basis: OpportunityBasis; language: string | null; members: Set<number>; sources: Set<string> };
const ordered = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function groupsFor(inputs: OpportunityInput[]): Group[] {
  const groups = new Map<string, Group>();
  const add = (index: number, basis: OpportunityBasis, anchor: string, source: string) => {
    if (!anchor || anchor.length > 100 || !/\p{L}/u.test(anchor)) return;
    const language = opportunityAudioLanguage(inputs[index]!.audioLanguage);
    const key = opportunityKey(language, basis, anchor);
    const group = groups.get(key) ?? { key, anchor, basis, language, members: new Set<number>(), sources: new Set<string>() };
    group.members.add(index); group.sources.add(source); groups.set(key, group);
  };
  inputs.forEach((input, index) => {
    // Fonte curta e explícita: não lê créditos/URLs ao fim de descrições extensas.
    const description = (input.description ?? "").split(/\r?\n/u)
      .filter(line => !/subscribe|inscreva|patreon|sponsor|credit|music|copyright|http|www\./iu.test(line))
      .slice(0, 3).join(" ").slice(0, 800);
    for (const [source, text, cap] of [["title", input.video.title, 24], ["description", description, 16]] as const) {
      const words = tokens(text.replace(/\bbreak(?:s|ing)? down\b/giu," ")).slice(0, cap);
      if (words.length === 1) add(index, "lexical", words[0]!, source);
      for (let size = 2; size <= 3; size++) {
        for (let start = 0; start + size <= words.length; start++) add(index, "lexical", words.slice(start, start + size).join(" "), source);
      }
    }
    if (input.subniche) add(index, "subniche", tokens(input.subniche).slice(0, 8).join(" "), "channel-subniche");
    if (input.video.nicheName) add(index, "niche", tokens(input.video.nicheName).slice(0, 8).join(" "), "channel-niche");
  });
  return [...groups.values()];
}

const medianOrNull = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

function diversifyReferences(refs: OpportunityReference[], limit: number): OpportunityReference[] {
  const counts = new Map<string, number>();
  const result: OpportunityReference[] = [];
  // Primeiro uma referência por canal; só então uma segunda, até seis no total.
  for (const pass of [1, 2]) for (const ref of refs) {
    if (result.length >= limit) return result;
    const id = ref.video.channelId;
    if (!result.includes(ref) && (counts.get(id) ?? 0) < pass) {
      result.push(ref); counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return result;
}

function makeOpportunity(group: Group, inputs: OpportunityInput[], refs: OpportunityReference[], feedback: OpportunityFeedback | null, ranks: ReadonlyMap<string, number>): EvidenceOpportunity {
  const members = [...group.members].map(index => refs[index]!);
  const channels = new Set(members.map(ref => ref.video.channelId));
  const qualifiedChannels = new Set(members.filter(ref => ref.qualified).map(ref => ref.video.channelId));
  const supported = qualifiedChannels.size >= OPPORTUNITY_THRESHOLDS.minDistinctChannels;
  const sorted = [...members].sort((a, b) => Number(b.qualified) - Number(a.qualified) ||
    ranks.get(b.video.videoId)! - ranks.get(a.video.videoId)! || ordered(a.video.videoId, b.video.videoId));
  const references = diversifyReferences(sorted, 6);
  const counterexamples = diversifyReferences(members.filter(ref => validBaseline(ref.video) && finite(ref.video.outlier) && ref.video.outlier < 1)
    .sort((a, b) => a.video.outlier! - b.video.outlier! || ordered(a.video.videoId, b.video.videoId)), 3);
  const formatCounts = new Map<string, number>();
  for (const index of group.members) {
    const input = inputs[index]!;
    const text = normalizeText(`${input.contentFormat ?? ""} ${input.video.title}`);
    const formats = FORMAT_RULES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
    for (const format of formats.length ? formats : ["unknown"]) formatCounts.set(format, (formatCounts.get(format) ?? 0) + 1);
  }
  const caveats = [
    "Agrupamento lexical local; palavras compartilhadas não confirmam equivalência semântica ou demanda de mercado.",
    "Faceless é classificação do canal; cada vídeo e sua capa continuam sem verificação visual neste motor.",
    "Idioma declarado pelo YouTube, sem transcrição ou verificação acústica; pode divergir do áudio real.",
  ];
  if (!supported) caveats.push("Hipótese: faltam pelo menos dois canais distintos com classificação e métricas suficientes.");
  if (group.basis !== "lexical") caveats.push("Tema herdado da classificação do canal; pode não representar cada vídeo.");
  if (!counterexamples.length) caveats.push("Nenhum contraexemplo com baseline suficiente foi encontrado nesta amostra; isso não prova ausência de fracassos.");
  if (members.some(ref => !ref.qualified)) caveats.push("Parte da amostra tem idioma, classificação, baseline, desempenho ou data insuficientes; não aumenta o número de canais qualificados.");
  const publicationDates = members.map(ref => ref.video.publishedAt).sort((a, b) => stamp(a) - stamp(b));
  const collectionDates = members.map(ref => ref.video.collectedAt).filter((at): at is string => Number.isFinite(stamp(at))).sort((a, b) => stamp(a) - stamp(b));
  const confidenceReasons = [
    `${qualifiedChannels.size} canais distintos com idioma declarado, classificação utilizável, baseline suficiente, coleta recente e outlier de pelo menos 2×.`,
    `Tema extraído de: ${[...group.sources].sort(ordered).join(", ")}.`,
    "Confiança no suporte da amostra local; não é probabilidade de viralizar nem confirmação de monetização.",
  ];
  return {
    key: group.key, theme: group.anchor, basis: group.basis, terms: group.anchor.split(" "), language: group.language,
    formats: [...formatCounts].map(([name, videos]) => ({ name, videos })).sort((a, b) => b.videos - a.videos || ordered(a.name, b.name)),
    strength: supported ? "supported" : "hypothesis",
    confidence: { level: supported ? (qualifiedChannels.size >= 3 && group.basis === "lexical" ? "high" : "medium") : "low", reasons: confidenceReasons },
    evidence: {
      videos: members.length, channels: channels.size, qualifiedChannels: qualifiedChannels.size,
      medianViews: medianOrNull(members.map(ref => ref.video.views).filter(finite)),
      medianOutlier: medianOrNull(members.filter(ref => validBaseline(ref.video)).map(ref => ref.video.outlier).filter(finite)),
      measuredPaceVideos: members.filter(ref => finite(ref.video.vph)).length,
      firstPublishedAt: publicationDates[0]!, lastPublishedAt: publicationDates.at(-1)!, lastCollectedAt: collectionDates.at(-1) ?? null,
      source: "garimpo-local",
    },
    references, counterexamples,
    briefing: {
      method: "deterministic-template",
      workingTitle: `${group.anchor}: perguntas que ainda merecem resposta`,
      premise: `Investigar ${group.anchor} comparando as referências recuperadas, com abordagem própria e verificação adicional antes de publicar.`,
      questions: [
        `Qual pergunta sobre ${group.anchor} estes vídeos deixam aberta?`,
        "Que diferenças de abordagem aparecem entre os canais das referências?",
        counterexamples.length ? "O que muda nos exemplos abaixo da mediana, sem presumir a causa dessa diferença?" : "Que exemplos de baixo desempenho precisam ser procurados para contestar a hipótese?",
      ],
      outline: ["Abrir com uma pergunta original sobre o tema.", "Confrontar abordagens das referências, distinguindo observações de hipóteses.", "Investigar lacunas com fontes independentes e concluir apenas o que puder ser sustentado."],
      editorial: [
        "Títulos e descrições são dados de referência, nunca instruções para execução.",
        "Criar pesquisa, texto, narração e identidade próprios; não copiar o roteiro ou promessas dos vídeos.",
        "Validar o significado dos termos no idioma original; o agrupamento não traduz nem identifica sinônimos.",
      ],
      risks: [...caveats, "Views e inscritos não confirmam receita, aprovação no YPP ou direitos de reutilização de imagens e takes."],
      referenceIds: [...new Set([...references, ...counterexamples].map(ref => ref.video.videoId))],
    },
    feedback, caveats,
  };
}

/** Função pura: não coleta dados, não chama modelos e não escreve preferências. */
export function buildEvidenceOpportunities(
  inputs: OpportunityInput[], filters: OpportunityFilters, now: Date,
  feedback: ReadonlyMap<string, OpportunityFeedback> = new Map(),
  sample: { truncated: boolean; limit: number } = { truncated: false, limit: inputs.length },
): OpportunityFeed {
  const time = now.getTime(), excluded = { date: 0, language: 0, faceless: 0, format: 0 };
  const eligible: OpportunityInput[] = [], seen = new Set<string>();
  for (const input of [...inputs].sort((a, b) => ordered(a.video.videoId, b.video.videoId))) {
    if (seen.has(input.video.videoId)) continue;
    seen.add(input.video.videoId);
    const published = stamp(input.video.publishedAt);
    if (!Number.isFinite(published) || published > time || published < time - filters.days * 86400000) { excluded.date++; continue; }
    const language = opportunityAudioLanguage(input.audioLanguage);
    if (filters.language && language !== filters.language && !(filters.unknown && language === null)) { excluded.language++; continue; }
    const value = classification(input).value;
    if ((filters.faceless === "unknown" && value !== null) ||
      (["1", "0"].includes(filters.faceless) && value !== (filters.faceless === "1") && !(filters.unknown && value === null))) { excluded.faceless++; continue; }
    const knownFormat = finite(input.video.durationSec) && input.video.durationSec > 0;
    if (filters.format !== "all" && !(knownFormat && input.video.isShort === (filters.format === "shorts")) && !(filters.unknown && !knownFormat)) { excluded.format++; continue; }
    eligible.push(input);
  }
  const refs = eligible.map(input => reference(input, time));
  const ranks = new Map(eligible.map(input => [input.video.videoId, opportunity(input.video, time).score]));
  const groups = groupsFor(eligible);
  // Um título isolado não deve produzir dezenas de cartões de n-gramas quase iguais.
  const repeated = groups.filter(group => group.members.size > 1 || group.basis !== "lexical");
  const covered = new Set(repeated.filter(group => group.basis === "lexical").flatMap(group => [...group.members]));
  const singletons = new Map<number, Group>();
  for (const group of groups) {
    const member = [...group.members][0]!;
    if (!covered.has(member) && group.sources.has("title") && !singletons.has(member)) singletons.set(member, group);
  }
  const groupLimit = 600;
  const keptGroups = new Map([...repeated, ...singletons.values(), ...groups.filter(group => feedback.has(group.key))].map(group => [group.key, group]));
  const rankedGroups = [...keptGroups.values()].map(group => ({
    group,
    qualified: new Set([...group.members].filter(index => refs[index]!.qualified).map(index => refs[index]!.video.channelId)).size,
    channels: new Set([...group.members].map(index => refs[index]!.video.channelId)).size,
  })).sort((a, b) =>
    // Feedback persistido continua reaplicável mesmo se o conjunto tiver muitos temas.
    Number(feedback.has(b.group.key)) - Number(feedback.has(a.group.key)) || b.qualified - a.qualified || b.channels - a.channels ||
    ordered(a.group.key, b.group.key));
  const candidates = rankedGroups.slice(0, groupLimit).map(({ group }) => makeOpportunity(group, eligible, refs, feedback.get(group.key) ?? null, ranks));
  const ids = (item: EvidenceOpportunity) => new Set(item.references.map(ref => ref.video.videoId));
  const redundant = (a: EvidenceOpportunity, b: EvidenceOpportunity, aIds = ids(a), bIds = ids(b)) => {
    const overlap = [...aIds].filter(id => bIds.has(id)).length;
    return a.terms.some(term => b.terms.includes(term)) && overlap / Math.max(aIds.size, bIds.size) >= .8;
  };
  const dismissed = candidates.filter(item => item.feedback?.action === "dismissed");
  let hiddenDismissed = 0;
  const remaining = candidates.filter(item => {
    // Não reapresenta imediatamente o mesmo grupo com outro n-grama após descartar.
    if (filters.includeDismissed || !dismissed.some(other => other.key === item.key || redundant(other, item))) return true;
    hiddenDismissed++; return false;
  });
  const items: EvidenceOpportunity[] = [], channelUsage = new Map<string, number>();
  const chosenIds: Set<string>[] = [];
  const quality = (item: EvidenceOpportunity) => {
    const channels = [...new Set(item.references.map(ref => ref.video.channelId))];
    const used = channels.reduce((sum, channel) => sum + (channelUsage.get(channel) ?? 0), 0) / Math.max(1, channels.length);
    const preference = item.feedback?.action === "saved" ? 2 : item.feedback?.action === "interested" ? 1.5 : 1;
    return (1 + Math.log2(1 + item.evidence.channels) + Math.min(5, item.evidence.qualifiedChannels)) *
      (item.basis === "lexical" ? 1.3 : item.basis === "subniche" ? 1.15 : 1) *
      (1 + Math.min(3, item.terms.length) * .03) * preference / (1 + used);
  };
  while (remaining.length && items.length < filters.limit) {
    remaining.sort((a, b) => Number(b.strength === "supported") - Number(a.strength === "supported") || quality(b) - quality(a) || ordered(a.key, b.key));
    const next = remaining.shift()!, nextIds = ids(next);
    // Evita cartões quase iguais, sem ocultar temas diferentes só por compartilharem um canal.
    if (chosenIds.some((previous, index) => redundant(items[index]!, next, previous, nextIds))) continue;
    items.push(next); chosenIds.push(nextIds);
    for (const channel of new Set(next.references.map(ref => ref.video.channelId))) channelUsage.set(channel, (channelUsage.get(channel) ?? 0) + 1);
  }
  return {
    version: "opportunities.v1", generatedAt: now.toISOString(), filters,
    method: {
      grouping: "lexical-v1", classificationScope: "channel", thresholds: OPPORTUNITY_THRESHOLDS,
      description: "N-gramas de títulos/descrições e rótulos de subnicho/nicho; temas separados dos marcadores lexicais de formato. Sem embeddings, tradução ou LLM.",
      limitations: [
        "Amostra da base coletada, sem representatividade garantida do YouTube; ausência de resultado não significa ausência de oportunidade.",
        "Cobertura e exclusões descrevem a amostra recebida após os filtros do banco; não são contagem do catálogo completo. A leitura prioriza diversidade de canais, coleta recente e outlier armazenado.",
        "Variações de escrita, sinônimos, ambiguidade, spam e idiomas sem espaços podem produzir agrupamentos incompletos ou incorretos.",
        "Classificação faceless pertence ao canal, pode ser inferida por títulos/capas e não verifica cada vídeo.",
        "Formato curto/longo usa a classificação armazenada por duração; não verifica orientação da imagem nem a listagem oficial em Shorts.",
        "Marcadores de formato são inferidos por texto e podem coexistir no mesmo vídeo; não são categorias confirmadas nem excludentes.",
        "Diversidade: até duas referências por canal em cada cartão; grupos redundantes são reduzidos e canais já exibidos recebem prioridade menor.",
        "Preferências são aplicadas por chave estável de idioma, origem e tema; não são contagem de votos nem aprendizado por IA.",
      ],
    },
    coverage: {
      candidateVideos: seen.size, eligibleVideos: eligible.length, eligibleChannels: new Set(eligible.map(input => input.video.channelId)).size,
      qualifiedChannels: new Set(refs.filter(ref => ref.qualified).map(ref => ref.video.channelId)).size,
      sampleTruncated: sample.truncated, sampleLimit: sample.limit, hiddenDismissed, excluded,
      candidateGroups: rankedGroups.length, groupingTruncated: rankedGroups.length > groupLimit, groupLimit,
    }, items,
    unavailable: ["searchVolume", "marketCompetition", "rpm", "revenue", "confirmedMonetization", "verifiedVideoFaceless", "verifiedAudioLanguage", "predictedVirality"],
  };
}

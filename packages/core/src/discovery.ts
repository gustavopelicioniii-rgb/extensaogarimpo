import { isShort } from "./metrics";
import type { Rules } from "./rules";
import { DAY_MS, round } from "./stats";

export interface CandidateChannel {
  subs: number | null;
  subsHidden: boolean;
  createdAt: Date | null;
}

export interface CandidateVideo {
  views: number | null;
  durationSec: number | null;
}

export interface CandidateDecision {
  accept: boolean;
  reason: string | null;
  /** Para ordenar os aceitos: views ÷ inscritos (ou views, se inscritos ocultos/zero). */
  score: number;
}

const fmt = (n: number) => new Intl.NumberFormat("pt-BR").format(n);

/**
 * Decide se um canal achado na descoberta entra na base.
 * Sem vídeo (descoberta por canais relacionados), só os filtros do canal valem.
 */
export function evaluateCandidate(
  channel: CandidateChannel,
  video: CandidateVideo | null,
  rules: Rules,
  now: Date,
): CandidateDecision {
  const subs = channel.subsHidden ? null : channel.subs;
  const views = video?.views ?? null;
  const score = views === null ? 0 : subs && subs > 0 ? round(views / subs, 2) : views;
  const reject = (reason: string): CandidateDecision => ({ accept: false, reason, score });

  if (rules.discoverMaxSubs > 0 && subs !== null && subs > rules.discoverMaxSubs) {
    return reject(`inscritos ${fmt(subs)} > ${fmt(rules.discoverMaxSubs)}`);
  }
  if (rules.discoverMaxChannelAgeDays > 0 && channel.createdAt) {
    const age = (now.getTime() - channel.createdAt.getTime()) / DAY_MS;
    if (age > rules.discoverMaxChannelAgeDays) {
      return reject(`canal com ${Math.round(age)} dias > ${rules.discoverMaxChannelAgeDays}`);
    }
  }
  if (video) {
    if (!rules.discoverIncludeShorts && isShort(video.durationSec, rules)) return reject("só trouxe Short");
    if (views === null || views < rules.discoverMinVideoViews) {
      return reject(`vídeo com ${views === null ? "?" : fmt(views)} views < ${fmt(rules.discoverMinVideoViews)}`);
    }
    if (subs !== null && subs > 0 && views / subs < rules.discoverMinViewsPerSub) {
      return reject(`views/inscrito ${round(views / subs, 2)} < ${rules.discoverMinViewsPerSub}`);
    }
  }
  return { accept: true, reason: null, score };
}

/**
 * Transforma o título de um vídeo numa busca: tira emojis, hashtags, marcações tipo
 * "(PARTE 2)" e pontuação, e corta em `maxWords` palavras.
 */
export function titleToQuery(title: string, maxWords = 8): string {
  return title
    .replace(/\p{Extended_Pictographic}|️|‍/gu, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    // "Mayflower's" → "Mayflower" e "Didn't" → "Didnt", em vez de "Mayflower s" e "Didn t".
    .replace(/(\p{L})['’]s\b/giu, "$1")
    .replace(/(\p{L})['’](\p{L})/gu, "$1$2")
    .replace(/[|•·–—:;!?¿¡"“”'‘’«»…,.]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, maxWords)
    .join(" ")
    .trim();
}

/**
 * Palavras que não dizem o assunto: artigos, preposições, pronomes, verbos comuns e as iscas de título
 * ("the dark truth", "really", "nobody"). Em inglês, português e espanhol.
 */
const TOPIC_STOPWORDS = new Set(
  (
    "a an the of in on at to for and or but by as than then so no not nor is are was were be been being am do does did done " +
    "this that these those there here their they them his her its our your my we you he she it i me us who whom whose what why how " +
    "when where which while with without within into onto from about above below over under after before during behind inside outside " +
    "through between among against again just only even still also very too really actually literally finally never ever always " +
    "all any every each some most more much many few nobody anyone everyone someone something nothing everything anything " +
    "saw see seen sees happened happens happen made make makes got get gets went go goes gone came come comes said says say " +
    "tried try tries used use uses left took take takes gave give gives found find finds became become becomes changed change " +
    "can could would should will shall may might must dont doesnt didnt cant wont isnt wasnt arent werent " +
    "think thought tell told know knew known going want wanted need needed look looks keep kept let lets " +
    "truth true real dark secret secrets hidden untold unknown shocking insane crazy strange stranger strangest weird bizarre " +
    "terrifying scary creepy disturbing unbelievable incredible amazing biggest best worst ultimate entire full complete whole " +
    "explained revealed exposed facts fact things thing reasons reason ways way " +
    "night nights day days year years time times minute minutes hour hours today now ago last first " +
    "o a os as um uma uns umas de do da dos das em no na nos nas por pelo pela para pra com sem sobre entre ate até que quem " +
    "como porque porquê quando onde qual quais e ou mas se nao não nunca sempre ja já ainda so só muito muita muitos muitas " +
    "todo toda todos todas ninguem ninguém alguem alguém tudo nada isso isto esse essa este esta aquele aquela seu sua seus suas " +
    "verdade segredo segredos real reais incrivel incrível chocante assustador bizarro estranho maior melhor pior completo inteiro " +
    "el la los las un una unos unas del al en con sin sobre por para que quien como cuando donde y o pero si nunca siempre " +
    "verdad secreto secretos increible increíble"
  ).split(/\s+/),
);

/**
 * Termo curto de assunto para buscar parecidos no YouTube: até `maxWords` palavras que dizem o tema
 * ("The Dark Truth Behind the Mayflower's 1620 Voyage" → "Mayflower 1620 Voyage"). O título inteiro
 * traz quase só o próprio vídeo. Se sobrar menos de duas palavras, volta ao começo do título.
 */
export function titleToTopicQuery(title: string, maxWords = 4): string {
  const cleaned = title
    .replace(/\p{Extended_Pictographic}|️|‍/gu, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/['’]s\b/giu, "")
    .replace(/['’]/g, "");
  const words = cleaned
    .split(/[^\p{L}\p{N}-]+/u)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter(Boolean);
  const topic = words.filter((w) => {
    const lower = w.toLocaleLowerCase();
    if (TOPIC_STOPWORDS.has(lower)) return false;
    if (/^\d+$/.test(w)) return /^(1\d{3}|20\d{2})$/.test(w); // só anos
    return w.length > 1;
  });
  if (topic.length < 2) return titleToQuery(title, 5);
  return topic.slice(0, maxWords).join(" ");
}

/** Prefixo das linhas do log de "Achar parecidos" que listam um canal recusado e o motivo. */
export const LOOKALIKE_REJECTION_PREFIX = "Fora dos filtros · ";
/** Prefixo das linhas do log que anunciam um canal novo na base: "Novo na base · título · inscritos · ID". */
export const LOOKALIKE_ADDED_PREFIX = "Novo na base · ";

export interface RefreshPriorityInput {
  ageDays: number | null;
  maxOutlier30d: number | null;
  lastVideoAt: Date | null;
}

export type RefreshTier = "hot" | "normal" | "cold";

/**
 * Intervalo de refresh do canal: frio (parado) espera mais; quente (novo ou estourando) espera menos.
 * Canal parado é frio mesmo que seja novo — não há vídeo novo para medir.
 */
export function refreshIntervalFor(
  m: RefreshPriorityInput,
  now: Date,
  rules: Rules,
): { hours: number; tier: RefreshTier } {
  const base = rules.refreshIntervalHours;
  const inactiveDays = m.lastVideoAt ? (now.getTime() - m.lastVideoAt.getTime()) / DAY_MS : Infinity;
  if (inactiveDays > rules.coldInactiveDays) return { hours: base * rules.coldIntervalFactor, tier: "cold" };
  const young = m.ageDays !== null && m.ageDays <= rules.hotMaxAgeDays;
  const hot = m.maxOutlier30d !== null && m.maxOutlier30d >= rules.hotMinOutlier;
  if (young || hot) return { hours: base * rules.hotIntervalFactor, tier: "hot" };
  return { hours: base, tier: "normal" };
}

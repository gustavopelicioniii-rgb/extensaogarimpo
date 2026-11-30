import { cosine, DAY_MS, parseIsoDuration, tokenize, type LiveSimilarChannel, type LiveSimilarResponse } from "@minerador/core";
import type { YouTubeClient } from "../youtube/client";
import type { YtChannel, YtVideo } from "../youtube/types";
import { normalizeLanguage } from "./channel-signals";
import type { CandidateRow } from "../db/discovery-repo";
import { LIVE_TOPICS, videoTopics } from "./live-similar-topics";

const SAMPLE_SIZE = 10;
const SHORT_DURATION = 180;
const MIN_SAMPLE = 3;
const MAX_CANDIDATES = 12;
const DISCOVERY_DAYS = 365;
const GENERIC = new Set(tokenize(
  "melhor melhores incrivel incriveis coisas mundo curiosidades fatos incrivel surpreendente documentario documentarios historia historias real reais edicao original explicacao aprende voce assista youtube inscreva conheca nunca sabia verdade feito reacao tudo " +
  "best most amazing incredible shocking facts world documentary documentaries history story stories real edition original explained learn watch youtube subscribe never know truth made reaction every about into just must video viral trends trend",
));

function topicWords(text: string) {
  return [...new Set(tokenize(text).filter((word) => !GENERIC.has(word)))];
}

interface SampleVideo {
  titleTerms: string[];
  terms: string[];
  titleTopics: string[];
  topics: string[];
  audio: string | null;
  duration: number;
}

function sample(videos: readonly YtVideo[], channelId: string): SampleVideo[] {
  return videos
    .filter((v) => v.snippet?.channelId === channelId)
    .sort((a, b) => b.snippet!.publishedAt.localeCompare(a.snippet!.publishedAt))
    .flatMap(({ snippet, contentDetails }) => {
      const title = snippet?.title.trim() ?? "";
      const duration = parseIsoDuration(contentDetails?.duration ?? "");
      if (!title || !duration || (snippet?.liveBroadcastContent && snippet.liveBroadcastContent !== "none")) return [];
      const titleTerms = topicWords(title);
      const tags = (snippet?.tags ?? []).slice(0, 15);
      return [{
        titleTerms,
        terms: [...new Set([...titleTerms, ...topicWords(tags.join(" "))])],
        ...videoTopics(title, tags),
        audio: normalizeLanguage(snippet?.defaultAudioLanguage ?? ""),
        duration,
      }];
    });
}

function termCounts(uploads: readonly SampleVideo[], field: "titleTerms" | "terms" | "titleTopics" | "topics") {
  const counts = new Map<string, number>();
  for (const video of uploads) {
    for (const word of video[field]) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

function dominantAudio(uploads: readonly SampleVideo[]) {
  const languages = new Set(uploads.map((v) => v.audio));
  return [...languages].find((audio) => audio && uploads.filter((v) => v.audio === audio).length > uploads.length / 2) ?? null;
}

function recurring(uploads: SampleVideo[], field: "terms" | "topics", titleField: "titleTerms" | "titleTopics") {
  const titleCounts = termCounts(uploads, titleField);
  const topic = new Map<string, number>();
  for (const [term, count] of termCounts(uploads, field)) {
    const titleCount = titleCounts.get(term) ?? 0;
    // Tags podem reforçar um assunto recorrente, com peso menor que o título.
    if (count >= 2 && titleCount) topic.set(term, 2 * titleCount + count);
  }
  const norm = Math.hypot(...topic.values());
  for (const [term, weight] of topic) topic.set(term, weight / norm);
  return topic;
}

function profile(uploads: SampleVideo[]) {
  const formats = [0, 0, 0, 0];
  for (const { duration } of uploads) formats[duration <= SHORT_DURATION ? 0 : duration <= 600 ? 1 : duration <= 1200 ? 2 : 3]!++;
  return { uploads, lexical: recurring(uploads, "terms", "titleTerms"), topics: recurring(uploads, "topics", "titleTopics"), formats: formats.map((count) => count / uploads.length), audio: dominantAudio(uploads) };
}

type Profile = ReturnType<typeof profile>;

function evidence(
  reference: Profile,
  candidate: Profile,
  axis: "lexical" | "topics",
) {
  const source = reference[axis];
  const target = candidate[axis];
  const shared = [...source].filter(([term]) => target.has(term))
    .sort(([a, aw], [b, bw]) => bw * target.get(b)! - aw * target.get(a)!);
  if (shared.length < 2) return null;

  const common = new Set(shared.map(([term]) => term));
  const matching = (uploads: SampleVideo[]) => uploads.filter((video) => axis === "lexical"
    ? video.titleTerms.some((term) => common.has(term)) && video.terms.filter((term) => common.has(term)).length >= 2
    : video.titleTopics.some((topic) => common.has(topic))).length;
  const seedMatches = matching(reference.uploads);
  const candidateMatches = matching(candidate.uploads);
  // Um hit isolado da busca jamais basta para recomendar todo o canal.
  if (seedMatches < 2 || candidateMatches < 2) return null;

  const consistency = Math.min(seedMatches / reference.uploads.length, candidateMatches / candidate.uploads.length);
  return {
    weight: 65 * cosine(source, target) + 25 * consistency,
    sharedTerms: shared.slice(0, 5).map(([term]) => term),
    matchedVideos: candidateMatches,
  };
}

export function scoreLiveChannels(reference: Profile, candidate: Profile, includeTriage = false) {
  if (reference.uploads.length < MIN_SAMPLE || candidate.uploads.length < MIN_SAMPLE) return null;
  const lexical = evidence(reference, candidate, "lexical");
  const thematic = evidence(reference, candidate, "topics");
  const match = (thematic?.weight ?? 0) > (lexical?.weight ?? 0) ? thematic : lexical;
  if (!match) return null;
  const format = reference.formats.reduce((sum, share, i) => sum + Math.min(share, candidate.formats[i]!), 0);
  const audioKnown = Boolean(reference.audio && candidate.audio);
  const score = (match.weight + 10 * format + (audioKnown && reference.audio === candidate.audio ? 5 : 0)) / (audioKnown ? 105 : 100);
  // A regra usa o valor real para evitar aprovar 80% pelo arredondamento.
  if (includeTriage ? score < 0.7 : score <= 0.8) return null;
  return { similarity: Math.min(100, score * 100), sharedTerms: match.sharedTerms, matchedVideos: match.matchedVideos };
}

function queriesFor(reference: Profile) {
  const strongest = [...reference.lexical].sort(([, a], [, b]) => b - a).slice(0, 3).map(([word]) => word);
  const topic = [...reference.topics].sort(([, a], [, b]) => b - a)[0]?.[0];
  const topicQuery = LIVE_TOPICS.find(({ label }) => label === topic);
  const theme = reference.audio === "pt" ? topicQuery?.pt : !reference.audio || reference.audio === "en" ? topicQuery?.en : null;
  if (strongest.length < 2) return theme && reference.topics.size >= 2 ? [theme] : [];
  const seed = reference.uploads.find((v) => v.titleTerms.some((word) => strongest.includes(word))
    && v.titleTerms.some((word) => !strongest.includes(word)));
  const primary = strongest.join(" ");
  const secondary = theme || seed?.titleTerms.slice(0, 6).join(" ");
  return secondary && secondary !== primary ? [primary, secondary] : [primary];
}

async function uploads(yt: YouTubeClient, channel: YtChannel) {
  const playlist = channel.contentDetails?.relatedPlaylists?.uploads;
  return playlist ? yt.playlistVideoIds(playlist, SAMPLE_SIZE) : [];
}

export async function findLiveSimilarChannels(yt: YouTubeClient, channelId: string, now: Date,
  onTriage?: (candidates: CandidateRow[]) => Promise<void>,
): Promise<LiveSimilarResponse | null> {
  const [seed] = await yt.channelsByIds([channelId]);
  if (!seed?.snippet) return null;
  const seedSample = sample(await yt.videosByIds(await uploads(yt, seed)), channelId);
  const shortUploads = seedSample.slice(0, 5).filter(({ duration }) => duration <= SHORT_DURATION).length;
  const longUploads = Math.min(seedSample.length, 5) - shortUploads;
  const sameFormat = (video: SampleVideo) => (video.duration <= SHORT_DURATION) === (shortUploads > longUploads);
  const focused = seedSample.filter(sameFormat);
  const hasDominantFormat = Math.max(shortUploads, longUploads) >= MIN_SAMPLE && focused.length >= seedSample.length / 2;
  const format = !hasDominantFormat ? null : shortUploads > longUploads ? "up-to-three-minutes" : "over-three-minutes";
  const source = profile(format ? focused : seedSample);
  const alternatives: LiveSimilarChannel[] = [];
  const response: LiveSimilarResponse = {
    format,
    reference: { channelId, title: seed.snippet.title, sampledVideos: source.uploads.length },
    searchedAt: now.toISOString(),
    searches: 0,
    checkedChannels: 0,
    status: "insufficient-reference",
    channels: [],
    alternatives,
  };

  const queries = queriesFor(source);
  if (source.uploads.length < MIN_SAMPLE || !queries.length) return response;
  const ranked = new Map<string, { weight: number; videos: Set<string> }>();
  for (const q of queries) {
    const { hits } = await yt.searchVideoPage({
      q, order: "relevance", relevanceLanguage: source.audio,
      videoDuration: format === "up-to-three-minutes" ? "short" : undefined,
      publishedAfter: new Date(now.getTime() - DISCOVERY_DAYS * DAY_MS),
    });
    response.searches++;
    hits.forEach((hit, index) => {
      if (hit.channelId === channelId || !/^UC[\w-]{22}$/.test(hit.channelId)) return;
      const row = ranked.get(hit.channelId) ?? { weight: 0, videos: new Set<string>() };
      if (row.videos.has(hit.videoId)) return;
      row.weight += 1 / (1 + index / 10);
      row.videos.add(hit.videoId);
      ranked.set(hit.channelId, row);
    });
  }

  const ids = [...ranked].sort(([, a], [, b]) => b.weight - a.weight).slice(0, MAX_CANDIDATES).map(([id]) => id);
  const candidates = await yt.channelsByIds(ids);
  const latest = await Promise.all(candidates.map((channel) => uploads(yt, channel)));
  const videos = await yt.videosByIds([...new Set(latest.flat())]);
  response.status = "complete";
  const triage: CandidateRow[] = [];
  for (const ch of candidates) {
    if (!ch.snippet) continue;
    const all = sample(videos, ch.id);
    const comparable = format ? all.filter(sameFormat) : all;
    if (comparable.length < MIN_SAMPLE || comparable.length < all.length / 2) continue;
    const p = profile(comparable);
    response.checkedChannels++;
    const match = scoreLiveChannels(source, p, true);
    if (!match) continue;
    const count = ch.statistics?.subscriberCount;
    const subscribers = !ch.statistics?.hiddenSubscriberCount && count && /^\d+$/.test(count) ? Number(count) : null;
    const card = {
      channelId: ch.id,
      title: ch.snippet.title,
      thumbnailUrl: ch.snippet.thumbnails?.medium?.url ?? ch.snippet.thumbnails?.default?.url ?? null,
      subscribers,
      sampledVideos: p.uploads.length,
      ...match,
    };
    if (match.similarity <= 80) {
      alternatives.push(card);
      if (!onTriage) continue;
      const featured = videos.filter(video => video.snippet?.channelId === ch.id && video.snippet.liveBroadcastContent !== "live")
        .sort((a, b) => Number(b.statistics?.viewCount ?? 0) - Number(a.statistics?.viewCount ?? 0))[0];
      triage.push({
        channel_id: ch.id, channel_title: ch.snippet.title, channel_subs: subscribers,
        channel_created_at: ch.snippet.publishedAt ?? null, video_id: featured?.id ?? null,
        video_title: featured?.snippet?.title ?? null, video_published_at: featured?.snippet?.publishedAt ?? null,
        video_views: featured?.statistics?.viewCount ? Number(featured.statistics.viewCount) : null,
        decision: "skipped", score: match.similarity / 100,
        reason: `Similaridade de ${Math.floor(match.similarity * 10) / 10}% · ${match.sharedTerms.join(", ")}`,
      });
      continue;
    }
    response.channels.push(card);
  }
  if (triage.length) await onTriage?.(triage);
  alternatives.sort((a, b) => b.similarity - a.similarity);
  response.channels.sort((a, b) => b.similarity - a.similarity);
  return response;
}

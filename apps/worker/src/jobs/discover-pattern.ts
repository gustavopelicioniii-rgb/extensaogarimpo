import { DAY_MS, parseIsoDuration } from "@minerador/core";
import { createRun, finishRun, insertCandidates, knownChannelIds, type CandidateRow } from "../db/discovery-repo";
import { normalizeLanguage } from "./channel-signals";
import type { DiscoverContext } from "./discover";
import { CHANNEL_PATTERNS, hasRecurringTopic, patternEvidence, patternQuery, type ChannelPattern, type PatternLanguage } from "./channel-patterns";

const SAMPLE = 8;
const SHORTLIST = 16;

export async function discoverPattern(ctx: DiscoverContext, input: {
  pattern: ChannelPattern; language: PatternLanguage; topic: string; seedId?: string; pilot?: { day: string; language: string; topic: string };
}) {
  const clock = ctx.clock ?? (() => new Date());
  const now = clock();
  const query = patternQuery(input.topic, input.pattern, input.language);
  const label = CHANNEL_PATTERNS[input.pattern].label;
  const before = ctx.quota.consumed();
  const runId = await createRun(ctx.db, {
    kind: "similar", source: `Formato ${label} · ${input.language} · ${query}${input.seedId ? ` · referência ${input.seedId}` : ""}`,
    dryRun: false, startedAt: now, pilot: input.pilot,
  });
  let hitsCount = 0;
  let channelsSeen = 0;
  let failure: string | null = null;
  try {
    const since = new Date(now.getTime() - 120 * DAY_MS);
    const { hits } = await ctx.yt.searchVideoPage({
      q: query, relevanceLanguage: input.language, publishedAfter: since, order: "relevance",
      regionCode: input.language === "pt" ? "BR" : "US",
    });
    hitsCount = hits.length;
    const ranks = new Map<string, number>();
    hits.forEach((hit, index) => {
      if (hit.channelId !== input.seedId) ranks.set(hit.channelId, (ranks.get(hit.channelId) ?? 0) + 1 / (1 + index / 8));
    });
    const ids = [...ranks.keys()];
    channelsSeen = ids.length;
    const known = await knownChannelIds(ctx.db, ids);
    const candidateIds = ids.filter(id => !known.has(id)).sort((a,b) => ranks.get(b)! - ranks.get(a)!).slice(0, SHORTLIST);
    const channels = await ctx.yt.channelsByIds(candidateIds);
    const samples = await Promise.all(channels.map(async channel => {
      const playlist = channel.contentDetails?.relatedPlaylists?.uploads;
      return playlist ? ctx.yt.playlistVideoIds(playlist, SAMPLE) : [];
    }));
    const videoIds = [...new Set(samples.flat())];
    const videos = videoIds.length ? await ctx.yt.videosByIds(videoIds) : [];
    const matches = channels.flatMap(channel => {
      const sample = videos.filter(video => video.snippet?.channelId === channel.id
        && Date.parse(video.snippet.publishedAt) >= +since
        && Date.parse(video.snippet.publishedAt) <= +now
        && (!video.snippet.liveBroadcastContent || video.snippet.liveBroadcastContent === "none")
        && (parseIsoDuration(video.contentDetails?.duration) ?? 0) >= 240);
      const evidence = patternEvidence(input.pattern, channel.snippet?.description ?? "", sample.map(video => ({ id: video.id, ...video.snippet! })));
      const declaredLanguages = sample.map(video => normalizeLanguage(video.snippet!.defaultAudioLanguage ?? "")).filter(Boolean);
      const incompatibleAudio = declaredLanguages.length >= 2 && !declaredLanguages.includes(input.language);
      if (!evidence.recurring || sample.length < 3 || incompatibleAudio
        || !hasRecurringTopic(input.topic, evidence.matched.map(video => video.title))) return [];
      const examples = sample.filter(v => evidence.matched.some(row => row.id === v.id))
        .sort((a,b) => Number(b.statistics?.viewCount ?? 0) - Number(a.statistics?.viewCount ?? 0));
      const featured = examples[0]!;
      return [{
        channelId: channel.id, title: channel.snippet?.title ?? channel.id,
        subscribers: channel.statistics?.hiddenSubscriberCount ? null : Number(channel.statistics?.subscriberCount) || null,
        createdAt: channel.snippet?.publishedAt ?? null, matched: evidence.matched.length, sampled: sample.length,
        declared: evidence.declared, examples: examples.map(video => ({
          id: video.id, title: video.snippet!.title, views: Number(video.statistics?.viewCount) || null,
          publishedAt: video.snippet!.publishedAt, audioLanguage: video.snippet!.defaultAudioLanguage ?? null,
        })),
        featured,
      }];
    }).sort((a,b) => b.matched / b.sampled - a.matched / a.sampled || b.matched - a.matched || (b.examples[0]?.views ?? 0) - (a.examples[0]?.views ?? 0));
    const rows: CandidateRow[] = matches.map(match => ({
      channel_id: match.channelId, channel_title: match.title, channel_subs: match.subscribers,
      channel_created_at: match.createdAt,
      video_id: match.featured.id, video_title: match.examples[0]!.title,
      video_views: match.examples[0]!.views, video_published_at: match.examples[0]!.publishedAt,
      decision: "skipped", score: match.matched / match.sampled,
      reason: `${label} sugerido por títulos, tags ou descrições em ${match.matched} de ${match.sampled} vídeos recentes`,
    }));
    await insertCandidates(ctx.db, runId, rows);
    return { runId, query, format: label, language: input.language, candidates: channelsSeen, checked: channels.length,
      matches: matches.map(({ featured: _featured, ...match }) => match) };
  } catch (error) {
    failure = (error as Error).message;
    throw error;
  } finally {
    const after = ctx.quota.consumed();
    await finishRun(ctx.db, runId, clock(), {
      unitsUsed: after.general - before.general, searchCallsUsed: after.search - before.search,
      videosSeen: hitsCount, channelsSeen, channelsAdded: 0, error: failure,
    });
  }
}

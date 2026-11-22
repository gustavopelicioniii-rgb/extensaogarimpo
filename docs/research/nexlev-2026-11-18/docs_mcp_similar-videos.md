# Similar Videos

> Find YouTube videos similar to any reference video by content topic and audience interest. Research competition and identify content gaps via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/similar-videos

---

Find YouTube videos similar to any reference video by content topic, format, and audience interest. Research competition, validate ideas, study title patterns, and identify content gaps — all through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

## Basic Usage

Provide a video ID and ask for similar videos:

```
Find similar videos to xILOssyMh1k
```

The video ID is the part after `?v=` in a YouTube URL.

## What it Returns

Per result:

- Video title, channel name, thumbnail
- View count, upload date, duration
- Similarity score (% content overlap)
- Format match % (structure and presentation similarity)
- Direct link to the YouTube video

**Similarity score guide:**

| Score     | Meaning                                |
| --------- | -------------------------------------- |
| 80 – 100% | Near-identical topic and purpose       |
| 60 – 79%  | Strong content correlation, same niche |
| 40 – 59%  | Related topic, different angle         |
| 20 – 39%  | Loosely related, adjacent niche        |

## Example Prompts

### Basic search

```
Find similar videos to xILOssyMh1k
```

### High-performing results

```
Show me high-performing videos similar to xILOssyMh1k
```

### Recent uploads

```
Find recently uploaded videos similar to xILOssyMh1k
```

### Format-specific

```
Find long-form videos similar to xILOssyMh1k
```

### Niche-filtered

```
Find similar videos to xILOssyMh1k in the YouTube automation niche
```

### Multiple reference videos

```
Find videos similar to xILOssyMh1k, vtxIWXmaUAE, and TGD2cIOzFso
```

## Advanced Use Cases

### Content gap analysis

```
Find similar videos to [viral video ID] and identify content gaps
```

### Title pattern research

```
Find 20 similar videos to [video ID] and analyse their title patterns
```

### Competitor analysis

```
Find videos similar to [competitor's video ID] with high performance
```

### Trend validation

```
Find recently uploaded videos similar to [trending video ID]
```

### Series planning

```
Find similar videos to [your video ID] for series ideas
```

## Real-World Example

**Reference:** `xILOssyMh1k` (YouTube automation / faceless channel niche)

Top matches returned (all 75% similarity):

- *How to ACTUALLY Find Faceless YouTube Niches* — 6.96K views, 20:17
- *How to find untapped YouTube niches using NexLev* — 415 views, 2:44 (1 month old)
- *How to Build a Faceless YouTube Channel Team (Step-By-Step)* — Format match: 90%

Common patterns: "How to" titles, tutorial format, 2–20 min range, niche finding / automation angle.

## Troubleshooting

- **No results** — Verify the video ID (11 characters). Private/deleted videos won't appear. New videos take 24–48 hrs to index.
- **Low similarity scores** — Highly unique content has fewer close matches. Low scores can signal differentiated positioning.
- **Irrelevant results** — The algorithm matches on content signals, not always semantic meaning. Add a niche or category filter to your prompt.
- **Quota limit reached** — If you've hit your daily limit, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 5           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Similar Thumbnails](/docs/mcp/similar-thumbnails)** — Find visually similar thumbnails
- **[Similar Channels](/docs/mcp/similar-channel)** — Find channels similar to any channel
- **[Channel Analytics](/docs/mcp/channel-analytics)** — Deep-dive metrics for any channel
- **[Niche Overview](/docs/mcp/niche-overview)** — Understand content strategy and opportunities
- **[Daily Analytics](/docs/mcp/daily-analytics)** — Track day-by-day growth trends

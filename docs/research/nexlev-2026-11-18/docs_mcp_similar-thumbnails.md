# Similar Thumbnails

> Find YouTube thumbnails visually similar to any reference video. Research design patterns and study high-performing thumbnail styles via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/similar-thumbnails

---

Find YouTube thumbnails that are visually similar to any reference video. Research design patterns, study what styles perform well in your niche, and get creative inspiration — all through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

## Basic Usage

Provide a video ID and ask for similar thumbnails:

```
Find similar thumbnails to xILOssyMh1k
```

The video ID is the part after `?v=` in a YouTube URL (e.g. `youtube.com/watch?v=xILOssyMh1k`).

## What it Returns

Per result:

- Thumbnail image preview
- Video title, channel name, view count, upload date, duration
- Similarity score (0.0 – 1.0, higher = more similar)
- Direct link to the YouTube video

**Similarity score guide:**

| Score        | Meaning                    |
| ------------ | -------------------------- |
| 0.25 – 0.30+ | Near-identical composition |
| 0.20 – 0.25  | Strong visual correlation  |
| 0.15 – 0.20  | Moderate similarity        |
| 0.10 – 0.15  | Some shared elements       |

## Example Prompts

### Basic search

```
Find similar thumbnails to xILOssyMh1k
```

### High-performing thumbnails only

```
Show me high-performing thumbnails similar to xILOssyMh1k
```

### Category-filtered

```
Find similar thumbnails to xILOssyMh1k in the gaming category
```

### Recent trends

```
Find recently uploaded thumbnails similar to xILOssyMh1k
```

### Multiple reference points

```
Compare thumbnails for these videos: xILOssyMh1k, vtxIWXmaUAE, TGD2cIOzFso
```

### Niche design standards

```
Find thumbnails similar to [popular niche video ID] to understand category
standards
```

## Advanced Use Cases

### A/B testing ideas

```
Find 10 similar thumbnails to [your video ID] and show me different design
variations
```

### Viral pattern analysis

```
Find high-performing thumbnails similar to [viral video ID]
```

### Competitor strategy

```
Find similar thumbnails to [competitor's top video ID]
```

### Trend spotting

```
Find recently uploaded thumbnails similar to [video ID] to see current trends
```

## Troubleshooting

- **No results** — Verify the video ID (11 characters, exact copy). Very new videos (<24 hrs) may not be indexed yet. Try a more popular reference video.
- **Low similarity scores** — A unique thumbnail design can actually be a competitive advantage. Low scores suggest original positioning.
- **Results don't match expectations** — The algorithm matches visual composition, not topic. Add a category filter in your prompt to narrow results.
- **Quota limit reached** — If you've hit your daily limit, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Note:** Thumbnails are public YouTube assets. Use results for research and inspiration
> only — never copy thumbnails exactly.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 2           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Similar Videos](/docs/mcp/similar-videos)** — Find videos similar by content and format
- **[Similar Channels](/docs/mcp/similar-channel)** — Find channels similar to any channel
- **[Channel Analytics](/docs/mcp/channel-analytics)** — Deep-dive metrics for any channel
- **[Niche Overview](/docs/mcp/niche-overview)** — Understand niche and content opportunities

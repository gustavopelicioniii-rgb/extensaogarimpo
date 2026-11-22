# Channel Analytics

> Get a full snapshot of any YouTube channel — subscribers, views, upload pace, video length, revenue estimates, and more — through natural language prompts in your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/channel-analytics

---

Get a full snapshot of any YouTube channel — subscribers, views, upload pace, video length, revenue estimates, and more — through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Tip:** Use the [Channel Resolver](/docs/mcp/channel-resolver) to get a valid `UC…`
> channel ID from any YouTube URL or handle.

## Basic Usage

```
Get channel analytics for UCy3Hgwj12x3fDQUcutNm2DA
```

## What it Returns

**Metrics returned per channel:**

- Total views, avg monthly views, avg views per video
- Subscriber count, total videos, days since start
- Avg monthly uploads, avg video length, last upload date
- Has Shorts, content categories, country
- RPM, monthly revenue, total revenue estimates
- Outlier score, monetization status

**Sample AI response:**

```
📺 Channel Overview

Channel Name: Sleepless Historian
Channel URL: https://youtube.com/channel/UCy3Hgwj12x3fDQUcutNm2DA
Joined YouTube: January 2, 2018
Country: United States
Categories: History, Myths & Folktales

📊 Key Metrics

Subscribers: 669,000
Total Views: 33,112,585
Total Videos: 216
Days Active: 2,917 days (~8 years)

⏱️ Content Stats

Average Video Length: ~484 seconds (~8 minutes)
Shorts Content: ❌ Not currently publishing Shorts
Last Upload: 1 day ago (very active)
```

## Example Prompts

### Single channel overview

```
Get channel analytics for UCy3Hgwj12x3fDQUcutNm2DA
```

### Compare multiple channels

```
Get channel analytics for these channels: UC9XrHBgOxsNFEBXkLtEqCwA
UCX6OQ3DkcsbYNE6H8uQQuVA UC-lHJZR3Gqxm24_Vd_AJ5Yw
```

### Competitor benchmarking

```
Compare channel analytics for:UC9XrHBgOxsNFEBXkLtEqCwA (My Channel)UCX6OQ3DkcsbYNE6H8uQQuVA (Competitor)Show subscriber counts, video counts, and average video length
```

### Partnership evaluation

```
Get channel analytics for [Partner Channel ID] Include subscriber count,
upload frequency, and last upload date
```

### Niche benchmarking

```
Get channel analytics for top 5 channels in [niche] Compare their upload
frequency and average views
```

## Sorting & Filtering

Ask your AI to focus on specific metrics in plain language:

```
Show me monetized channels with high RPM and recent activity
```

```
Compare upload frequency and average video length across these channels
```

**Filter by:** Subscribers · Total views · Avg views per video · Upload frequency · Channel age · Last upload date · Revenue · RPM · Outlier score · Has Shorts · Language · Country

## Troubleshooting

- **Tool not responding** — Check your NexLev account is active and the MCP connection is complete (see [Quickstart](/docs/mcp/quickstart)). If you've hit your daily quota, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher limits.
- **Incorrect channel ID** — Channel IDs always start with `UC` and are 24 characters. Use the [Channel Resolver](/docs/mcp/channel-resolver) if needed.
- **Missing metrics** — New channels may take 24–48 hours to be fully indexed. Private or deleted channels won't return data.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 2           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Daily Analytics](/docs/mcp/daily-analytics)** — Track day-by-day growth and performance trends
- **[Similar Channels](/docs/mcp/similar-channel)** — Find channels similar to any channel
- **[Geography & Revenue](/docs/mcp/geography-revenue)** — Analyze audience geography and revenue insights
- **[Niche Overview](/docs/mcp/niche-overview)** — Understand niche, content strategy, and opportunities
- **[Channel Search](/docs/mcp/channel-search)** — Discover channels across any niche

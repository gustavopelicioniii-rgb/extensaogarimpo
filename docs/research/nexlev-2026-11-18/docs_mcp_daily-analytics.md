# Daily Analytics

> Track day-by-day view and subscriber growth for any YouTube channel. Identify viral spikes, measure upload impact, and monitor growth momentum via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/daily-analytics

---

Track day-by-day view and subscriber growth for any YouTube channel. Identify viral spikes, measure upload impact, and monitor growth momentum over custom time periods — all through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Tip:** Use the [Channel Resolver](/docs/mcp/channel-resolver) to get a valid `UC…`
> channel ID from any YouTube URL or handle.

## Basic Usage

```
Get daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA
```

Returns 30 days by default. Specify a custom period in your prompt.

## What it Returns

An interactive chart (views + subscribers trend lines, switchable between 7D / 14D / 30D / 3M / 1Y) plus an AI text summary:

```
📊 Daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA (last 30 days)

Current Channel Status
Subscribers: 2,400 · Total Views: 73,597 · Videos: 6

Growth Summary
Last 7 days:   +918 views  /  +30 subscribers
Last 30 days:  +6,311 views  /  +150 subscribers
Last 365 days: +57,364 views  /  +1,749 subscribers

Trend Insight
Views show steady daily increases with periodic spikes.
Subscriber growth is healthy and consistent.
Long-term trajectory (90–365 days) is clearly upward.
```

## Example Prompts

### Standard 30-day view

```
Get daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA
```

### Custom time periods

```
Show me 7-day daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA
```

```
Get 90-day daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA
```

```
Show annual daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA
```

### Side-by-side comparison

```
Compare daily analytics for: UC9XrHBgOxsNFEBXkLtEqCwA UCX6OQ3DkcsbYNE6H8uQQuVA
```

### Upload impact analysis

```
Get daily analytics for UC9XrHBgOxsNFEBXkLtEqCwA Show view spikes and
correlate with upload dates
```

### Campaign measurement

```
Get 15-day daily analytics for [Channel ID] Focus on the campaign period
```

## Filtering

Ask your AI in plain language to focus on specific patterns:

```
Show me daily analytics focusing on high-growth periods
```

```
Find growth patterns around upload dates
```

**You can filter by:** Time period (7D / 30D / 90D / 1Y) · Views gained · Subscriber growth · Viral spikes · Consistent growth · Upload date correlation · Seasonal periods

## Troubleshooting

- **Tool not responding** — Check your NexLev account is active and the MCP connection is complete (see [Quickstart](/docs/mcp/quickstart)). If you've hit your daily quota, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher limits.
- **Incomplete data** — New channels take 24–48 hours to index. Very small channels may have zero-activity days. Try a shorter time period.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 5           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Channel Analytics](/docs/mcp/channel-analytics)** — Full channel snapshot metrics
- **[Geography & Revenue](/docs/mcp/geography-revenue)** — Revenue and audience geography breakdown
- **[Similar Channels](/docs/mcp/similar-channel)** — Find channels similar to any channel
- **[Niche Overview](/docs/mcp/niche-overview)** — Understand content strategy and opportunities
- **[Channel Search](/docs/mcp/channel-search)** — Discover channels across any niche

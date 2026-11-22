# Geography & Revenue

> Analyze YouTube channel monetization potential and geographic audience breakdown. See viewership by country, RPM, and revenue estimates via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/geography-revenue

---

Analyse the monetization potential and geographic audience breakdown of any YouTube channel. See viewership by country, RPM, revenue estimates for long-form and Shorts, and demographic splits — through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Tip:** Use the [Channel Resolver](/docs/mcp/channel-resolver) to get a valid `UC…`
> channel ID from any YouTube URL or handle.

## Basic Usage

```
Get geography and revenue data for UC9XrHBgOxsNFEBXkLtEqCwA
```

## What it Returns

**Widget metrics:**

- Total monthly revenue with period selector
- RPM with High / Medium / Low indicator (long-form and Shorts separately)
- Views breakdown — total, videos vs Shorts split
- Top geographies — country-wise viewership %
- Age and gender demographic breakdown

**Sample AI response:**

```
🌍 Geography & Revenue for UC9XrHBgOxsNFEBXkLtEqCwA

Viewership by Country
United States: 47.6%  |  India: 19.8%
Australia: 13.7%  |  UK: 10.5%  |  Canada: 8.4%

Revenue Overview (Monthly)
Total:             $60
Long-form:         $60  |  RPM: $10
Short-form:        $0   |  RPM: $0.10
Category RPM avg:  $8

Additional Context
Language: English  |  Long-form views/mo: ~6,042
Avg view duration: ~24.5 min

Key Takeaway
~48% US traffic drives a strong $10 RPM.
Scaling US/UK/CA/AU views would directly increase revenue.
```

## Example Prompts

### Basic geography & revenue

```
Get geography and revenue data for UC9XrHBgOxsNFEBXkLtEqCwA
```

### Revenue projection

```
Get geography data for UC9XrHBgOxsNFEBXkLtEqCwA Project revenue at 50k monthly
views
```

### Side-by-side comparison

```
Compare geography and revenue for: UC9XrHBgOxsNFEBXkLtEqCwA
UCX6OQ3DkcsbYNE6H8uQQuVA Show RPM differences
```

### Country-level breakdown

```
Get geography data for UC9XrHBgOxsNFEBXkLtEqCwA Break down revenue
contribution by country
```

### Content strategy

```
Get geography data for [Your Channel ID] Which countries should I focus
content on?
```

### Long-form vs Shorts revenue

```
Get geography and revenue for [Your Channel ID] Compare long-form vs Shorts
revenue
```

## Common Questions

**How accurate are revenue estimates?**
Directional benchmarks based on aggregated data and industry-standard RPM calculations. Use for planning, not exact forecasting.

**Can I use this on my own channel?**
Yes — use your channel ID with any prompt.

## Troubleshooting

- **No data returned** — Verify the channel ID is valid and public, and the MCP setup is complete (see [Quickstart](/docs/mcp/quickstart)). If you've hit your daily quota, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher limits.
- **Missing metrics** — Data is based on publicly available YouTube data. Private channels and channels with very limited history may return partial results.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 2           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Channel Analytics](/docs/mcp/channel-analytics)** — Full channel snapshot metrics
- **[Daily Analytics](/docs/mcp/daily-analytics)** — Track day-by-day growth trends
- **[Short vs Long Views](/docs/mcp/short-vs-long-views)** — Compare Shorts and long-form performance
- **[Niche Overview](/docs/mcp/niche-overview)** — Understand niche and brand opportunities
- **[Channel Search](/docs/mcp/channel-search)** — Discover high-RPM channels in any niche

# Niche Overview

> Get comprehensive niche analysis for any YouTube channel — primary focus, audience profile, content formats, and strategic recommendations via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/niche-overview

---

Get a comprehensive niche analysis for any YouTube channel — primary focus, audience profile, content formats, brand adjacency opportunities, and strategic recommendations — all through natural language prompts in your AI assistant.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Tip:** Use the [Channel Resolver](/docs/mcp/channel-resolver) to get a valid `UC…`
> channel ID from any YouTube URL or handle.

## Basic Usage

```
Niche Overview for UC9XrHBgOxsNFEBXkLtEqCwA
```

## What it Returns

- **Niche classification** — Primary category and secondary focus areas
- **Content strategy breakdown** — Typical formats (explainers, tutorials, commentary, etc.) and production style
- **Audience profile** — Target demographics and viewer interest areas
- **Brand adjacency opportunities** — Relevant product categories, sponsorship fit, partnership potential
- **Strategic recommendations** — Tailored to your use case (ads targeting, partnership vetting, competitor mapping)

**Sample AI response:**

```
Niche: Technology & Innovation

Primary focus: Emerging tech, AI/ML, software engineering trends,
and how new tools impact developers and businesses.

Typical formats: Explainers, commentary/analysis, product breakdowns,
occasional deep dives.

Audience: Developers, tech leads, startup founders, and "tech-curious"
professionals following AI tooling.

Why it's categorized this way: Topic clustering from titles/descriptions/
metadata strongly aligns with software + AI + tech-news coverage.

Brand adjacency: Dev tools, AI platforms, cloud services, productivity
tools for engineers, technical education, B2B SaaS.

Tell me what you're using this for (ads targeting, partnership vetting,
competitor mapping) and I'll tailor a tighter brief.
```

## Example Prompts

### Basic niche analysis

```
Niche Overview for UC9XrHBgOxsNFEBXkLtEqCwA
```

### Tailored by intent

```
Niche Overview for UC9XrHBgOxsNFEBXkLtEqCwA for ads targeting
```

```
Niche Overview for UC9XrHBgOxsNFEBXkLtEqCwA for partnership vetting
```

```
Niche Overview for UC9XrHBgOxsNFEBXkLtEqCwA for competitor mapping
```

### Side-by-side comparison

```
Compare niche overview for UC9XrHBgOxsNFEBXkLtEqCwA and
UCXGgrKt94gR6lmN4aN3mYTg
```

## Troubleshooting

- **Unexpected or broad results** — Newer channels or channels with highly diverse content may return broader classifications. Try: `Niche Overview for [channel] focusing on recent content`.
- **Tool not responding** — Check your NexLev account is active and the MCP connection is complete (see [Quickstart](/docs/mcp/quickstart)). If you've hit your daily quota, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher limits.

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 1           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Channel Analytics](/docs/mcp/channel-analytics)** — Verify channel growth and engagement metrics
- **[Geography & Revenue](/docs/mcp/geography-revenue)** — Understand monetization and audience geography
- **[Daily Analytics](/docs/mcp/daily-analytics)** — Track daily performance trends
- **[Channel Search](/docs/mcp/channel-search)** — Search for channels by niche and criteria

# Batch Channel Metrics

> Compare up to 10 YouTube channels side-by-side in a single request. Get RPM, monetization status, average views, and top audience country via your AI assistant.

Section: NexLev MCP  
Canonical page: /docs/mcp/batch-channel-metrics

---

Compare up to 10 YouTube channels side-by-side in a single call. Get RPM, monetization status, average views, video length, content format, faceless classification, and top audience country — all in one request.

## Prerequisites

- **Connected AI assistant** — Claude, ChatGPT, or any other supported platform
- **Active NexLev account** — [Connect to your AI assistant](/docs/mcp/quickstart) to get started. [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher quota limits.

> **Note:** Your AI assistant calls this tool automatically. Just paste up to 10 channel
> URLs or IDs and ask for a comparison — NexLev handles the rest.

## Basic Usage

Paste up to 10 channel URLs or IDs and ask for a comparison:

```
Compare these 5 channels and tell me which has the best RPM:
https://www.youtube.com/@MrBeast https://www.youtube.com/@mkbhd
https://www.youtube.com/@veritasium https://www.youtube.com/@kurzgesagt
https://www.youtube.com/@lexfridman
```

```
Which of these channels is monetized and faceless? UCX6OQ3DkcsbYNE6H8uQQuVA
UClXAalunTPaX1YV185DWUeg UCBcRF18a7Qf58cCRy5xuWwQ
```

```
Give me a side-by-side breakdown of MrBeast, MKBHD, and Veritasium
```

## Example Prompts

### RPM Comparison

```
Compare these channels and rank them by RPM: @veritasium, @mkbhd, @kurzgesagt
```

**Use when:** Evaluating which niche pays better per view.

### Monetization & Faceless Check

```
Which of these channels are both monetized and faceless? [paste up to 10
channel URLs]
```

**Use when:** Screening channels for faceless, monetized content opportunities.

### Audience Geography

```
Compare the top viewer countries for these 5 finance channels: [paste channel
IDs]
```

**Use when:** Identifying channels with high-value English-speaking audiences.

### Full Side-by-Side Breakdown

```
Give me a complete comparison of these channels — RPM, views, format, and
monetization: @MrBeast @veritasium @lexfridman
```

**Use when:** Running a comprehensive competitive analysis across multiple channels.

### Niche Profitability Screen

```
I found these 5 finance channels — compare their monetization and earnings
potential: [paste channel URLs]
```

**Use when:** Validating whether a niche is worth entering before investing in content.

## Troubleshooting

**Results taking a long time?**

- The tool runs asynchronously — hour AI polls automatically. Large batches (10 channels) may take longer than small ones.
- Wait for your AI to finish polling before sending a follow-up message.

**Some channels missing from results?**

- Confirm all channel IDs are valid `UC…` format (24 characters)
- Very new or very small channels may have limited data

**Tool not responding?**

- Check your NexLev account is active and the MCP connection is complete (see [Quickstart](/docs/mcp/quickstart))
- If you've hit your daily quota, [Upgrade to Pro](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for higher limits

## Rate Limits

**Daily call limits by plan**

| Plan | Daily limit |
| ---- | ----------- |
| Free | 2           |
| Lite | 20          |
| Pro  | 30          |

## What's Next?

- **[Channel Resolver](/docs/mcp/channel-resolver)** — Convert any YouTube URL or handle into a Channel ID
- **[Channel Analytics](/docs/mcp/channel-analytics)** — Deep-dive into a single channel's full metrics
- **[Faceless Channels](/docs/mcp/faceless-channels)** — Check if a channel is faceless or find top faceless channels in a niche
- **[Monetization](/docs/mcp/monetization)** — Check ad status for a channel or video
- **[Video Content](/docs/mcp/video-content)** — Estimate RPM at the individual video level

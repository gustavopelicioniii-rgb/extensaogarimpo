# Similar Channels

> Discover YouTube channels similar to any target channel using n8n. Identify competitors, collaboration opportunities, and channels in the same niche using advanced similarity algorithms.

Section: n8n for YouTube  
Canonical page: /docs/n8n/search-similar-channel

---

The Similar Channels API enables you to discover YouTube channels that are similar to a given channel. This powerful tool helps identify competitors, collaboration opportunities, and channels within the same niche using advanced similarity algorithms.

## Overview

Use this API to find channels that share similar content, audience, or characteristics with a target channel. This resource analyzes channel attributes and returns a list of similar channels ranked by similarity, helping you understand the competitive landscape and discover related content creators.

## Quick Start

Get started in 3 simple steps:

1. **Install NexLev**: Add the NexLev node to your n8n instance ([Installation Guide](/docs/n8n/quickstart))
2. **Get API Key**: Create your API key at [API Key](https://dashboard.nexlev.io/nexlev-api/create-api-key)
3. **Make Your First Request**:
   - Add NexLev node → Select "Similar Channel" → Choose "Search Similar Channels"
   - Enter a Channel ID (e.g., `UC9XrHBgOxsNFEBXkLtEqCwA`)
   - Execute to get similar channels

**Example Result**: You'll receive a list of channels similar to your target channel, ranked by similarity score with detailed metrics.

### Endpoint Details

- **Resource**: Similar Channel
- **Operations**: Search Similar Channels
- **Authentication**: Required ([API Key](https://dashboard.nexlev.io/nexlev-api/create-api-key))
- **Pagination**: ❌ No
- **Filters**: Channel Type (All | Short)
- **Returns**: Array of similar channels with similarity scores
- **Quota Cost**: 🥞 **20 quota** per request — 🥞 **60** for a Mariana Search

### API Reference

> **Note:** Full endpoint details, cURL example, and response schema live in the [Similar
> Channels API reference](/docs/api/search-similar-channel).

**Endpoint**: `POST /api/external/similar-channels/search` · **Quota Cost**: 🥞 20, or 🥞 60 for a Mariana Search — see [Rate Limits & Quota](/docs/api/rate-limits)

> **Warning:** **Authentication Required** — see [Authentication](/docs/api/authentication)
> for the required header format and how to get an API key.

## Configuration

### Parameters

| Parameter    | Type   | Required | Description                                                              |
| ------------ | ------ | -------- | ------------------------------------------------------------------------ |
| Channel ID   | string | Yes      | The unique YouTube channel identifier (e.g., `UC9XrHBgOxsNFEBXkLtEqCwA`) |
| Channel Type | string | No       | Filter by channel type (default: All)                                    |
| Level        | number | No       | Search depth `1`–`4`; `4` is Mariana Search (default: 1)                 |

### Channel Type Options

- **All**: Search across all channel types (default)
- **Short**: Filter for channels that primarily create short-form content

### Setup Steps

**Step 1: Add NexLev Node**

- Add the **NexLev** node to your workflow
- See [Quickstart Guide](/docs/n8n/quickstart) for installation instructions

**Step 2: Configure Resource**

- Under **Resource**, select **Similar Channel**

**Step 3: Select Operation**

- Under **Operation**, select **Search Similar Channels**

**Step 4: Authentication**

- Under **Credential to connect with**, select your **NexLev account**
- If not configured, create one using your [API Key](https://dashboard.nexlev.io/nexlev-api/create-api-key)

**Step 5: Enter Channel ID** ✅ Required

- In the **Channel ID** field, enter the YouTube channel ID you want to find similar channels for
- Channel IDs typically start with "UC" followed by 22 characters

**Step 6: Configure Optional Parameters**

- **Channel Type** (optional):
  - `All` - Search across all channel types (default)
  - `Short` - Filter for short-form content channels
- **Level** (optional): Search depth, `1`–`4` (default: 1)
  - `1`–`3` — the same search run progressively deeper. Higher levels reach
    more distant channels, so the closest matches sit at level 1
  - `4` — **Mariana Search**, the deepest search available. It returns the layer
    behind the direct competitors rather than more of them
  - ⚠️ A Mariana Search costs 🥞 **60** instead of 🥞 20 and can hold the node
    for several minutes — give the workflow enough time to wait

![Configure search similar channels operation](/images/documentation/search-similar-channel.png)

### Execution

Click **Execute step** to retrieve a list of similar channels ranked by similarity score.

### Response

> **Tip:** Full response schema and error codes: [Similar Channels — API Reference
> →](/docs/api/search-similar-channel#search-similar-channels)

## Use Cases

Leverage similar channel discovery in your workflows for:

- **Competitor Analysis**: Identify direct competitors and channels operating in the same niche
- **Collaboration Opportunities**: Find channels with similar audiences for cross-promotion and partnerships
- **Niche Research**: Discover the full landscape of channels within a specific niche or category
- **Influencer Marketing**: Build lists of relevant influencers for brand partnerships and sponsorships
- **Market Intelligence**: Understand the competitive environment and identify market gaps
- **Content Strategy**: Study successful similar channels to inform your content planning
- **Audience Building**: Find channels whose audiences might be interested in your content
- **Network Mapping**: Create visualizations of channel relationships and communities
- **Trend Spotting**: Identify emerging channels and trends within your niche
- **Outreach Campaigns**: Build targeted lists of channels for business development and partnerships

## Best Practices

### Performance Optimization

- **Filter by similarity score**: Focus on channels with similarity scores above 60 for best matches
- **Use Channel Type filters**: Narrow results by content format for more relevant matches
- **Cache results**: Similar channel relationships change slowly, consider caching for 7 days
- **Monitor quota usage**: Each request costs 🥞 **20 quota**, or 🥞 **60** for a Mariana Search — cache results and batch wisely to stay within your plan

### Common Mistakes to Avoid

❌ **Don't**: Rely solely on similarity scores without checking channel metrics
✅ **Do**: Combine similarity data with subscriber count and engagement metrics

❌ **Don't**: Use Level > 1 for initial discovery
✅ **Do**: Start with Level 1 for most relevant results, only increase for broader exploration

❌ **Don't**: Ignore the hasShorts field when planning content strategy
✅ **Do**: Consider content format preferences when identifying collaboration opportunities

## Workflow Examples

These examples show how to implement common use cases in n8n. Each workflow builds on the previous concepts, starting with simple queries and progressing to advanced implementations.

### Example 1: Basic Similar Channel Search

**Difficulty**: Beginner | **Time**: 5 minutes | **Use Case**: Channel discovery

1. Add a [Manual Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.manualworkflowtrigger/) or [Schedule Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger/) node
2. Add the **NexLev** node and configure it for **Search Similar Channels** operation
3. Add a [Code](https://docs.n8n.io/code-examples/) node to filter channels by similarity score (e.g., score > 60)
4. Add an output node (e.g., [Google Sheets](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.googlesheets/), **Airtable**, [Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/))

**Next Steps**: Once you have similar channels, try analyzing their content strategies.

---

### Competitor Monitoring Dashboard

1. Add a [Schedule Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger/) node (e.g., weekly)
2. Add the **NexLev** node to search for similar channels
3. Add a **Loop** node to process each similar channel
4. Add another **NexLev** node inside the loop to get channel analytics for each result
5. Add a [Code](https://docs.n8n.io/code-examples/) node to aggregate and analyze competitor data
6. Add a [Google Sheets](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.googlesheets/) or **Notion** node to update a competitor tracking dashboard

### Collaboration Opportunity Finder

1. Add a [Manual Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.manualworkflowtrigger/) node with your channel ID
2. Add the **NexLev** node to find similar channels
3. Add a **Filter** node to select channels within a specific subscriber range (e.g., 50K-200K)
4. Add another **Filter** node to check similarity score (e.g., > 65)
5. Add a [Code](https://docs.n8n.io/code-examples/) node to format contact information
6. Add a [Google Sheets](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.googlesheets/) or **Airtable** node to save potential collaboration partners

### Multi-Level Network Analysis

1. Add a [Manual Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.manualworkflowtrigger/) node with a seed channel ID
2. Add the **NexLev** node with Level set to 1
3. Add a [Code](https://docs.n8n.io/code-examples/) node to extract channel IDs from results
4. Add a **Loop** node to process each similar channel
5. Add another **NexLev** node inside the loop with Level set to 2
6. Add a [Code](https://docs.n8n.io/code-examples/) node to build a network graph data structure
7. Add output nodes to save or visualize the network data

### Channel Type Filtering Workflow

1. Add a [Manual Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.manualworkflowtrigger/) node
2. Add the **NexLev** node:
   - Operation: **Search Similar Channels**
   - Channel Type: **Short** (to find channels that focus on short-form content)
3. Add a [Code](https://docs.n8n.io/code-examples/) node to analyze short-form content strategies
4. Export results to **Notion** or **Airtable**

## Related Resources

- [Quickstart Guide](/docs/n8n/quickstart) - Learn how to set up NexLev with n8n
- [Analyze Channel Niche](/docs/n8n/analyze-channel-niche) - Get comprehensive niche analysis for channels
- [Channel Analytics](/docs/n8n/channel-analytics) - Get detailed performance metrics for channels
- [Channel Content](/docs/n8n/channel-content) - Retrieve channel information and video lists
- [Similar Videos](/docs/n8n/similar-videos) - Find videos similar to a target video

## Support

If you encounter issues or have questions about the Search Similar Channels API, please contact our support team at <contact@nexlev.io> or refer to our troubleshooting guide.

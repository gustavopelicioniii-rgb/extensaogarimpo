# NexLev MCP

> Your NexLev MCP limits are lower than expected, or every tool stopped at once. See which quota tier and weekly budget your plan maps to, and how to get calls working again.

Section: Troubleshooting  
Canonical page: /docs/troubleshooting/mcp

---

If NexLev MCP says you're on the Free plan even though you've paid, start with [NexLev MCP Shows the Free Plan](/docs/troubleshooting/account-access/mcp-shows-free-plan).

## Quota is lower than expected

**You see:** your NexLev MCP limits are lower than you expected for your plan.

**Why:** each plan maps to one of three MCP quota tiers. Only an active or trialing subscription counts.

| Your plan                     | MCP quota tier |
| ----------------------------- | -------------- |
| Pro                           | `pro`          |
| Premium or Lite               | `lite`         |
| Niche Finder Lifetime         | `lite`         |
| n8n Pro only, or no paid plan | `free`         |

Premium uses the same `lite` limits as Lite, and the n8n Pro package on its own gets the `free` MCP tier.

The weekly budget follows its own mapping. Niche Finder Lifetime gets `lite` per-tool limits but the Free weekly budget of 50 calls, with a hard cap. See [Weekly limit reached](#weekly-limit-reached).

**Fix:** check the per-tool limits for your tier under [Rate Limits](/docs/mcp/quickstart#rate-limits) in the MCP Quickstart. If you're on Pro but getting `lite` or `free` limits, you're probably connected with a different account. See [NexLev MCP Shows the Free Plan](/docs/troubleshooting/account-access/mcp-shows-free-plan).

## Weekly limit reached

**You see:** every NexLev MCP tool stops working at once, even tools you haven't used today. The **Usage & Quotas** page of the [NexLev MCP dashboard](https://dashboard.nexlev.io/nexlev-mcp/dashboard/usage) shows **Weekly limit reached**.

**Why:** on top of each tool's daily limit, your account has a weekly budget of calls across all tools combined. Once it's used up, calls are blocked until your 7-day window resets.

| Your plan                                                    | Weekly budget | Past the budget                       |
| ------------------------------------------------------------ | ------------- | ------------------------------------- |
| Pro                                                          | 2,000 calls   | Usage credits, if pay-as-you-go is on |
| Premium or Lite                                              | 600 calls     | Usage credits, if pay-as-you-go is on |
| Free, n8n Pro only, YouTube Course, or Niche Finder Lifetime | 50 calls      | Hard cap: blocked until the reset     |

Your window starts with your first call and lasts 7 days. It doesn't reset on a fixed day of the week, so it won't line up with anyone else's.

**Fix:**

- **Wait for the reset.** The Usage & Quotas page shows when your window ends.
- **On Lite, Premium, or Pro:** turn on pay-as-you-go in your [account's credit settings](https://dashboard.nexlev.io/account-settings?tab=credits). Calls past the budget then keep working and are billed from your usage credits. If pay-as-you-go is already on and calls are still blocked, your balance is too low to cover the next call. Top up your credits.
- **On Free:** [upgrade your plan](https://dashboard.nexlev.io/?required_nexlev_lite_pro_access=true) for a higher weekly budget.
- **Paid, but capped at 50 calls?** You're probably connected with a different account. See [NexLev MCP Shows the Free Plan](/docs/troubleshooting/account-access/mcp-shows-free-plan).

Only one tool blocked, while the others still work? That's the tool's daily limit, not the weekly budget. Daily limits reset at 00:00 UTC. See [Rate Limits](/docs/mcp/quickstart#rate-limits).

## Still stuck?

Email <contact@nexlev.io> with your sign-in email, the email on your Stripe receipt, and a screenshot of what's locked.

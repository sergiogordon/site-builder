# CrewLanding: photos in, a rendering and a priced estimate back in five minutes

A Vercel take-home build, based on work I do today: running the website and lead generation for a landscaping business in Godley, Texas.

**The problem.** A homeowner fills in a quote form at 9 p.m. The lead sits in an inbox. A real quote needs a site visit, measurements and the supply yard's price list, so it goes out days later, after the homeowner has heard from someone else.

**What this does.** The homeowner sends a few photos. One durable workflow run then:

1. saves the lead and starts syncing it to the agency's CRM (retrying if the CRM is down),
2. has a vision model read the photos and scope the job against the owner's cost sheet,
3. has an image model redraw the homeowner's own photo with the work done (landscaping),
4. prices every line **in code** from the owner's cost sheet. The model never sees or writes a price,
5. sends the estimate, then waits for the owner to call back and nudges them if they don't.

It is multi-tenant: one Vercel app serves every client business, each with its own site, theme, cost sheet and leads. A new client's site is drafted from five answers and streamed into a live preview.

All businesses, people, prices and leads in the demo are made up.

**Docs:** [Walkthrough: architecture, code map, decisions](docs/WALKTHROUGH.md) · [Product feedback](docs/PRODUCT-FEEDBACK.md) · [CRM mock](crm-mock/README.md)

## Live URLs

- Presentation (customer-facing): https://sites.sergiogordon.us
- Demo landscaper: https://brazos-valley.sites.sergiogordon.us
- Agency dashboard: https://app.sites.sergiogordon.us/sign-in. Click **Start a sandbox**; no passcode needed.

## Try it in five minutes

1. **Be the homeowner.** On the demo landscaper's site, pick a service, tap **Use sample photos** (or add your own), and send. Or open **Design ideas**, choose a direction and send a design brief with the reference included. The next page shows the workflow's progress live, then the estimate: a before/after slider and an itemized price.
2. **Break the CRM.** Start a sandbox, create a site from an example brief, publish it, and open **Leads**. Click **Start outage drill**, then request an estimate on your site. The CRM lane shows `HTTP 503` attempts and a retry countdown while the customer lane still reaches "Estimate sent". When the 45-second drill ends, the lead lands in the CRM once.
3. **Change a price.** Open **Cost sheet**, change the crew rate or a unit cost, save, and request another estimate.

The drill only affects the signed-in workspace's own leads, so it is safe to run while others use the demo.

## The three Vercel products this is built on

| Product | The job it does here | Where |
| --- | --- | --- |
| **Workflow** | One durable run per lead. Recorded steps, per-step retries, a durable sleep for the callback window, and a hook that "Mark contacted" resumes. | `workflows/quote-follow-up.ts` |
| **AI SDK + AI Gateway** | Vision model returns Zod-typed scope JSON; an image model edits the customer's photo; `streamText` + `useObject` stream a site draft. Gateway gives fallback models and per-tenant tags. | `lib/estimate/ai.ts`, `app/api/draft/route.ts` |
| **Next.js 16 multi-tenant + Cache Components** | One app, a site per business. `use cache` + `cacheTag('tenant:<id>')`; Publish calls `updateTag` so only that business refreshes. | `proxy.ts`, `lib/site-data.ts`, `lib/actions.ts` |

Supporting: Neon Postgres (Marketplace), Blob (photos and renderings), BotID and a Firewall rate limit on the public endpoints, Global Config for hostname lookups, and Vercel OIDC so the external CRM verifies the app without a shared secret.

## What is real and what is sample

- **Real:** the hosted app, the workflow runs, the model calls through AI Gateway, the pricing engine and editable cost sheet, and the network hop to a CRM hosted on Cloudflare Workers.
- **Sample:** every business, price and person. The public form substitutes a sample contact on the server, so no real details are stored and no email is sent (`lib/demo.ts`). If no model is reachable, the estimate uses a labeled template scope and skips the rendering.
- **Sample photos:** the landscaping samples are a real house, so every "after" is drawn live: "1950s Ranch-style House California" by Mcheath at English Wikipedia, public domain, via [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:1950s_Ranch-style_House_California.jpg). The hero slider on the landing page and storefront shows that house next to a rendering the live pipeline drew from it. The design studio uses bundled illustrative references, not live renderings of the visitor’s property.

## Run it locally

Requirements: Node 22+, pnpm.

```bash
pnpm install
```

```bash
cp .env.example .env.local
```

```bash
pnpm dev
```

With no `DATABASE_URL` the app uses embedded PGlite in `.pglite/` and seeds the two demo businesses. Without `AI_GATEWAY_API_KEY` the estimate and site draft use their labeled template fallbacks. To exercise CRM retries locally, set `CRM_URL=http://localhost:3000/api/dev-crm` and `CRM_DEV_INSECURE=1` (an in-app stand-in that only exists outside production).

- Presentation: http://localhost:3000
- Demo sites: http://localhost:3000/s/brazos-valley and http://localhost:3000/s/cedar-creek
- Dashboard: http://localhost:3000/sign-in (sandbox, or passcode `demo` for the demo agency)

## Repo layout

```
workflows/quote-follow-up.ts   the durable run for every lead
lib/estimate/                  pricing engine, cost sheets, model calls, media storage
lib/trades.ts                  what each trade asks for and how it is themed
app/api/quote/                 public intake: BotID, validation, photo upload, start workflow
app/e/[token]/                 the customer's live estimate page
app/s/[site]/                  published tenant sites (cached per tenant)
app/dashboard/                 agency dashboard: sites, live leads, cost sheet, editor
app/api/draft/                 streamed site drafting
components/site/               the storefront, themed per trade
components/ui/                 shadcn/ui components
proxy.ts                       host -> tenant routing
crm-mock/                      the external CRM (Cloudflare Worker)
```

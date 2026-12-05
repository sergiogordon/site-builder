# Walkthrough

How LocalSiteKit is put together, where things live, and why. The customer-facing version of this story is the presentation page at the app's root (`app/page.tsx`).

## 1. Customer, problem, current stack

**Customer:** a landscaping business in Godley, Texas, and the small agency (me) that runs its website and lead generation. The same agency model covers other local trades, which is why the platform is multi-tenant.

**Today:** a page-builder site per client, a contact form that emails an inbox, ads pointing at the form, and estimates built by hand: visit the property, measure, price against the supply yard's list, type it up.

**What it costs:**

- The first real reply to a lead takes days. Whoever answers first usually wins the job.
- A site visit is spent before anyone knows whether the homeowner is serious.
- Leads that arrive in the evening wait until someone checks the inbox.
- Every new client site is another stack to set up and log into.

**Boundary:**

- **Replace:** per-client page builders and the inbox-only lead process, with one multi-tenant Vercel app.
- **Connect:** the agency's CRM (system of record for leads), and the supplier's price list as a per-business cost sheet.
- **Stays outside:** the site visit and the fixed final price, the CRM itself, registrars and DNS, Google Business Profile and ads.

## 2. Architecture

```mermaid
flowchart LR
  H[Homeowner] -->|photos + note| S[Tenant site]
  S -->|resized in browser, BotID| U[/api/quote/upload/]
  U --> B[(Blob)]
  S -->|fetch + BotID| Q[/api/quote/]
  Q -->|lead saved first| DB[(Neon Postgres)]
  Q -->|start| W[Workflow: one run per lead]
  W -->|vision: typed scope| G[AI Gateway]
  W -->|image edit: concept| G
  W -->|price in code| CS[Cost sheet rows]
  W -->|estimate ready| E[/e/token estimate page/]
  W -->|OIDC + Idempotency-Key, retries| CRM[CRM on Cloudflare Workers]
  W -->|sleep, hook, nudge| O[Owner]
  A[Agency] --> D[Dashboard]
  D -->|five answers, streamed| G
  D -->|Publish: updateTag tenant:id| S
  D -->|Mark contacted: resumeHook| W
  V[Visitor] -->|host| P[proxy.ts] -->|rewrite /s/id| S
```

### The lead run (`workflows/quote-follow-up.ts`)

`app/api/quote/route.ts` checks BotID, validates, saves the lead and attaches its photos, then calls `start(quoteFollowUp, [id])`. If the workflow can't start, the lead is still in the dashboard.

The run:

1. **CRM sync starts and is not awaited.** `pushLeadToCrm()` (`lib/crm.ts`) sends the lead with the quote id as `Idempotency-Key`. 5xx and 429 become `RetryableError` with backoff, honouring `Retry-After`. Because it runs alongside the rest, a CRM outage never delays the customer's estimate.
2. **Notify the owner.** One outbox row per `(quote, kind)`, so a retried step can't notify twice.
3. **Scope from photos.** `readAndScope()` (`lib/estimate/ai.ts`) sends up to three photos to a vision model with the owner's cost sheet (SKU, item, unit, no prices). `Output.object` with a Zod schema whose `sku` field is an enum of that sheet's SKUs. The result is what the model sees, a plan, line items with quantities and a reason for each, and assumptions.
4. **Draw the concept** (landscaping). `renderConcept()` hands the customer's own photo and the scope to an image model that edits it in place. One step per photo, in parallel. A rendering that fails is skipped; it never blocks the estimate.
5. **Price from the cost sheet.** `priceScope()` (`lib/estimate/pricing.ts`) is a pure function: `materials = qty × unit cost × (1 + markup)`, `labor = qty × minutes per unit ÷ 60 × crew rate`. Unknown SKUs are dropped, quantities are capped, and the customer sees a range.
6. **Send.** The estimate page (`/e/<token>`) flips from live progress to the estimate; with real contacts enabled it is also emailed.
7. **Wait** for whichever comes first: the owner pressing **Mark contacted** (`resumeHook`) or the follow-up window (`sleep`). If the window passes, mark overdue, nudge the owner once, wait again, then close as stale.

Every step writes a `lead_events` row. The Leads tab (`components/dashboard/leads-live.tsx`) renders those rows as three lanes: customer, CRM, follow-up.

### The outage drill

A reviewer can make the CRM fail for their own workspace only. `startCrmDrill` sets a 45-second flag on the org; while it is set, `pushLeadToCrm` adds `X-Simulate-Outage: 1` and the external CRM answers `503` with `Retry-After`. The failure comes from the external system over the network, so the retries are real, and nobody else's leads are touched.

### Onboarding (`app/api/draft/route.ts`)

`beginSite` creates the business, then `/api/draft` calls `streamText` with `Output.object({ schema: SiteContentSchema })` and the browser renders the partial object with `useObject` as fields arrive. On finish the server validates the JSON with the same schema and saves the draft; anything invalid, or a model error, becomes the template draft. `finishSite` guarantees a draft exists before the editor opens.

### Tenant sites and publishing

`proxy.ts` strips inbound `x-tenant-*` headers, classifies the host (`lib/hosts.ts`), resolves the tenant (Global Config, then Postgres) and rewrites to `/s/<tenantId>`. `getPublishedSite()` is a `"use cache"` function tagged `tenant:<id>`. Publish calls `updateTag()` for that tenant only; the footer's "rendered" timestamp shows which sites refreshed.

One component tree renders every storefront (`components/site/storefront.tsx`). The trade selects a theme through `[data-theme]` CSS variables in `app/globals.css` and a hero layout. The model writes copy, never layout.

### The external system

`crm-mock/worker.js` runs on Cloudflare Workers with KV. It verifies the caller's Vercel OIDC token against Vercel's JWKS (issuer, audience, expiry, `project_id`), so there is no shared secret to store or rotate.

## 3. Data model (`lib/schema.ts`)

- `tenants`: business facts, org, follow-up window, crew rate, markup, supplier name, and `featured` (the lead whose photo and rendering fill the hero slider, set with **Feature on site** in the dashboard)
- `site_versions`: content JSON, status (draft, published, archived), source (ai, template, manual, seed)
- `cost_items`: per tenant: sku, name, category, unit, unit cost, labor minutes
- `quote_requests`: contact, service, message, status, CRM status, estimate status, public token, workflow run id
- `media`: photos and renderings (Blob URL, or bytes in Postgres for local dev)
- `estimates`: the model's draft scope, the computed pricing, which models ran
- `lead_events`: the per-lead timeline
- `outbox`: notifications, unique per quote and kind
- `ai_generations`, `bot_blocks`, `domains`, `org_flags` (the drill)

Postgres is the source of truth. The schema is applied idempotently on first query, and new columns are added with `add column if not exists`.

## 4. Decisions and tradeoffs

- **The model never prices.** It chooses from the owner's SKUs; code does the arithmetic. An owner can defend every dollar, and changing a supplier price changes the next estimate without touching a prompt.
- **A range, not a fixed price.** Photos hide soil, slope and access. The estimate is a first pass that earns the site visit.
- **Workflow instead of a queue plus cron.** Durable sleep, per-step retries and resume-on-hook without a hand-built state machine. Each AI step is its own step so a failed rendering never re-runs (or re-bills) the vision call.
- **CRM sync is concurrent, not sequential.** The customer's experience must not depend on a third-party system being up.
- **GPT Image 2.6 for renderings, Gemini behind it.** GPT Image edits the customer's own photo through `generateImage` with the photo as the reference image. The Gemini image models follow in the chain because they are served under zero data retention; a team that requires ZDR (or pins inference to one region) can only reach them, which is how this project ran until ZDR was turned off.
- **Photos are resized in the browser; videos become three still frames.** Small uploads on a weak signal, small model input, and video never leaves the device.
- **One shared app, not a project per client.** Clients differ in content, theme and cost sheet, not code.
- **Routing identifies, it doesn't authorize.** Every dashboard read and write takes the org from the signed session (`tenantForSession`).
- **OIDC to the CRM instead of an API key.** Short-lived, minted per deployment, names this project.
- **Sample contact in the public demo.** The server substitutes it (`lib/demo.ts`), so a public form never stores a stranger's details or sends email. `DEMO_REAL_CONTACT=true` turns on real contacts for a private rehearsal.
- **Demo sign-in instead of an identity provider.** The session boundary is one module (`lib/auth.ts`).

## 5. Rollout plan

1. **Preview:** every branch gets a Preview Deployment; validate with the two demo businesses.
2. **Shadow:** run the new form beside the current site. Estimates go to the owner only, who grades scope and price.
3. **Canary:** send estimates to real customers for one service, with a price cap above which the estimate is held for the owner.
4. **Cut over:** point the domain at Vercel; add further clients in batches.
5. **Roll back:** repoint DNS. Leads were written to the CRM throughout.

## 6. Success measures

- **Business:** median lead-to-estimate under five minutes; every lead reconciled to a CRM receipt; callback inside the follow-up window; estimate-to-site-visit rate.
- **Technical:** estimate still sent during a CRM outage; exactly one CRM record per lead after retries; publish refreshes one tenant only; AI cost per tenant visible in Gateway tags.

The presentation page labels its dollar figure as a scenario and its targets as targets.

## 7. Limitations and risks

- Estimates are first-pass ranges from photos; quantities are a model's judgment. There is no owner-approval hold for large jobs yet (planned for the canary).
- Renderings are concepts, not plans, and image models can change things they were told to leave alone.
- Photos are stored at unguessable public Blob URLs. A production build should use private storage with signed URLs and a retention policy.
- The estimate page is protected only by its unguessable token.
- The cost sheet is edited by hand; there is no supplier price feed.
- Demo sign-in, not an identity provider. No billing. No per-tenant analytics.
- New sites are served by path (`/s/<slug>`); only the two demo businesses have subdomains (no wildcard certificate).
- The CRM is a stand-in; field mapping for a specific CRM is not built. The Workers KV write is not transactional under simultaneous deliveries.
- Until the updated `crm-mock/worker.js` is deployed, drilled attempts are failed inside the app and labeled as simulated.

## 8. Tooling and how AI output was validated

- Built with AI coding agents (Claude Code, and Codex for an earlier design pass), checked against the installed Next.js 16.5, AI SDK 7 and Workflow docs in `node_modules`.
- Every model response is parsed with a Zod schema; the scope schema's SKU field is an enum of the tenant's own cost sheet, so the model cannot return an item that doesn't exist.
- Pricing is deterministic code with no model in the loop.
- `AI_FORCE_FALLBACK=1` exercises the template paths; the local CRM stand-in exercises retries and the drill.
- Verified locally in a browser: quote with sample photos to estimate, the outage drill (four 503s, then one CRM record), streamed onboarding to publish, cost sheet edit.

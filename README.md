# CrewLanding

**From a yard photo to a first estimate.** CrewLanding gives landscaping crews a branded site where homeowners can describe a project, get an itemized estimate, and see a concept based on their photo. The model proposes the scope. Code applies the crew’s rates. The crew confirms the final price on site.

Built for the Vercel Solutions Architect take-home, inspired by a conversation with a landscaping owner in Godley, Texas who wanted to take on more jobs without spending more evenings writing estimates.

**[Try the live landscaping demo](https://brazos-valley.crewlanding.sergiogordon.us/#eve)** · **[View the presentation deck](https://crewlanding.sergiogordon.us/deck)**

## Try the demo

1. Open **Design with Eve** and select a sample yard or upload a photo.
2. Ask for “black mulch, roses and a low stone border.” Eve updates the scope and code calculates the price range. Ask to see the design on your photo.
3. Change the design to recalculate the estimate. Use **Edit image** for a visual revision that leaves pricing alone.
4. Ask for a quote and approve it. Open the estimate to see the priced lines and concept. The crew confirms the final scope on site.

Prefer a form? The [guided planner](https://brazos-valley.crewlanding.sergiogordon.us/#quote) collects services, photos and a brief. Both paths use the [same submission service](lib/quote-submit.ts) and [workflow](workflows/quote-follow-up.ts). The planner remains available when Eve is offline.

## How it works

| Layer | What it does |
| --- | --- |
| Next.js on Vercel | Serves the Brazos Valley storefront, quote form, and live estimate page where homeowners can compare and revise renderings. |
| Vercel Eve | The design workspace uses three [tools](agent/tools) to update a design, render it and submit an approved quote. The guided planner only collects a brief. |
| Vercel Workflow | Runs the estimate in durable steps so a homeowner can follow progress without keeping the form open. |
| AI SDK and AI Gateway | Help scope work from photos and text and produce concept renderings. A deterministic pricing engine uses the crew’s cost sheet. |
| Vercel Blob and Neon Postgres | Blob stores photos and renderings. Postgres holds leads, estimates, and revision history. |
| BotID | Helps protect the public quote form from automated submissions. |

The assessment shows one crew. Edge Config supports storefront routing for additional crews; see the [architecture walkthrough](docs/WALKTHROUGH.md).

See the [designer concierge](docs/CONCIERGE.md) and the [architecture walkthrough](docs/WALKTHROUGH.md).

## Run locally

Use Node.js 24 and pnpm.

```bash
git clone https://github.com/sergiogordon/crewlanding.git
cd crewlanding
pnpm install
cp .env.example .env.local
EVE_DISABLED=1 AI_FORCE_FALLBACK=1 pnpm dev
```

Open [the local landscaping demo](http://localhost:3000/s/brazos-valley). The default local database is embedded PGlite. The command above uses labeled template fallbacks so you can explore without Gateway credentials. See [`.env.example`](.env.example) for live integrations. Run `pnpm typecheck`, `pnpm test`, and `node --test tests/*.test.mjs` for local checks. With Eve disabled, use the guided planner. Live chat requires the configured agent and Gateway.

## Demo boundaries

- The hosted workflow, pricing engine, and image generation are real. The demo business, contact records, and prices are examples. The public demo does not send customer email.
- Renderings are concepts, not construction plans. The crew confirms scope and final pricing on site.
- The pilot targets a first estimate in under five minutes and a human callback in under one hour after the estimate. These are targets, not measured results or guarantees. Holding high-value estimates for owner approval is a proposed rollout control, not a live demo feature.
- Bundled sample-house image: [“1950s Ranch-style House California” by Mcheath](https://commons.wikimedia.org/wiki/File:1950s_Ranch-style_House_California.jpg), public domain.

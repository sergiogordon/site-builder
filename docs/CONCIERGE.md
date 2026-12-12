# Designing with Eve

**Design with Eve** opens the [workspace](../components/eve/eve-popup.tsx) at `#eve`. The [session hook](../components/eve/use-yard-session.ts) connects the visitor’s uploaded or sample photo to the conversation. [Conversation cards](../components/eve/eve-messages.tsx) show the live range, concept and approval request.

- [Update design](../agent/tools/update_design.ts) changes scope. Pricing comes from code.
- [Render concept](../agent/tools/render_concept.ts) draws the selected design. The homeowner can retry an unavailable drawing or continue with the price alone.
- [Submit quote](../agent/tools/submit_quote.ts) requires approval. The [submission service](../lib/quote-submit.ts) saves the lead before starting durable work.

## Guided planner fallback

The planner at `#quote` has separate state. Closing Eve leaves the conversation in memory on the current page. The homeowner can reopen it with **Design with Eve**.

The Brazos Valley Landscape Project Planner uses a single **Services → Photos → Design** flow. Visitors can upload a photo or pick a fictional example yard, then use the guided answers or chat in their own words.

- [Vercel Eve](https://github.com/vercel/eve) asks relevant follow-up questions and uses the typed `update_project_brief` tool to summarize design choices. The visitor’s own words remain part of the internal brief. In this form, Eve only gathers the brief. The planner collects the tool’s brief and sends it as the project note only when the homeowner submits. See the [planner](../components/quote/planner-concierge.tsx) and [quote form](../components/quote/quote-intake.tsx).
- The browser gets a [short-lived BotID-checked token](../app/api/concierge/token/route.ts). The [Eve channel](../agent/channels/eve.ts) also accepts Vercel OIDC for service-to-service calls; the browser planner uses the short-lived token. Eve sees the conversation, selected services and photo count, not the photo bytes or contact fields. The planner can still gather answers and ask bounded follow-ups if Eve is unavailable.
- After the homeowner submits, the quote is saved and [Vercel Workflow](../workflows/quote-follow-up.ts) scopes the job from the note and photos, prices each line from the crew’s cost sheet, then renders the concept. The [estimate page](../components/estimate/estimate-live.tsx) polls for updates and can show the price while the concept is still rendering. [Visual revisions](../app/api/estimate/%5Btoken%5D/revisions/route.ts) edit the selected concept, keep earlier versions, and leave the itemized estimate unchanged.
- `EVE_DISABLED=1 AI_FORCE_FALLBACK=1 pnpm dev` is the local no-credentials test path. Live generation requires AI Gateway access.

The demo never sends customer email or schedules an actual site visit.

// WALKTHROUGH: Eve's only action with consequences. Sends the session's design (and photos) to the
// business as a real quote request through the app (POST /api/eve/actions -> lib/quote-submit.ts):
// lead saved, durable workflow started, estimate link returned.
// It waits for the homeowner to approve. The same design, photos and note give the same quote back.
import { defineDynamic, defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { describeDesign, money, priceDesign } from "../../lib/concierge/design";
import { PHOTO_ID, callApp, popupActionClaims, popupDesign, popupTenant } from "../lib/popup";

type Submitted = { ok: true; estimateUrl: string; duplicate: boolean; photos: number; photoIds: string[]; designKey: string } | { ok: false; error: string };

const schema = z.object({
  photoIds: z.array(z.string().regex(PHOTO_ID).max(60)).max(4).optional().describe("The homeowner's uploaded photo ids from the page context, first one is redrawn"),
  note: z.string().trim().max(300).optional().describe("Anything the homeowner wants the crew to know, in their words"),
  name: z.string().trim().max(80).optional().describe("The homeowner's name, only if they gave it in this chat"),
  email: z.string().trim().max(120).optional().describe("The homeowner's email, only if they gave it in this chat"),
  phone: z.string().trim().max(24).optional().describe("The homeowner's phone number, only if they gave it in this chat"),
  address: z.string().trim().max(160).optional().describe("The property address, only if they gave it in this chat"),
});

export default defineDynamic((ctx) => popupTenant(ctx.session.auth.current) ? defineTool({
  description: "Send the current design to the business as an official estimate request. The homeowner must approve. Pass any name, email, phone or address the homeowner gave in chat so the crew can reach them. Returns a link to their estimate page.",
  label: { start: () => "Sending your estimate request" },
  inputSchema: schema,
  approval: {
    request: always(),
    prompt: () => {
      try {
        const p = priceDesign(popupDesign.get());
        return `Send this design to the crew for an official estimate (currently ${money(p.low)} to ${money(p.high)})?`;
      } catch {
        return "Send this design to the crew for an official estimate?";
      }
    },
  },
  async execute({ photoIds = [], note, name, email, phone, address }, toolCtx) {
    const claims = popupActionClaims(toolCtx.session.auth.current, toolCtx.session.id);
    const design = popupDesign.get();
    const ids = [...new Set(photoIds)];
    const r = await callApp<Submitted>("submit", { photoIds: ids, note, design, name, email, phone, address }, claims, toolCtx.abortSignal);
    if (!r.ok) return { ok: false as const, error: r.error };
    const p = priceDesign(design);
    return {
      ok: true as const, estimateUrl: r.estimateUrl, duplicate: r.duplicate,
      photos: r.photos, photoIds: r.photoIds, designKey: r.designKey, design: describeDesign(design), estimate: { low: p.low, high: p.high },
      contactSaved: Boolean(name || email || phone || address),
    };
  },
  toModelOutput: (o) => ({
    type: "text",
    value: o.ok
      ? `${o.duplicate ? "This request was already sent. The estimate link is the same." : "Sent."} The "Sent to the crew" card in the chat now has an "Open my estimate" button.${o.contactSaved ? " The contact details they gave were saved with it." : ""} Range ${money(o.estimate.low)} to ${money(o.estimate.high)}, with ${o.photos} photo(s). The crew confirms the final price on a site visit.`
      : `Not sent: ${o.error}`,
  }),
}) : null);

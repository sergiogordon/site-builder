import { NextResponse } from "next/server";
import { z } from "zod";
import { one, query } from "@/lib/db";
import { authSecret } from "@/lib/secrets";
import { conciergeService, designBrief, parseDesign, renderSignature } from "@/lib/concierge/design";
import { eveDesignKey } from "@/lib/concierge/eve-design-key";
import { EVE_POPUP_TENANTS } from "@/lib/concierge/token";
import { eveQuoteKey, verifyEveActionToken } from "@/lib/eve-actions";
import { loadMediaBytes } from "@/lib/estimate/media";
import { renderDesignOnPhoto } from "@/lib/estimate/design-render";
import { signEveConcept } from "@/lib/estimate/eve-concept";
import { ContactSchema } from "@/lib/contact";
import { submitQuote } from "@/lib/quote-submit";
import { treatmentFor } from "@/lib/trades";

// WALKTHROUGH: where the Eve popup's actions run. The agent is its own service, so its
// render_concept and submit_quote tools call this route with a short-lived token signed with
// AUTH_SECRET (lib/eve-actions.ts). The token names the business; everything else is checked here.
// Same render cap path as /api/concierge/render (capFresh), same quote path as /api/quote.

// Worst case for a render: load the photo, the yard check, two 50 s image attempts, storing it.
export const maxDuration = 160;
const MAX_BODY_BYTES = 4096;
const PHOTO = z.string().regex(/^m_[a-z0-9]+$/).max(60);
const DESIGN = z.record(z.string().max(20), z.unknown()).refine((o) => Object.keys(o).length <= 12);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("render"), photoId: PHOTO, design: DESIGN }),
  z.object({
    action: z.literal("submit"), photoIds: z.array(PHOTO).max(4).default([]), note: z.string().trim().max(300).optional(),
    design: DESIGN,
    // Optional: only what the homeowner typed in chat. Checked field by field below.
    name: z.string().trim().max(80).optional(), phone: z.string().trim().max(24).optional(),
    email: z.string().trim().max(120).optional(), address: z.string().trim().max(160).optional(),
  }),
]);
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  let secret: string;
  try { secret = authSecret(); } catch { return json({ error: "Eve's actions are offline." }, 503); }
  const claims = bearer ? await verifyEveActionToken(bearer, secret) : null;
  if (!claims || !EVE_POPUP_TENANTS.includes(claims.tenant)) return json({ error: "Not allowed." }, 401);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return json({ error: "That request is too large." }, 413);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Please check the request." }, 400);
  const body = parsed.data;

  const tenant = await one<{ id: string; org_id: string; trade: string }>(
    "select t.id, t.org_id, t.trade from tenants t where t.id = $1 and exists (select 1 from site_versions v where v.tenant_id = t.id and v.status = 'published')",
    [claims.tenant],
  );
  if (!tenant || treatmentFor(tenant) !== "landscaping") return json({ error: "This business isn't accepting requests yet." }, 404);
  const design = parseDesign(body.design);
  if (!design) return json({ error: "Please check the design." }, 400);
  const designKey = eveDesignKey(design);

  if (body.action === "render") {
    const photo = await one<{ url: string }>(
      "select url from media where id = $1 and tenant_id = $2 and kind = 'photo' and eve_visitor = $3 and quote_id is null",
      [body.photoId, tenant.id, claims.visitor],
    );
    if (!photo) return json({ ok: true, status: "unavailable", reason: "I couldn't find that photo. Please upload it again." });
    const bytes = await loadMediaBytes(body.photoId).catch(() => null);
    if (!bytes) return json({ ok: true, status: "unavailable", reason: "I couldn't read that photo.", beforeUrl: photo.url });
    const r = await renderDesignOnPhoto({ photo: bytes, design, tenantId: tenant.id, orgId: tenant.org_id, capFresh: true }).catch(() => null);
    if (!r || r.status === "unavailable") return json({ ok: true, status: "unavailable", reason: r?.reason ?? "The drawing isn't available right now.", beforeUrl: photo.url });
    const editToken = await signEveConcept({ tenant: tenant.id, visitor: claims.visitor, photoId: body.photoId, mediaId: r.mediaId, designKey });
    return json({ ok: true, status: "ready", url: r.url, beforeUrl: photo.url, model: r.model, editToken, designKey });
  }

  const mediaIds = [...new Set(body.photoIds)];
  if (mediaIds.length) {
    const owned = await query<{ id: string }>(
      "select id from media where id = any($1::text[]) and tenant_id = $2 and kind = 'photo' and eve_visitor = $3 and quote_id is null",
      [mediaIds, tenant.id, claims.visitor],
    );
    if (owned.length !== mediaIds.length) return json({ error: "I couldn't find all of your photos. Please upload them again." }, 400);
  }
  // Contact details shared in chat are optional, but anything given has to be usable.
  const contact: { name?: string; phone?: string; email?: string; address?: string } = {};
  for (const field of ["name", "phone", "email", "address"] as const) {
    const value = body[field];
    if (!value) continue;
    const checked = ContactSchema.shape[field].safeParse(value);
    if (!checked.success) return json({ ok: false, error: `${checked.error.issues[0]?.message ?? `Please check the ${field}.`} Ask the homeowner to confirm it.` }, 400);
    contact[field] = checked.data;
  }
  const idempotencyKey = eveQuoteKey(claims.session, { design: renderSignature(design), photoIds: mediaIds, note: body.note, contact });
  const live = await one<{ content_json: { services?: { name: string }[] } }>(
    "select content_json from site_versions where tenant_id = $1 and status = 'published' order by published_at desc limit 1", [tenant.id]);
  const service = conciergeService(live?.content_json?.services?.map((s) => s.name) ?? []);
  const message = [designBrief(design), body.note ? `Homeowner note: ${body.note}` : ""].filter(Boolean).join("\n\n").slice(0, 800);
  const result = await submitQuote({
    tenantId: tenant.id, services: service ? [service] : undefined, message, mediaIds, design, ...contact,
    idempotencyKey, evePhotoVisitor: claims.visitor,
  });
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json({ ok: true, estimateUrl: `/e/${result.token}`, duplicate: Boolean(result.duplicate), photos: mediaIds.length, photoIds: mediaIds, designKey });
}

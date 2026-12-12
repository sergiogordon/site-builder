import { FatalError } from "workflow";
import { displayBusinessName } from "@/lib/business-name";

export async function scopeFromPhotos(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEventOnce } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const { costSheetFor } = await import("@/lib/estimate/cost-sheet");
  const { readAndScope } = await import("@/lib/estimate/ai");
  const { loadMediaBytes } = await import("@/lib/estimate/media");
  const { tradeProfile } = await import("@/lib/trades");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  await query("update quote_requests set estimate_status = 'working' where id = $1 and estimate_status = 'none'", [quoteId]);
  await logEventOnce(quoteId, "estimate_reading");

  const sheet = await costSheetFor(q.t);
  const profile = tradeProfile(sheet.treatment);
  const media = await query<{ id: string }>("select id from media where quote_id = $1 and kind = 'photo' order by sort, created_at limit 3", [quoteId]);

  // Reuse Eve’s approved design and sheet so the final price matches the chat.
  const { parseDesign, conciergeDraft, conciergeService, conciergeSheetSnapshot } = await import("@/lib/concierge/design");
  const design = parseDesign(typeof q.concierge_design === "string" ? JSON.parse(q.concierge_design) : q.concierge_design);
  if (design) {
    const { splitQuoteServices } = await import("@/lib/quote-services");
    const services = splitQuoteServices(q.service);
    const designService = conciergeService(services);
    const extras = services.filter((service) => service !== designService);
    const draft = conciergeDraft(design);
    if (extras.length) {
      draft.summary += " This estimate covers the concierge design only. The crew will review the other requested services separately.";
    }
    await query(
      `insert into estimates (quote_id, tenant_id, draft, source, model, ms, sheet) values ($1,$2,$3,'design',null,0,$4)
       on conflict (quote_id) do update set draft = excluded.draft, source = excluded.source, model = excluded.model, ms = excluded.ms, sheet = excluded.sheet, updated_at = now()`,
      [quoteId, q.t.id, JSON.stringify(draft), JSON.stringify(conciergeSheetSnapshot())],
    );
    await logEventOnce(quoteId, "estimate_scoped", `Built from the concierge design · ${draft.scope.length} line items`);
    return { renderPhotoIds: profile.visual ? media.slice(0, 2).map((m) => m.id) : [] };
  }

  const photos = (await Promise.all(media.map((m) => loadMediaBytes(m.id)))).filter((p) => p !== null);

  const r = await readAndScope({
    photos, service: q.service, message: q.message,
    business: displayBusinessName(q.t.business_name),
    profile, sheet: sheet.items, ctx: { orgId: q.t.org_id, tenantId: q.t.id },
  });
  // Snapshot the sheet the scope was built from. Pricing reads this snapshot,
  // so an owner editing the cost sheet mid-run can't drop scoped lines.
  const snapshot = { items: sheet.items, laborRate: sheet.laborRate, markupPct: sheet.markupPct, supplier: sheet.supplier };
  await query(
    `insert into estimates (quote_id, tenant_id, draft, source, model, ms, sheet) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (quote_id) do update set draft = excluded.draft, source = excluded.source, model = excluded.model, ms = excluded.ms, sheet = excluded.sheet, updated_at = now()`,
    [quoteId, q.t.id, JSON.stringify(r.draft), r.source, r.model, r.ms, JSON.stringify(snapshot)],
  );
  await logEventOnce(
    quoteId, "estimate_scoped",
    r.source === "ai"
      ? `${r.draft.scope.length} line items from ${photos.length} photo${photos.length === 1 ? "" : "s"} · ${r.model} via AI Gateway`
      : `Standard scope (template). ${r.reason ?? ""}`.trim(),
  );
  // Step results are recorded, so return ids, not image bytes.
  return { renderPhotoIds: profile.visual ? media.slice(0, 2).map((m) => m.id) : [] };
}

export async function priceFromCostSheet(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEventOnce } = await import("@/lib/leads");
  const { one, query } = await import("@/lib/db");
  const { costSheetFor } = await import("@/lib/estimate/cost-sheet");
  const { priceScope } = await import("@/lib/estimate/pricing");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  type Snapshot = Awaited<ReturnType<typeof costSheetFor>>;
  const est = await one<{ draft: { scope: { sku: string; qty: number; why?: string }[] } | string | null; sheet: Snapshot | string | null }>(
    "select draft, sheet from estimates where quote_id = $1", [quoteId]);
  const draft = typeof est?.draft === "string" ? JSON.parse(est.draft) : est?.draft;
  if (!draft) throw new FatalError(`No scope for ${quoteId}`);
  // Price from the snapshot the scope was built from (fall back to the live sheet for older rows).
  const sheet: Snapshot = (typeof est?.sheet === "string" ? JSON.parse(est.sheet) : est?.sheet) ?? (await costSheetFor(q.t));
  // Every dollar comes from the owner's sheet. The model only chose SKUs and quantities.
  const pricing = priceScope(draft.scope, sheet.items, sheet);
  // Never send a $0 estimate: with nothing priceable, fail the estimate and let the owner call.
  if (pricing.lines.length === 0 || pricing.subtotal <= 0) throw new FatalError(`Nothing priceable for ${quoteId}`);
  await query("update estimates set pricing = $2, updated_at = now() where quote_id = $1", [quoteId, JSON.stringify(pricing)]);
  await logEventOnce(quoteId, "estimate_priced", `${pricing.lines.length} lines · ${sheet.supplier} · $${Math.round(pricing.low).toLocaleString("en-US")} to $${Math.round(pricing.high).toLocaleString("en-US")}`);
}

export async function sendEstimate(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const { notifyOwner } = await import("@/lib/notify");
  const { siteUrl } = await import("@/lib/hosts");
  const { estimateEmailRecipient } = await import("@/lib/contact");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const base = siteUrl(q.t.slug).replace(/\/s\/[^/]+$/, "");
  const link = `${base.startsWith("http") ? base : ""}/e/${q.token}`;
  // The outbox row is unique per (quote, kind): a retried step cannot send a second estimate.
  const via = await notifyOwner({
    tenantId: q.tenant_id,
    quoteId,
    kind: "estimate",
    to: estimateEmailRecipient(q.tenant_id, q.email),
    subject: `Your estimate from ${displayBusinessName(q.t.business_name)}`,
    body: `Hi ${q.name.split(" ")[0] || "there"},\n\nThanks for your request. Your estimate is ready, with every line priced:\n${link}\n\nIt's a first estimate from what you sent. We'll confirm the final price when we see the job in person.`,
  });
  const rows = await query<{ created_at: string; estimate_sent_at: string }>(
    "update quote_requests set estimate_status = 'sent', estimate_sent_at = coalesce(estimate_sent_at, now()) where id = $1 returning created_at, estimate_sent_at",
    [quoteId],
  );
  if (via === "duplicate") return;
  const ms = rows[0] ? new Date(rows[0].estimate_sent_at).getTime() - new Date(rows[0].created_at).getTime() : 0;
  const s = Math.max(1, Math.round(ms / 1000));
  await logEvent(quoteId, "estimate_sent", `${s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`} after the request · ${via === "email" ? "by email" : "estimate page (link shown on screen)"}`);
}

export async function markEstimateFailed(quoteId: string) {
  "use step";
  const { logEventOnce } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const rows = await query("update quote_requests set estimate_status = 'failed' where id = $1 and estimate_status <> 'sent' returning id", [quoteId]);
  if (rows.length) await logEventOnce(quoteId, "estimate_failed", "The owner will call with an estimate");
}

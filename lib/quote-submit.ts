import { start } from "workflow/api";
import { query, one } from "@/lib/db";
import { logEvent, logEventOnce } from "@/lib/leads";
import { quoteContactSchema } from "@/lib/contact";
import { newEstimateToken } from "@/lib/tokens";
import { treatmentFor } from "@/lib/trades";
import { parseDesign } from "@/lib/concierge/design";
import { formatQuoteServices, orderedQuoteServices } from "@/lib/quote-services";
import { claimWorkflowStart, createQuoteOnce, quoteInitialized } from "@/lib/quote-idempotency";
import { hasImageModelPicker, type ImageModel } from "@/lib/estimate/image-models";
import { quoteFollowUp } from "@/workflows/quote-follow-up";

// WALKTHROUGH: the one way a quote is created. Two callers share it:
//   - POST /api/quote (the form), after BotID, honeypot and schema checks;
//   - Eve's submit_quote tool (agent/tools/submit_quote.ts), after the homeowner approves the call.
// Either way: save the lead first, attach its photos, then start the durable workflow.

export type QuoteInput = {
  tenantId: string;
  service?: string;
  services?: string[];
  message?: string;
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  mediaIds?: string[];
  evePhotoVisitor?: string;
  design?: unknown;
  imageModel?: ImageModel;
  idempotencyKey: string | null;
};

export type QuoteResult =
  | { ok: true; id: string; token: string; duplicate?: true }
  | { ok: false; status: number; error: string };

export async function submitQuote(q: QuoteInput): Promise<QuoteResult> {
  const tenant = await one<{ id: string; trade: string; business_name: string }>(
    "select t.id, t.trade, t.business_name from tenants t where t.id = $1 and exists (select 1 from site_versions v where v.tenant_id = t.id and v.status = 'published')",
    [q.tenantId],
  );
  if (!tenant) return { ok: false, status: 404, error: "This business isn't accepting requests yet." };

  // Only keep known published service labels, in the order shown in the form.
  const live = await one<{ content_json: { services?: { name: string }[] } }>(
    "select content_json from site_versions where tenant_id = $1 and status = 'published' order by published_at desc limit 1",
    [tenant.id],
  );
  const offered = live?.content_json?.services?.map((item) => item.name) ?? [];
  const requested = q.services ?? (q.service ? [q.service] : []);
  const allowed = orderedQuoteServices(requested, offered);
  const treatment = treatmentFor(tenant);
  if (q.services && allowed.length !== new Set(requested).size) {
    return { ok: false, status: 400, error: "A selected service is no longer offered. Refresh and try again." };
  }
  const service = formatQuoteServices(treatment === "landscaping" ? allowed : allowed.slice(0, 1)) || null;

  // Only the published demo tenant IDs accept blank or sample details.
  const checked = quoteContactSchema(tenant.id).safeParse({ name: q.name ?? "", phone: q.phone ?? "", email: q.email ?? "", address: q.address ?? "" });
  if (!checked.success) return { ok: false, status: 400, error: checked.error.issues[0]?.message ?? "Please check your contact details." };
  const contact = checked.data;

  // Concierge selections: clean them (bad fields fall back to defaults) and only keep
  // them for a landscaping site. The estimate is then priced from these, not re-guessed.
  const design = q.design && treatment === "landscaping" ? parseDesign(q.design) : null;

  if (q.imageModel && (!hasImageModelPicker(tenant.id) || treatment !== "landscaping" || !q.mediaIds?.length)) {
    return { ok: false, status: 400, error: "Image model selection is only available with a photo in the landscaping demo." };
  }

  // The estimate token is the
  // customer's unguessable link to /e/<token>. Design is stored as JSON so the workflow
  // can reprice from it later instead of trusting a number from the browser.
  // A repeat of the same submission (double-click, retry, back button) carries the same key
  // and gets the first quote back: no second quote, photo attach, workflow run or lead.
  const token = newEstimateToken();
  const saved = await createQuoteOnce({
    tenantId: tenant.id, name: contact.name, phone: contact.phone, email: contact.email || null, service, message: q.message || null,
    token, address: contact.address || null, design, imageModel: q.imageModel, idempotencyKey: q.idempotencyKey,
  });
  const id = saved.id;
  const reply: QuoteResult = { ok: true, id, token: saved.token, ...(saved.created ? {} : { duplicate: true as const }) };
  // A repeat of a finished submission changes nothing. A repeat of an unfinished one (the first
  // request hit an error after saving the quote, or is still running) falls through: every step
  // below is safe to run twice, and only the request that wins the claim starts the workflow.
  if (!saved.created && (await quoteInitialized(id))) return reply;
  if (q.mediaIds?.length && q.evePhotoVisitor) {
    // Make a quote-scoped copy of each photo record so a later design can reuse the upload.
    // Blob-backed records share the original URL. Local records carry their own bytes.
    await query(
      `insert into media (id, tenant_id, quote_id, kind, url, content_type, data, label, bytes, sort)
       select copies.id, source.tenant_id, $1, source.kind,
         case when source.data is null then source.url else '/api/media/' || copies.id end,
         source.content_type, source.data, source.label, source.bytes, chosen.position - 1
       from unnest($2::text[]) with ordinality as chosen(id, position)
       join media source on source.id = chosen.id
       cross join lateral (select 'm_' || md5($1 || ':' || source.id) as id) copies
       where source.tenant_id = $3 and source.eve_visitor = $4 and source.kind = 'photo' and source.quote_id is null
       on conflict (id) do nothing`,
      [id, q.mediaIds, tenant.id, q.evePhotoVisitor],
    );
    // The original stays reusable for later designs in this chat, but it is no longer an
    // abandoned upload, so the flood guard in the upload route should stop counting it.
    await query(
      `update media set submitted_at = coalesce(submitted_at, now())
       where id = any($1::text[]) and tenant_id = $2 and eve_visitor = $3 and kind = 'photo' and quote_id is null
         and exists (select 1 from media c where c.id = 'm_' || md5($4 || ':' || media.id) and c.quote_id = $4)`,
      [q.mediaIds, tenant.id, q.evePhotoVisitor, id],
    );
  } else if (q.mediaIds?.length) {
    await query(
      "update media set quote_id = $1 where id = any($2::text[]) and tenant_id = $3 and quote_id is null and kind = 'photo' and eve_visitor is null",
      [id, q.mediaIds, tenant.id],
    );
    // Keep the order the customer chose; the first photo is the one that gets redrawn.
    await Promise.all(q.mediaIds.map((mid, i) => query("update media set sort = $2 where id = $1 and quote_id = $3", [mid, i, id])));
  }
  const attached = await one<{ n: number }>("select count(*)::int as n from media where quote_id = $1 and kind = 'photo'", [id]);
  const photos = attached?.n ?? 0;
  await logEventOnce(id, "received", photos ? `${photos} photo${photos === 1 ? "" : "s"} attached` : undefined);

  // Saving first, starting second: the workflow does the slow and fallible work
  // (estimate, notification), so a failure there must never lose the lead.
  if (await claimWorkflowStart(id)) {
    try {
      const run = await start(quoteFollowUp, [id]);
      await query("update quote_requests set workflow_run_id = $1 where id = $2", [run.runId, id]);
    } catch (err) {
      // The lead is already saved; the owner can still act.
      // Mark the estimate failed so the customer's page stops waiting and says the owner will call.
      await query("update quote_requests set estimate_status = 'failed' where id = $1", [id]);
      await logEvent(id, "workflow_start_failed", err instanceof Error ? err.message.slice(0, 160) : undefined);
    }
  }
  return reply;
}

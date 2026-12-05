import { createHook, sleep, FatalError, RetryableError, getStepMetadata } from "workflow";
import { contactedToken } from "@/lib/tokens";

/**
 * One durable run per lead (Vercel Workflow). This is the product.
 *
 *   lead saved
 *    ├─ sync to the agency CRM ............ runs alongside everything else,
 *    │                                      retries with backoff if the CRM is down
 *    ├─ notify the owner
 *    ├─ instant estimate
 *    │    read the photos (vision)  ->  draw concepts of the customer's own yard
 *    │    ->  price every line from the owner's cost sheet  ->  send it
 *    └─ wait for "contacted" OR the follow-up window, whichever is first
 *         -> window passed: mark overdue + nudge the owner -> wait again -> stale
 *
 * Why Workflow and not a queue plus cron: each step's result is recorded, so a
 * crash, a deploy, a slow image model or a CRM outage resumes from the last
 * finished step. The customer never gets two estimates, the CRM never gets two
 * leads, and the wait costs nothing whether it is two minutes or two days.
 */
export async function quoteFollowUp(quoteId: string) {
  "use workflow";

  const { followUpMinutes, wantsEstimate } = await recordStart(quoteId);

  // Created first so "Mark contacted" resumes this run at any point, even mid-estimate.
  const contacted = createHook<{ by: string }>({ token: contactedToken(quoteId) });
  const contactedP = contacted.then(() => "contacted" as const);

  // Decision: the CRM sync is NOT awaited here. If the CRM is down it keeps
  // retrying in the background while the customer still gets their estimate.
  const crm = syncToCrmStep(quoteId).catch(() => undefined);

  await notifyOwnerStep(quoteId);

  // Decision: the estimate also runs alongside, not before, the follow-up. A
  // slow model must not delay the callback timer or the owner's "Mark
  // contacted". The estimate is best-effort and the follow-up is not: if any
  // estimate step exhausts its retries, the estimate is marked failed (the
  // customer page says the owner will call) and the follow-up carries on.
  const estimate = wantsEstimate ? instantEstimate(quoteId).catch(() => markEstimateFailed(quoteId)) : Promise.resolve();
  // Background work the run finishes before it ends, whichever way it ends.
  const settle = () => Promise.all([estimate, crm]);

  await recordWaiting(quoteId, followUpMinutes);
  const first = await Promise.race([contactedP, sleep(`${followUpMinutes}m`).then(() => "timeout" as const)]);
  if (first === "contacted") {
    await recordContacted(quoteId);
    await settle();
    return { quoteId, outcome: "contacted" };
  }

  const stillOpen = await markOverdueAndNudge(quoteId);
  if (!stillOpen) {
    await settle();
    return { quoteId, outcome: "contacted" };
  }

  const second = await Promise.race([contactedP, sleep(`${followUpMinutes * 3}m`).then(() => "timeout" as const)]);
  if (second === "contacted") {
    await recordContacted(quoteId);
    await settle();
    return { quoteId, outcome: "contacted-late" };
  }
  await closeAsStale(quoteId);
  await settle();
  return { quoteId, outcome: "stale" };
}

/**
 * Photos in, estimate out. Each stage is its own step, so a retry never redoes
 * finished work: a failed rendering does not re-run (or re-bill) the vision call.
 */
async function instantEstimate(quoteId: string) {
  const scoped = await scopeFromPhotos(quoteId);
  // One rendering per photo, drawn in parallel. A rendering that fails, even
  // after its retry (an unreadable photo, a Blob write error), is recorded as
  // skipped; it never holds up the priced estimate.
  await Promise.all(scoped.renderPhotoIds.map((photoId, i) => drawConcept(quoteId, photoId, i).catch(() => recordRenderFailed(quoteId, i))));
  await priceFromCostSheet(quoteId);
  await sendEstimate(quoteId);
}

async function recordStart(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEventOnce } = await import("@/lib/leads");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  await logEventOnce(quoteId, "workflow_started");
  return {
    followUpMinutes: Math.max(1, Number(q.t.follow_up_minutes) || 1440),
    wantsEstimate: q.t.instant_estimates !== false && q.estimate_status !== "sent",
  };
}

async function notifyOwnerStep(quoteId: string) {
  "use step";
  const meta = getStepMetadata();
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { notifyOwner } = await import("@/lib/notify");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const via = await notifyOwner({
    tenantId: q.tenant_id,
    quoteId,
    kind: "new_quote",
    // Public demo: owner notices stay in the in-app inbox, never a real mailbox.
    to: null,
    subject: `New lead: ${q.name}${q.service ? `, ${q.service}` : ""}`,
    body: [
      `${q.name} asked for a quote${q.service ? ` (${q.service})` : ""}.`,
      `Phone: ${q.phone}`,
      q.email ? `Email: ${q.email}` : null,
      q.address ? `Address: ${q.address}` : null,
      q.message ? `\n"${q.message}"` : null,
      q.t.instant_estimates !== false ? `\nAn estimate with ${/landscap|lawn|garden|yard/i.test(q.t.trade) ? "concept renderings" : "a first read of the photos"} is being prepared and will be sent to them automatically.` : null,
      `\nCall them back within ${q.t.follow_up_minutes} minutes, then mark it contacted in the dashboard.`,
    ]
      .filter(Boolean)
      .join("\n"),
  }, { final: meta.attempt > notifyOwnerStep.maxRetries });
  if (via !== "duplicate") await logEvent(quoteId, "owner_notified", via === "email" ? "by email and in-app inbox" : "in-app inbox");
}

notifyOwnerStep.maxRetries = 3;

async function scopeFromPhotos(quoteId: string) {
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
  const photos = (await Promise.all(media.map((m) => loadMediaBytes(m.id)))).filter((p) => p !== null);

  const r = await readAndScope({
    photos, service: q.service, message: q.message,
    business: q.t.business_name.replace(/\s*\(demo\)\s*/i, ""),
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

async function drawConcept(quoteId: string, photoId: string, index: number) {
  "use step";
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { one, query } = await import("@/lib/db");
  const { renderConcept, gatewayAvailable } = await import("@/lib/estimate/ai");
  const { loadMediaBytes, saveMedia } = await import("@/lib/estimate/media");
  const { sampleAfterFor } = await import("@/lib/estimate/samples");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const renderId = `r_${quoteId}_${index}`; // stable: a retried step overwrites, never duplicates
  if (await one("select 1 from media where id = $1", [renderId])) return;

  const est = await one<{ draft: { renderPrompt?: string; concept?: { title: string } } | string | null; source: string }>(
    "select draft, source from estimates where quote_id = $1", [quoteId]);
  const draft = typeof est?.draft === "string" ? JSON.parse(est.draft) : est?.draft;
  const src = await one<{ label: string | null }>("select label from media where id = $1", [photoId]);

  // No image model available: sample photos have a pre-drawn concept so the
  // demo still shows the full experience, labeled as a sample.
  const prompt = (draft?.renderPrompt as string | undefined)?.trim();
  if (!gatewayAvailable() || !prompt) {
    const sample = sampleAfterFor(src?.label);
    if (sample) {
      await query(
        `insert into media (id, tenant_id, quote_id, kind, url, content_type, label, sort) values ($1,$2,$3,'render',$4,'image/jpeg',$5,$6) on conflict (id) do nothing`,
        [renderId, q.t.id, quoteId, sample, "Sample rendering (pre-drawn)", index],
      );
      await logEvent(quoteId, "render_done", "Sample rendering (image model not configured)");
    } else {
      await logEvent(quoteId, "render_skipped", prompt ? "Image model not configured" : "No rendering for this scope");
    }
    return;
  }

  const photo = await loadMediaBytes(photoId);
  if (!photo) {
    await logEvent(quoteId, "render_skipped", "Photo could not be read");
    return;
  }
  const r = await renderConcept({ photo, prompt, ctx: { orgId: q.t.org_id, tenantId: q.t.id } });
  if ("error" in r) {
    await logEvent(quoteId, "render_skipped", r.error);
    return;
  }
  await saveMedia({ id: renderId, tenantId: q.t.id, quoteId, kind: "render", bytes: r.bytes, contentType: r.contentType, label: draft?.concept?.title ?? "Concept", sort: index });
  await query("update estimates set render_model = $2, updated_at = now() where quote_id = $1", [quoteId, r.model]);
  await logEvent(quoteId, "render_done", `View ${index + 1} · ${r.model} via AI Gateway`);
}
drawConcept.maxRetries = 1;

async function priceFromCostSheet(quoteId: string) {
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

async function sendEstimate(quoteId: string) {
  "use step";
  const meta = getStepMetadata();
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const { notifyOwner, EmailDeliveryError } = await import("@/lib/notify");
  const { realContactAllowed } = await import("@/lib/demo");
  const { siteUrl } = await import("@/lib/hosts");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const base = siteUrl(q.t.slug).replace(/\/s\/[^/]+$/, "");
  const link = `${base.startsWith("http") ? base : ""}/e/${q.token}`;
  // The estimate is priced and its page is ready, so mark it sent FIRST. An email
  // problem below can then only affect the email, never hide the estimate or turn
  // it into "the owner will call".
  const rows = await query<{ created_at: string; estimate_sent_at: string }>(
    "update quote_requests set estimate_status = 'sent', estimate_sent_at = coalesce(estimate_sent_at, now()) where id = $1 returning created_at, estimate_sent_at",
    [quoteId],
  );
  // The outbox row is unique per (quote, kind): a retried step cannot send a second estimate.
  // On the last attempt an email failure falls back to the in-app inbox instead of failing the step.
  const via = await notifyOwner({
    tenantId: q.tenant_id,
    quoteId,
    kind: "estimate",
    to: realContactAllowed() ? q.email : null,
    subject: `Your estimate from ${q.t.business_name.replace(/\s*\(demo\)\s*/i, "")}`,
    body: `Hi ${q.name.split(" ")[0]},\n\nThanks for sending photos. Your estimate is ready, with every line priced:\n${link}\n\nIt's a first estimate from your photos. We'll confirm the final price when we see the job in person.`,
  }, { final: meta.attempt > sendEstimate.maxRetries }).catch(async (err) => {
    // Retry only email failures; anything else is a real error for the workflow to surface.
    if (err instanceof EmailDeliveryError) throw new RetryableError(err.message, { retryAfter: 5_000 });
    throw err;
  });
  if (via === "duplicate") return;
  const ms = rows[0] ? new Date(rows[0].estimate_sent_at).getTime() - new Date(rows[0].created_at).getTime() : 0;
  const s = Math.max(1, Math.round(ms / 1000));
  await logEvent(quoteId, "estimate_sent", `${s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`} after the request · ${via === "email" ? "by email" : "estimate page (demo: no email sent)"}`);
}
sendEstimate.maxRetries = 3;

async function recordRenderFailed(quoteId: string, index: number) {
  "use step";
  const { logEvent } = await import("@/lib/leads");
  await logEvent(quoteId, "render_skipped", `View ${index + 1} could not be drawn`);
}

async function markEstimateFailed(quoteId: string) {
  "use step";
  const { logEventOnce } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const rows = await query("update quote_requests set estimate_status = 'failed' where id = $1 and estimate_status <> 'sent' returning id", [quoteId]);
  if (rows.length) await logEventOnce(quoteId, "estimate_failed", "The owner will call with an estimate");
}

async function syncToCrmStep(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { pushLeadToCrm } = await import("@/lib/crm");
  const { query } = await import("@/lib/db");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const meta = getStepMetadata();
  const r = await pushLeadToCrm({
    quoteId,
    orgId: q.t.org_id,
    // The external mock has a public receipt page. Never render user-entered
    // business names, slugs or service copy there.
    business: q.t.id === "t_demo_brazos" ? "Brazos Valley (demo)" : q.t.id === "t_demo_cedar" ? "Cedar Creek (demo)" : "Sandbox business (demo)",
    tenantSlug: q.t.id === "t_demo_brazos" ? "brazos-valley" : q.t.id === "t_demo_cedar" ? "cedar-creek" : "sandbox",
    name: q.name,
    phone: q.phone,
    email: null,
    service: q.service ? "Sample service" : null,
    message: null,
    createdAt: new Date(q.created_at).toISOString(),
  });
  if ("skipped" in r) {
    await query("update quote_requests set crm_status = 'skipped' where id = $1", [quoteId]);
    await logEvent(quoteId, "crm_skipped");
    return;
  }
  if (r.ok) {
    await query("update quote_requests set crm_status = 'synced' where id = $1", [quoteId]);
    await logEvent(
      quoteId, "crm_synced",
      `CRM id ${r.crmId}${meta.attempt > 1 ? ` · delivered on attempt ${meta.attempt}, exactly one record` : ""}${r.duplicate ? " · already there, not duplicated" : ""}`,
    );
    return;
  }
  const lastAttempt = meta.attempt > syncToCrmStep.maxRetries;
  if (r.retryable && !lastAttempt) {
    await query("update quote_requests set crm_status = 'retrying' where id = $1", [quoteId]);
    const waitS = r.retryAfterSeconds ?? Math.min(15 * 2 ** (meta.attempt - 1), 120);
    await logEvent(quoteId, "crm_retry", `Attempt ${meta.attempt}: CRM returned ${r.status || "no response"}${r.drill ? (r.simulated ? " (outage drill, simulated in the app)" : " (outage drill)") : ""}. Next try in ${waitS}s.`);
    throw new RetryableError(`CRM returned ${r.status}`, { retryAfter: waitS * 1000 });
  }
  // Out of retries or a non-retryable error: keep the lead, flag it, move on.
  await query("update quote_requests set crm_status = 'failed' where id = $1", [quoteId]);
  await logEvent(quoteId, "crm_failed", `CRM returned ${r.status || "no response"} after ${meta.attempt} attempts. Lead kept here.`);
}
syncToCrmStep.maxRetries = 8;

async function recordWaiting(quoteId: string, minutes: number) {
  "use step";
  const { logEventOnce } = await import("@/lib/leads");
  await logEventOnce(quoteId, "waiting", `Up to ${minutes} min`);
}

async function recordContacted(quoteId: string) {
  "use step";
  const { logEvent } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const rows = await query(
    "update quote_requests set status = 'contacted', contacted_at = coalesce(contacted_at, now()) where id = $1 and status <> 'contacted' returning id",
    [quoteId],
  );
  if (rows.length) await logEvent(quoteId, "contacted");
}

/** Returns false if the owner already marked it contacted. */
async function markOverdueAndNudge(quoteId: string) {
  "use step";
  const meta = getStepMetadata();
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { notifyOwner } = await import("@/lib/notify");
  const { query } = await import("@/lib/db");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  if (q.status === "contacted") return false;
  const changed = await query("update quote_requests set status = 'overdue' where id = $1 and status = 'new' returning id", [quoteId]);
  if (changed.length) await logEvent(quoteId, "overdue");
  const via = await notifyOwner({
    tenantId: q.tenant_id,
    quoteId,
    kind: "overdue_nudge",
    to: null,
    subject: `Reminder: ${q.name} is still waiting for a call`,
    body: `${q.name} (${q.phone}) asked for a quote and hasn't been called yet. Call them back, then mark it contacted in the dashboard.`,
  }, { final: meta.attempt > markOverdueAndNudge.maxRetries });
  if (via !== "duplicate") await logEvent(quoteId, "overdue_nudge");
  return true;
}

markOverdueAndNudge.maxRetries = 3;

async function closeAsStale(quoteId: string) {
  "use step";
  const { logEvent } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const rows = await query("update quote_requests set status = 'stale' where id = $1 and status <> 'contacted' returning id", [quoteId]);
  if (rows.length) await logEvent(quoteId, "stale");
}

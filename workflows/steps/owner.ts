import { FatalError } from "workflow";

export async function recordStart(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEventOnce } = await import("@/lib/leads");
  const { isDemoQuoteTenant } = await import("@/lib/contact");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  await logEventOnce(quoteId, "workflow_started");
  return {
    followUpMinutes: Math.max(1, Number(q.t.follow_up_minutes) || 1440),
    wantsEstimate: q.t.instant_estimates !== false && q.estimate_status !== "sent",
    needsFollowUp: !isDemoQuoteTenant(q.tenant_id) || Boolean(q.phone || q.email),
  };
}

export async function notifyOwnerStep(quoteId: string) {
  "use step";
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { notifyOwner } = await import("@/lib/notify");
  const { isDemoQuoteTenant } = await import("@/lib/contact");
  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const visitor = q.name || "Demo visitor";
  const demo = isDemoQuoteTenant(q.tenant_id);
  const via = await notifyOwner({
    tenantId: q.tenant_id,
    quoteId,
    kind: "new_quote",
    // Public demo: owner notices stay in the in-app inbox, never a real mailbox.
    to: null,
    subject: `New lead: ${visitor}${q.service ? `, ${q.service}` : ""}`,
    body: [
      `${visitor} asked for a quote${q.service ? ` (${q.service})` : ""}.`,
      q.phone ? `Phone: ${q.phone}` : null,
      q.email ? `Email: ${q.email}` : null,
      q.address ? `Address: ${q.address}` : null,
      q.message ? `\n"${q.message}"` : null,
      demo ? "\nDemo request. No outbound email is sent." : q.t.instant_estimates !== false ? `\nAn estimate with ${/landscap|lawn|garden|yard/i.test(q.t.trade) ? "concept renderings" : "a first read of the photos"} is being prepared and will be sent to them automatically.` : null,
      demo ? null : `\nCall them back within ${q.t.follow_up_minutes} minutes.`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
  if (via !== "duplicate") await logEvent(quoteId, "owner_notified", via === "email" ? "by email and in-app inbox" : "in-app inbox");
}

export async function recordWaiting(quoteId: string, minutes: number) {
  "use step";
  const { logEventOnce } = await import("@/lib/leads");
  await logEventOnce(quoteId, "waiting", `Up to ${minutes} min`);
}

export async function recordContacted(quoteId: string) {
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
export async function markOverdueAndNudge(quoteId: string) {
  "use step";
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
    body: `${q.name} (${q.phone}) asked for a quote and hasn't been called yet. Call them back.`,
  });
  if (via !== "duplicate") await logEvent(quoteId, "overdue_nudge");
  return true;
}

export async function closeAsStale(quoteId: string) {
  "use step";
  const { logEvent } = await import("@/lib/leads");
  const { query } = await import("@/lib/db");
  const rows = await query("update quote_requests set status = 'stale' where id = $1 and status <> 'contacted' returning id", [quoteId]);
  if (rows.length) await logEvent(quoteId, "stale");
}

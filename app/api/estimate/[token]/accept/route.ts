import { NextResponse } from "next/server";
import { one, query } from "@/lib/db";
import { logEvent } from "@/lib/leads";
import { notifyOwner } from "@/lib/notify";

/** The customer taps "Book my site visit". Recorded once; the owner always gets a notice. */
export async function POST(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-z0-9]{20,40}$/.test(token)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const q = await one<{ id: string; tenant_id: string; name: string; phone: string; estimate_status: string }>(
    "select id, tenant_id, name, phone, estimate_status from quote_requests where token = $1", [token]);
  if (!q || q.estimate_status !== "sent") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = await query("update quote_requests set accepted_at = now() where id = $1 and accepted_at is null returning id", [q.id]);
  if (rows.length) await logEvent(q.id, "estimate_accepted");
  // Always (re)send the owner notice, not only on the first tap: it is unique per
  // (quote, kind), so repeating is harmless, and it recovers a notice that an earlier
  // attempt lost to an email failure. `final` makes an email failure fall back to the
  // in-app inbox, so the customer's booking is never reported as failed or unannounced.
  try {
    await notifyOwner({
      tenantId: q.tenant_id, quoteId: q.id, kind: "accepted", to: null,
      subject: `${q.name} wants a site visit`,
      body: `${q.name} (${q.phone}) reviewed the estimate and asked to book a site visit. Call to schedule it.`,
    }, { final: true });
  } catch {
    return NextResponse.json({ error: "We saved your request but couldn't notify the business yet. Please call them." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}

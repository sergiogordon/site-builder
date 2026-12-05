import { NextResponse } from "next/server";
import { checkBotId } from "botid/server";
import { z } from "zod";
import { query, one, newId } from "@/lib/db";
import { logEvent } from "@/lib/leads";
import { SAMPLE_CONTACT, realContactAllowed } from "@/lib/demo";
import { newEstimateToken } from "@/lib/tokens";
import { startFollowUp, sweepStrandedFollowUps } from "@/lib/followup";
import { after } from "next/server";

const QuoteSchema = z.object({
  tenantId: z.string().min(3).max(40),
  service: z.string().trim().max(80).optional(),
  message: z.string().trim().max(800).optional(),
  name: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(24).optional(),
  email: z.string().trim().max(120).optional(),
  address: z.string().trim().max(160).optional(),
  mediaIds: z.array(z.string().regex(/^m_[a-z0-9]+$/)).max(4).optional(),
  company: z.string().optional(), // honeypot
});

/**
 * Public quote endpoint for every tenant site.
 * Defense in layers: Firewall rate limit (per IP, on this path) -> BotID -> honeypot -> schema.
 * Then: save the lead first, attach its photos, and only then start the durable
 * workflow. If the workflow can't start, the lead is still in the dashboard.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const tenantId = typeof body?.tenantId === "string" ? body.tenantId : null;

  const verdict = await checkBotId();
  if (verdict.isBot) {
    await query("insert into bot_blocks (tenant_id, reason) values ($1, $2)", [tenantId, "botid"]).catch(() => undefined);
    return NextResponse.json({ error: "We couldn't accept this request. Please call us instead." }, { status: 403 });
  }

  const parsed = QuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, { status: 400 });
  }
  const q = parsed.data;
  if (q.company) {
    await query("insert into bot_blocks (tenant_id, reason) values ($1, $2)", [q.tenantId, "honeypot"]).catch(() => undefined);
    return NextResponse.json({ ok: true }); // look successful to the bot
  }

  const tenant = await one<{ id: string }>(
    "select t.id from tenants t where t.id = $1 and exists (select 1 from site_versions v where v.tenant_id = t.id and v.status = 'published')",
    [q.tenantId],
  );
  if (!tenant) return NextResponse.json({ error: "This business isn't accepting requests yet." }, { status: 404 });

  // Only keep a known published service label.
  const live = await one<{ content_json: { services?: { name: string }[] } }>(
    "select content_json from site_versions where tenant_id = $1 and status = 'published' order by published_at desc limit 1",
    [tenant.id],
  );
  const service = live?.content_json?.services?.find((item) => item.name === q.service)?.name ?? null;

  // Public demo: the server substitutes a sample persona, so no real person's
  // details are stored or pushed to the CRM. See lib/demo.ts.
  const real = realContactAllowed();
  const contact = {
    name: (real && q.name) || SAMPLE_CONTACT.name,
    phone: (real && q.phone && /^[0-9()+.\-\s]{7,20}$/.test(q.phone) ? q.phone : null) || SAMPLE_CONTACT.phone,
    email: (real && q.email && z.string().email().safeParse(q.email).success ? q.email : null) || SAMPLE_CONTACT.email,
    address: (real && q.address) || SAMPLE_CONTACT.address,
  };

  const id = newId("q");
  const token = newEstimateToken();
  await query(
    `insert into quote_requests (id, tenant_id, name, phone, email, service, message, token, address) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, tenant.id, contact.name, contact.phone, contact.email, service, q.message || null, token, contact.address],
  );
  let photos = 0;
  if (q.mediaIds?.length) {
    const attached = await query(
      "update media set quote_id = $1 where id = any($2::text[]) and tenant_id = $3 and quote_id is null and kind = 'photo' returning id",
      [id, q.mediaIds, tenant.id],
    );
    photos = attached.length;
    // Keep the order the customer chose; the first photo is the one that gets redrawn.
    await Promise.all(q.mediaIds.map((mid, i) => query("update media set sort = $2 where id = $1 and quote_id = $3", [mid, i, id])));
  }
  await logEvent(id, "received", photos ? `${photos} photo${photos === 1 ? "" : "s"} attached` : undefined);

  // The lead is saved. Start its durable follow-up with a claim, so a failed or
  // duplicated start can never leave the lead without one (or give it two).
  let result = await startFollowUp(id);
  if (result === "failed") result = await startFollowUp(id).catch(() => "failed" as const);
  if (result === "failed") {
    // Still not running: the lead is in the dashboard, the sweeper will retry the start, and
    // the customer's page stops waiting and says the owner will call (the estimate flips to
    // "sent" by itself if the workflow does start later).
    await query("update quote_requests set estimate_status = 'failed' where id = $1 and estimate_status = 'none'", [id]);
  }
  // Pick up any earlier lead whose start never completed.
  after(() => sweepStrandedFollowUps(5).catch(() => undefined));
  return NextResponse.json({ ok: true, id, token });
}

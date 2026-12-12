import { NextResponse } from "next/server";
import { checkBotId } from "botid/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { MAX_QUOTE_SERVICES } from "@/lib/quote-services";
import { parseIdempotencyKey } from "@/lib/quote-idempotency";
import { IMAGE_MODEL_IDS } from "@/lib/estimate/image-models";
import { submitQuote } from "@/lib/quote-submit";

// WALKTHROUGH: the entry point of quote -> estimate -> lead saved for the business.
//   POST /api/quote -> insert quote_requests (id q_..., public estimate token, concierge design)
//   -> start(quoteFollowUp, [id]) in workflows/quote-follow-up.ts, which notifies the owner and builds the
//      estimate (priced from the design, no model). The lead is saved before anything else runs.
const MAX_BODY_BYTES = 16_384;
const QuoteSchema = z.object({
  tenantId: z.string().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/, "Unknown business."),
  service: z.string().trim().max(80).optional(), // older form versions
  services: z.array(z.string().trim().min(1).max(80)).max(MAX_QUOTE_SERVICES).optional(),
  message: z.string().trim().max(800).optional(),
  // Contact details are the visitor's own and are validated against the tenant’s contact rules below.
  name: z.string().max(200).optional(),
  phone: z.string().max(80).optional(),
  email: z.string().max(200).optional(),
  address: z.string().max(400).optional(),
  mediaIds: z.array(z.string().regex(/^m_[a-z0-9]+$/)).max(4).optional(),
  design: z.record(z.string().max(20), z.unknown()).refine((o) => Object.keys(o).length <= 12, "Invalid design.").optional(), // designer concierge selections, validated by parseDesign
  imageModel: z.enum(IMAGE_MODEL_IDS, { error: "Choose an image model from the list." }).optional(),
  idempotencyKey: z.string().optional(), // one per submission; repeats return the first quote (lib/quote-idempotency.ts)
  company: z.string().optional(), // honeypot
});

/**
 * Public quote endpoint for every tenant site.
 * Defense in layers: Firewall rate limit (per IP, on this path) -> BotID -> honeypot -> schema.
 * Then: save the lead first, attach its photos, and only then start the durable
 * workflow. If the workflow can't start, the lead is still saved.
 */
export async function POST(req: Request) {
  // The form sends well under 4 KB of JSON; refuse anything large before parsing it.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return NextResponse.json({ error: "That request is too large." }, { status: 413 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Please check the form." }, { status: 400 });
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

  // Save the lead, attach photos, start the workflow (lib/quote-submit.ts, shared with Eve's submit_quote tool).
  const result = await submitQuote({ ...q, idempotencyKey: parseIdempotencyKey(q.idempotencyKey ?? req.headers.get("idempotency-key")) });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

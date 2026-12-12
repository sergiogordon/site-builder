import { NextResponse, type NextRequest } from "next/server";
import { checkBotId } from "botid/server";
import { one } from "@/lib/db";
import { sniffImage, UNATTACHED_CAP, UNATTACHED_WINDOW_MIN, UPLOAD_MAX_BYTES, UPLOAD_MIN_BYTES, UPLOAD_TYPES } from "@/lib/upload-guard";
import { saveMedia } from "@/lib/estimate/media";
import { isSampleKey } from "@/lib/estimate/samples";
import { EVE_POPUP_SURFACE, EVE_POPUP_TENANTS } from "@/lib/concierge/token";
import { EVE_VISITOR_COOKIE, eveVisitorId } from "@/lib/concierge/popup-visitor";

// WALKTHROUGH: photos are uploaded one at a time *before* the quote is submitted; they sit unattached
// (quote_id null) until /api/quote claims them by id. Bytes are stored by saveMedia (lib/estimate/media.ts).

/**
 * Photo intake for the public quote form. The browser has already resized each
 * photo (and pulled still frames out of videos), so uploads are small.
 * Same defenses as the quote endpoint: Firewall rate limit, BotID, type and size checks.
 */
export async function POST(req: NextRequest) {
  const verdict = await checkBotId();
  if (verdict.isBot) return NextResponse.json({ error: "We couldn't accept this upload." }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const tenantId = String(form?.get("tenantId") ?? "");
  const sample = String(form?.get("sample") ?? "");
  const popup = form?.get("surface") === EVE_POPUP_SURFACE;
  const visitor = popup ? eveVisitorId(req.cookies.get(EVE_VISITOR_COOKIE)?.value) : null;
  if (popup && (!visitor || !EVE_POPUP_TENANTS.includes(tenantId))) {
    return NextResponse.json({ error: "Open Eve again before uploading a photo." }, { status: 403 });
  }
  if (!(file instanceof File) || !tenantId || tenantId.length > 40) return NextResponse.json({ error: "Missing photo." }, { status: 400 });
  if (!UPLOAD_TYPES.has(file.type)) return NextResponse.json({ error: "Photos must be JPEG, PNG or WebP." }, { status: 415 });
  if (file.size > UPLOAD_MAX_BYTES) return NextResponse.json({ error: "That photo is too large." }, { status: 413 });

  const tenant = await one<{ id: string }>(
    "select t.id from tenants t where t.id = $1 and exists (select 1 from site_versions v where v.tenant_id = t.id and v.status = 'published')",
    [tenantId],
  );
  if (!tenant) return NextResponse.json({ error: "This business isn't accepting requests yet." }, { status: 404 });

  if (file.size < UPLOAD_MIN_BYTES) return NextResponse.json({ error: "That photo looks empty." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Trust the bytes, not the declared type: a renamed file or script is refused.
  const real = sniffImage(bytes);
  if (!real) return NextResponse.json({ error: "Photos must be JPEG, PNG or WebP." }, { status: 415 });
  // Flood guard on top of the Firewall rate limit: photos that never became part of a quote pile up
  // only when something is spraying uploads. Real visitors attach at most 4 per quote. Eve photos
  // that went into a quote keep quote_id null (so later designs can reuse them) but are skipped.
  const pending = await one<{ n: number }>(
    "select count(*)::int as n from media where tenant_id = $1 and quote_id is null and submitted_at is null and kind = 'photo' and created_at > now() - make_interval(mins => $2)",
    [tenant.id, UNATTACHED_WINDOW_MIN],
  );
  if ((pending?.n ?? 0) >= UNATTACHED_CAP) return NextResponse.json({ error: "Too many uploads right now. Please try again in a few minutes." }, { status: 429 });
  const saved = await saveMedia({
    tenantId: tenant.id, kind: "photo", bytes, contentType: real,
    eveVisitor: visitor ?? undefined,
    label: sample && isSampleKey(sample) ? `sample:${sample}` : (String(form?.get("label") ?? "").slice(0, 60) || null),
  });
  return NextResponse.json({ ok: true, id: saved.id, url: saved.url });
}

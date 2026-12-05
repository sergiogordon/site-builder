import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse, after } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { generateText } from "ai";
import { DEMO_ORG_ID } from "@/lib/auth";
import { one, query, newId } from "@/lib/db";
import { RENDER_MODEL, readAndScope, renderConcept } from "@/lib/estimate/ai";
import { costSheetFor } from "@/lib/estimate/cost-sheet";
import { saveMedia } from "@/lib/estimate/media";
import { priceScope } from "@/lib/estimate/pricing";
import { tradeProfile } from "@/lib/trades";
import type { TenantRow } from "@/lib/auth";

export const maxDuration = 300;

/**
 * Preview deployments only, and only with the ADMIN_SECRET (Bearer): runs the
 * real estimate pipeline once against AI Gateway and reports models, timings
 * and errors as JSON. `?make=before` first asks the image model for a plain
 * "before" yard photo, so the before/after pair is a true edit of one image.
 */
export async function GET(req: Request) {
  if (process.env.VERCEL_ENV !== "preview" && process.env.NODE_ENV === "production") return NextResponse.json({ error: "not found" }, { status: 404 });
  // Preview deployments sit behind Vercel Authentication, but that is not app-level
  // auth: anyone with preview access could otherwise spend AI Gateway credit.
  const denied = requireAdmin(req);
  if (denied) return denied;
  const url = new URL(req.url);
  // ?id=<run>: read a stored result. ?async=1: start a run in the background and
  // return its id at once (model calls can outlast a caller's timeout).
  const readId = url.searchParams.get("id");
  if (readId) {
    const row = await one<{ result: unknown; created_at: string }>("select result, created_at from diagnostics where id = $1", [readId]);
    return NextResponse.json(row ?? { pending: true });
  }
  if (url.searchParams.get("async") === "1") {
    const id = newId("diag");
    after(async () => {
      const started = Date.now();
      let result: unknown;
      try {
        result = await (await run(url)).json();
      } catch (err) {
        result = { error: err instanceof Error ? err.message.slice(0, 400) : String(err) };
      }
      await query("insert into diagnostics (id, result) values ($1, $2) on conflict (id) do update set result = excluded.result", [id, JSON.stringify({ totalMs: Date.now() - started, ...(result as object) })]);
    });
    return NextResponse.json({ id, poll: `/api/admin/selftest?id=${id}` });
  }
  return run(url);
}

async function run(url: URL) {
  const t = await one<TenantRow>("select * from tenants where id = 't_demo_brazos'");
  if (!t) return NextResponse.json({ error: "demo tenant missing" }, { status: 500 });
  const ctx = { orgId: DEMO_ORG_ID, tenantId: t.id };
  const out: Record<string, unknown> = {};
  const stamp = Date.now().toString(36);

  let photo: { bytes: Uint8Array; contentType: string };
  if (url.searchParams.get("make") === "before") {
    const started = Date.now();
    try {
      const res = await generateText({
        model: RENDER_MODEL(),
        prompt: url.searchParams.get("prompt") ||
          "Generate a realistic smartphone photo, landscape orientation, taken by a homeowner standing at the curb: a plain single-story tan brick ranch house in north Texas on an overcast late-summer day. The front yard is tired: thin patchy St. Augustine lawn with bare dirt spots, an empty weedy flower bed along the front of the house, one scraggly shrub by the door, a plain concrete walkway from the driveway to the front door. No people, no vehicles, no text. Ordinary, slightly imperfect framing.",
        providerOptions: { google: { responseModalities: ["TEXT", "IMAGE"] } },
        abortSignal: AbortSignal.timeout(90_000),
      });
      const file = res.files.find((f) => f.mediaType.startsWith("image/"));
      if (!file) return NextResponse.json({ error: "no image returned for before", text: res.text.slice(0, 300) }, { status: 502 });
      photo = { bytes: file.uint8Array, contentType: file.mediaType };
      const saved = await saveMedia({ id: `m_fixbefore${stamp}`, tenantId: t.id, kind: "photo", bytes: photo.bytes, contentType: photo.contentType, label: "fixture:before" });
      out.before = { url: saved.url, ms: Date.now() - started, bytes: photo.bytes.byteLength, type: photo.contentType };
    } catch (err) {
      return NextResponse.json({ error: "before generation failed", detail: err instanceof Error ? err.message.slice(0, 400) : String(err) }, { status: 502 });
    }
  } else {
    photo = { bytes: new Uint8Array(await readFile(join(process.cwd(), "public/samples/yard-front.jpg"))), contentType: "image/jpeg" };
  }

  const sheet = await costSheetFor(t);
  const scoped = await readAndScope({
    photos: [photo], service: "Flower beds and mulch",
    message: "Front beds are bare and the lawn is patchy. I'd like native plants, less mowing and a stone path to the door.",
    business: "Brazos Valley Landscaping", profile: tradeProfile(sheet.treatment), sheet: sheet.items, ctx,
  });
  out.scope = { source: scoped.source, model: scoped.model, ms: scoped.ms, reason: scoped.reason, draft: scoped.draft };
  if (url.searchParams.get("debug") === "1" && scoped.source === "template") out.debug = await debugScope(photo, sheet.items.map((i) => i.sku));
  const pricing = priceScope(scoped.draft.scope, sheet.items, sheet);
  out.pricing = { lines: pricing.lines.length, low: pricing.low, high: pricing.high, dropped: pricing.dropped };

  if (scoped.draft.renderPrompt) {
    const started = Date.now();
    const r = await renderConcept({ photo, prompt: scoped.draft.renderPrompt, ctx });
    if ("error" in r) out.render = { error: r.error, ms: Date.now() - started };
    else {
      const saved = await saveMedia({ id: `m_fixafter${stamp}`, tenantId: t.id, kind: "render", bytes: r.bytes, contentType: r.contentType, label: "fixture:after" });
      out.render = { url: saved.url, model: r.model, ms: Date.now() - started, bytes: r.bytes.byteLength, type: r.contentType };
    }
  } else out.render = { skipped: "no renderPrompt" };
  return NextResponse.json(out);
}

/** Raw model text for diagnosing a schema mismatch. */
async function debugScope(photo: { bytes: Uint8Array; contentType: string }, skus: string[]) {
  try {
    const { VISION_MODEL } = await import("@/lib/estimate/ai");
    const res = await generateText({
      model: VISION_MODEL(),
      messages: [{ role: "user", content: [{ type: "text", text: `Describe this yard in one sentence, then name two of these SKUs that fit: ${skus.slice(0, 8).join(", ")}` }, { type: "file", data: photo.bytes, mediaType: photo.contentType }] }],
      abortSignal: AbortSignal.timeout(40_000),
    });
    return { text: res.text.slice(0, 400), model: res.response?.modelId };
  } catch (err) {
    return { error: err instanceof Error ? err.message.slice(0, 400) : String(err) };
  }
}

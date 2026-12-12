import { FatalError } from "workflow";

export async function drawConcept(quoteId: string, photoId: string, index: number) {
  "use step";
  const { quoteWithTenant, logEvent } = await import("@/lib/leads");
  const { one, query } = await import("@/lib/db");
  const { renderConcept, gatewayAvailable } = await import("@/lib/estimate/ai");
  const { loadMediaBytes, saveMedia } = await import("@/lib/estimate/media");
  const { sampleAfterFor } = await import("@/lib/estimate/samples");
  const { isImageModel } = await import("@/lib/estimate/image-models");

  const q = await quoteWithTenant(quoteId);
  if (!q) throw new FatalError(`Quote ${quoteId} not found`);
  const imageModel = isImageModel(q.requested_image_model) ? q.requested_image_model : undefined;
  const renderId = `r_${quoteId}_${index}`; // stable: a retried step overwrites, never duplicates
  if (await one("select 1 from media where id = $1", [renderId])) return;

  const est = await one<{ draft: { renderPrompt?: string; concept?: { title: string } } | string | null; source: string }>(
    "select draft, source from estimates where quote_id = $1", [quoteId]);
  const draft = typeof est?.draft === "string" ? JSON.parse(est.draft) : est?.draft;
  const src = await one<{ label: string | null }>("select label from media where id = $1", [photoId]);

  // Quote built from a concierge design: draw that exact design on the visitor's own photo. This is
  // the same call (same photo bytes, same design, same cache key) the concierge preview makes, so the
  // estimate shows the picture the visitor already saw. If it can't be drawn, nothing is faked.
  const { parseDesign } = await import("@/lib/concierge/design");
  const design = est?.source === "design" ? parseDesign(typeof q.concierge_design === "string" ? JSON.parse(q.concierge_design) : q.concierge_design) : null;
  if (design) {
    const { renderDesignOnPhoto } = await import("@/lib/estimate/design-render");
    const original = await loadMediaBytes(photoId).catch(() => null);
    if (!original) {
      await logEvent(quoteId, "render_skipped", "Photo could not be read");
      return;
    }
    const r = await renderDesignOnPhoto({ photo: original, design, tenantId: q.t.id, orgId: q.t.org_id, imageModel });
    if (r.status === "unavailable") {
      await logEvent(quoteId, "render_skipped", r.reason);
      return;
    }
    // Attach the cached rendering to this quote. Same URL, so the preview and the estimate match.
    await query(
      `insert into media (id, tenant_id, quote_id, kind, url, content_type, label, sort) values ($1,$2,$3,'render',$4,$5,$6,$7) on conflict (id) do nothing`,
      [renderId, q.t.id, quoteId, r.url, r.contentType, draft?.concept?.title ?? "Concept rendering", index],
    );
    await query("update estimates set render_model = $2, updated_at = now() where quote_id = $1", [quoteId, r.model]);
    await logEvent(quoteId, "render_done", `View ${index + 1} · ${r.model} via AI Gateway${r.cached ? " (same drawing as the design preview)" : ""}`);
    return;
  }

  // No image model available: sample photos have a pre-drawn concept so the
  // demo still shows the full experience, labeled as a sample.
  const prompt = (draft?.renderPrompt as string | undefined)?.trim();
  if (!gatewayAvailable() || !prompt) {
    const sample = imageModel ? null : sampleAfterFor(src?.label);
    if (sample) {
      await query(
        `insert into media (id, tenant_id, quote_id, kind, url, content_type, label, sort) values ($1,$2,$3,'render',$4,'image/jpeg',$5,$6) on conflict (id) do nothing`,
        [renderId, q.t.id, quoteId, sample, "Concept rendering", index],
      );
      await logEvent(quoteId, "render_done", "Concept rendering (pre-drawn)");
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
  const r = await renderConcept({ photo, prompt, imageModel, ctx: { orgId: q.t.org_id, tenantId: q.t.id } });
  if ("error" in r) {
    await logEvent(quoteId, "render_skipped", r.error);
    return;
  }
  await saveMedia({ id: renderId, tenantId: q.t.id, quoteId, kind: "render", bytes: r.bytes, contentType: r.contentType, label: draft?.concept?.title ?? "Concept", sort: index });
  await query("update estimates set render_model = $2, updated_at = now() where quote_id = $1", [quoteId, r.model]);
  await logEvent(quoteId, "render_done", `View ${index + 1} · ${r.model} via AI Gateway`);
}
drawConcept.maxRetries = 1;

export async function recordRenderFailed(quoteId: string, index: number) {
  "use step";
  const { logEvent } = await import("@/lib/leads");
  await logEvent(quoteId, "render_skipped", `View ${index + 1} could not be drawn`);
}

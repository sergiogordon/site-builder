import { one, query } from "@/lib/db";
import type { TenantRow } from "@/lib/auth";
import type { QuoteRow } from "@/lib/leads";
import { treatmentFor, tradeProfile } from "@/lib/trades";
import type { Pricing } from "./pricing";
import type { EstimateDraft, EstimatePreview, EstimateStage, EstimateView, MediaItem } from "./types";

type EstimateRow = { draft: EstimateDraft | null; pricing: Pricing | null; source: "ai" | "template" | null; model: string | null; render_model: string | null };

const parse = <T,>(v: T | string | null): T | null => (typeof v === "string" ? (JSON.parse(v) as T) : v);

function stageOf(q: QuoteRow, types: Set<string>, visual: boolean): EstimateStage {
  if (q.estimate_status === "sent") return "sent";
  if (q.estimate_status === "failed") return "failed";
  // Order of work: scope, price (milliseconds), then draw (the slow part), then send.
  if (types.has("estimate_priced")) return visual ? "drawing" : "pricing";
  if (types.has("estimate_scoped")) return "pricing";
  if (types.has("estimate_reading")) return "reading";
  return "received";
}

export async function estimateViewFor(where: { token: string } | { quoteId: string }): Promise<EstimateView | null> {
  const q = await one<QuoteRow & { t: TenantRow }>(
    `select q.*, row_to_json(t.*) as t from quote_requests q join tenants t on t.id = q.tenant_id
      where ${"token" in where ? "q.token = $1" : "q.id = $1"}`,
    ["token" in where ? where.token : where.quoteId],
  );
  if (!q || !q.token) return null;
  const t = parse(q.t)!;
  const [est, media, events] = await Promise.all([
    one<EstimateRow>("select draft, pricing, source, model, render_model from estimates where quote_id = $1", [q.id]),
    query<{ id: string; kind: "photo" | "render"; url: string; label: string | null; sort: number }>(
      "select id, kind, url, label, sort from media where quote_id = $1 order by kind, sort, created_at", [q.id]),
    query<{ type: string; at: string; detail: string | null }>("select type, at, detail from lead_events where quote_id = $1 order by at, id", [q.id]),
  ]);
  const treatment = treatmentFor(t);
  const profile = tradeProfile(treatment);
  const types = new Set(events.map((e) => e.type));
  const stage = stageOf(q, types, profile.visual);
  const sent = stage === "sent";
  // drawConcept stores rendering i with sort = i, for the i-th photo in this same order.
  const photos = media.filter((m) => m.kind === "photo").map((m, i): MediaItem => ({ id: m.id, kind: "photo", url: m.url, label: m.label, index: i }));
  const renders = media.filter((m) => m.kind === "render").map((m): MediaItem => ({ id: m.id, kind: "render", url: m.url, label: m.label, index: Number(m.sort) }));
  const draft = parse(est?.draft ?? null);
  const pricing = parse(est?.pricing ?? null);
  // While working, show each finished part right away: what the model saw once
  // the scope exists, the price range once it is priced, renderings as they land.
  const preview: EstimatePreview | null = stage !== "failed" && draft && types.has("estimate_scoped")
    ? {
        summary: draft.summary,
        observations: draft.observations,
        concept: draft.concept,
        range: pricing && types.has("estimate_priced") ? { low: pricing.low, high: pricing.high, lines: pricing.lines.length } : null,
      }
    : null;
  return {
    quoteId: q.id,
    token: q.token,
    stage,
    createdAt: new Date(q.created_at).toISOString(),
    sentAt: q.estimate_sent_at ? new Date(q.estimate_sent_at).toISOString() : null,
    acceptedAt: q.accepted_at ? new Date(q.accepted_at).toISOString() : null,
    elapsedMs: q.estimate_sent_at ? new Date(q.estimate_sent_at).getTime() - new Date(q.created_at).getTime() : null,
    customer: { name: q.name, service: q.service, message: q.message },
    business: {
      name: t.business_name.replace(/\s*\(demo\)\s*/i, ""), phone: t.phone, area: t.service_area, trade: t.trade,
      treatment, visual: profile.visual,
    },
    photos,
    // Renderings appear as they land; the full itemized estimate waits until it is sent as a whole.
    renders: stage === "failed" ? [] : renders,
    draft: sent ? draft : null,
    pricing: sent ? pricing : null,
    preview,
    source: est?.source ?? null,
    model: est?.model ?? null,
    renderModel: est?.render_model ?? null,
    steps: events.map((e) => ({ type: e.type, at: new Date(e.at).toISOString(), detail: e.detail })),
  };
}

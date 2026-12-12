import { z } from "zod";
import type { Pricing } from "./pricing";

/**
 * What the vision model may say about a lead. Prices are deliberately absent.
 *
 * Decision: the schema sent to the model is loose (no length limits, which
 * providers don't enforce and models overshoot), and `tidyDraft` then trims
 * and bounds everything. A slightly long sentence should never cost the
 * customer a real estimate.
 */
export function draftSchema(skus: string[]) {
  return z.object({
    usable: z.boolean().describe("true if the photos (or the description) show enough to scope a first estimate"),
    summary: z.string().describe("Two or three plain sentences to the homeowner about what you see. Under 60 words."),
    observations: z.array(z.string()).describe("3 to 5 specific things visible in the photos, one short sentence each"),
    concept: z.object({
      title: z.string().describe("A short name for the plan, under 8 words"),
      description: z.string().describe("The plan in plain words: what gets built, planted, repaired or replaced. Under 70 words."),
    }),
    scope: z
      .array(z.object({
        sku: z.enum(skus as [string, ...string[]]),
        qty: z.number().describe("Quantity in the item's unit. Greater than zero."),
        why: z.string().describe("Why this line and how the quantity was estimated, under 20 words"),
      }))
      .describe("3 to 8 line items from the cost sheet"),
    assumptions: z.array(z.string()).describe("2 to 4 things you assumed that a site visit will confirm"),
    renderPrompt: z.string().describe("For yard photos: a precise instruction for redrawing the same photo with the finished design. Empty string for repairs."),
    confidence: z.enum(["low", "medium", "high"]),
  });
}

export type EstimateDraft = z.infer<ReturnType<typeof draftSchema>>;

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Bounds a model's draft for display and pricing. Returns null if nothing usable is left. */
export function tidyDraft(d: EstimateDraft): EstimateDraft | null {
  const scope = (d.scope ?? []).filter((l) => l && Number.isFinite(l.qty) && l.qty > 0).slice(0, 10).map((l) => ({ sku: l.sku, qty: l.qty, why: clip(l.why, 160) }));
  if (!scope.length || !clip(d.summary, 10)) return null;
  return {
    usable: Boolean(d.usable),
    summary: clip(d.summary, 520),
    observations: (d.observations ?? []).map((o) => clip(o, 180)).filter(Boolean).slice(0, 5),
    concept: { title: clip(d.concept?.title, 70) || "Your project", description: clip(d.concept?.description, 560) },
    scope,
    assumptions: (d.assumptions ?? []).map((o) => clip(o, 180)).filter(Boolean).slice(0, 4),
    renderPrompt: clip(d.renderPrompt, 1200),
    confidence: d.confidence ?? "medium",
  };
}

export type EstimateStage = "received" | "reading" | "pricing" | "drawing" | "sent" | "failed";

/** What the page can show while the estimate is still being built: each part appears as soon as its step finishes. */
export type EstimatePreview = {
  summary: string;
  observations: string[];
  concept: { title: string; description: string };
  range: { low: number; high: number; lines: number } | null;
};

/** `index` is the position among this lead's photos; a rendering carries the index of the photo it was drawn from. */
export type MediaItem = { id: string; kind: "photo" | "render"; url: string; label: string | null; index: number };

/** Everything the customer estimate page needs, in one shape. */
export type EstimateView = {
  quoteId: string;
  revisionsEnabled?: boolean;
  revisionTenantId?: string;
  token: string;
  stage: EstimateStage;
  createdAt: string;
  sentAt: string | null;
  acceptedAt: string | null;
  elapsedMs: number | null;
  customer: { name: string; service: string | null; message: string | null };
  business: { name: string; phone: string; area: string; trade: string; treatment: string; visual: boolean; storefrontUrl: string | null; demo?: boolean };
  photos: MediaItem[];
  renders: MediaItem[];
  draft: EstimateDraft | null;
  pricing: Pricing | null;
  source: "ai" | "template" | "design" | null;
  model: string | null;
  renderModel: string | null;
  requestedImageModel?: string | null;
  steps: { type: string; at: string; detail: string | null }[];
  /** Partial results as each step finishes; null before the scope exists or if the estimate failed. */
  preview: EstimatePreview | null;
};

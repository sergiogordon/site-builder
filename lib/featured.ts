/**
 * A real lead's photo and its live rendering, chosen in the dashboard with
 * "Feature on site". It replaces the sample pair in the hero sliders of that
 * business's storefront (and, for the demo landscaper, the presentation page).
 */
export type Featured = { quoteId: string; src: string; after: string; at: string };

export function parseFeatured(value: unknown): Featured | null {
  const v = typeof value === "string" ? safeJson(value) : value;
  if (!v || typeof v !== "object") return null;
  const f = v as Partial<Featured> & { permissionVersion?: unknown; photoId?: unknown; renderId?: unknown };
  // Legacy rows predate explicit permission. Keep them off public surfaces until re-confirmed.
  if (f.permissionVersion !== 1 || typeof f.photoId !== "string" || !f.photoId || typeof f.renderId !== "string" || !f.renderId) return null;
  return typeof f.quoteId === "string" && typeof f.src === "string" && typeof f.after === "string"
    ? { quoteId: f.quoteId, src: f.src, after: f.after, at: String(f.at ?? "") }
    : null;
}

function safeJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}

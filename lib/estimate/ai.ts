import { generateImage, generateText, Output } from "ai";
import { gateway } from "@ai-sdk/gateway";
import { query, newId } from "@/lib/db";
import type { TradeProfile } from "@/lib/trades";
import type { CostItem } from "./pricing";
import { draftSchema, tidyDraft, type EstimateDraft } from "./types";

/**
 * The two model calls behind an instant estimate, both through AI Gateway.
 *
 *  1. readAndScope: a vision model looks at the customer's photos and returns
 *     typed JSON: what it sees, a plan, and which cost-sheet SKUs the job needs.
 *  2. renderConcept: an image model redraws the customer's own photo with the
 *     plan applied (landscaping only).
 *
 * Neither call can put a price on the page. See pricing.ts.
 */
// Decision: a fast multimodal model reads the photos. A reasoning model scoped
// the same photos in 21 s on one run and past 60 s on the next, which breaks
// the five-minute promise; Gemini Flash is consistently quick, reads images
// well, and is served under the team's zero-data-retention policy. Separate
// from AI_PRIMARY_MODEL (site drafting) on purpose.
export const VISION_MODEL = () => process.env.AI_VISION_MODEL || "google/gemini-2.5-flash";
export const VISION_FALLBACKS = () => (process.env.AI_VISION_FALLBACK_MODELS || "openai/gpt-5-mini").split(",").map((s) => s.trim()).filter(Boolean);
// Decision: GPT Image 2.6 Flare draws the "after" (sharper materials and
// plants than Gemini on the same photo), and the Gemini image models follow
// it. Gemini is served under zero data retention and is the only option if a
// team requires ZDR, so it stays in the chain as the fallback.
export const RENDER_MODEL = () => process.env.AI_RENDER_MODEL || "openai/gpt-image-2.6-flare";
export const RENDER_FALLBACKS = () =>
  (process.env.AI_RENDER_FALLBACK_MODELS || "google/gemini-3.1-flash-image,google/gemini-2.5-flash-image").split(",").map((m) => m.trim()).filter(Boolean);
/** Gemini returns images from a chat-style call; everything else is a dedicated image model. */
const isChatImageModel = (model: string) => model.startsWith("google/");

/**
 * Estimates come from public traffic, so they get their own daily allowance per
 * workspace, separate from site drafting. Past it, estimates still go out on the
 * labeled template scope, priced the same way, with no model calls.
 * About 3 calls per landscaping lead (scope + two renderings).
 */
export const DAILY_ESTIMATE_AI_LIMIT_PER_ORG = Number(process.env.DAILY_ESTIMATE_AI_LIMIT_PER_ORG) || 90;

export async function estimateBudgetLeft(orgId: string) {
  const rows = await query<{ n: number }>(
    "select count(*)::int as n from ai_generations where org_id = $1 and feature = 'estimate' and created_at > now() - interval '1 day'",
    [orgId],
  );
  return DAILY_ESTIMATE_AI_LIMIT_PER_ORG - (rows[0]?.n ?? 0);
}

export function gatewayAvailable() {
  if (process.env.AI_FORCE_FALLBACK === "1") return false;
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

export type Photo = { bytes: Uint8Array; contentType: string };

const SYSTEM = (p: TradeProfile, business: string) => `You are the estimator for ${business}, a local ${p.treatment === "general" ? "service" : p.treatment} business in Texas.
A homeowner just sent photos through the website. Write a first estimate scope the owner would stand behind.

Rules:
- Describe only what the photos and the homeowner's note actually show. If something is unclear, say so in assumptions.
- Pick line items ONLY from the cost sheet below, by SKU. Do not invent SKUs. You never state prices; the system prices each line from the owner's cost sheet.
- Estimate quantities like a crew lead would from photos: conservative, round numbers, and explain each one in "why" (for example "front bed is about 30 ft x 4 ft, 3 in deep = 1.5 cu yd").
- Keep the scope to what the homeowner asked for. 3 to 8 lines is typical.
- Plain, warm language a homeowner trusts. No hype, no guarantees, no licenses or warranties, no timelines you can't know.
- If the photos don't show a ${p.noun} at all, set usable to false and scope only a site visit or the smallest sensible line.
${p.visual
    ? `- renderPrompt: write one instruction for an image editor to redraw the FIRST photo as the finished job. Keep the house, camera angle, driveway, sky and lighting exactly the same. Change only the landscaping, and only with things from your scope (name the plants, mulch, stone and edging). Photorealistic, natural, achievable in one install.`
    : `- renderPrompt: leave empty.`}`;

function sheetForPrompt(items: CostItem[]) {
  return items.map((i) => `${i.sku} | ${i.name} | per ${i.unit}`).join("\n");
}

export type ScopeResult = { draft: EstimateDraft; source: "ai" | "template"; model: string | null; ms: number; reason?: string };

export async function readAndScope(input: {
  photos: Photo[];
  service: string | null;
  message: string | null;
  business: string;
  profile: TradeProfile;
  sheet: CostItem[];
  ctx: { orgId: string; tenantId: string };
}): Promise<ScopeResult> {
  const started = Date.now();
  const schema = draftSchema(input.sheet.map((i) => i.sku));
  if (!gatewayAvailable()) {
    return { draft: templateDraft(input), source: "template", model: null, ms: Date.now() - started, reason: "AI Gateway not configured" };
  }
  if ((await estimateBudgetLeft(input.ctx.orgId)) <= 0) {
    return { draft: templateDraft(input), source: "template", model: null, ms: Date.now() - started, reason: "Daily estimate AI limit reached" };
  }
  try {
    const res = await generateText({
      model: VISION_MODEL(),
      system: SYSTEM(input.profile, input.business),
      messages: [{
        role: "user",
        content: [
          { type: "text", text: `Service requested: ${input.service || "not specified"}\nHomeowner's note: ${input.message || "(none)"}\n\nCost sheet (SKU | item | unit):\n${sheetForPrompt(input.sheet)}\n\n${input.photos.length ? `${input.photos.length} photo(s) attached.` : "No photos attached; scope from the note alone and set confidence to low."}` },
          ...input.photos.slice(0, 3).map((p) => ({ type: "file" as const, data: p.bytes, mediaType: p.contentType })),
        ],
      }],
      output: Output.object({ schema }),
      abortSignal: AbortSignal.timeout(60_000),
      maxRetries: 1,
      providerOptions: {
        gateway: { models: VISION_FALLBACKS(), user: input.ctx.orgId, tags: [`tenant:${input.ctx.tenantId}`, "feature:estimate-scope"] },
        // If a reasoning model ends up serving the call, keep its thinking short.
        openai: { reasoningEffort: "low" },
      },
    });
    const draft = tidyDraft(schema.parse(res.output));
    if (!draft) throw new Error("Model returned an empty scope");
    const meta = res.providerMetadata as { gateway?: { routing?: { resolvedProviderApiModelId?: string } } } | undefined;
    const model = meta?.gateway?.routing?.resolvedProviderApiModelId || res.response?.modelId || VISION_MODEL();
    await logGeneration(input.ctx, model, true, false, Date.now() - started, res.usage?.inputTokens, res.usage?.outputTokens);
    return { draft, source: "ai", model, ms: Date.now() - started };
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 200) : "model error";
    await logGeneration(input.ctx, null, false, true, Date.now() - started);
    return { draft: templateDraft(input), source: "template", model: null, ms: Date.now() - started, reason };
  }
}

export type RenderResult = { bytes: Uint8Array; contentType: string; model: string } | { error: string };

/** Redraws the customer's own photo with the plan applied. One retry on a second model. */
export async function renderConcept(input: { photo: Photo; prompt: string; ctx: { orgId: string; tenantId: string } }): Promise<RenderResult> {
  if (!gatewayAvailable()) return { error: "AI Gateway not configured" };
  if ((await estimateBudgetLeft(input.ctx.orgId)) <= 0) return { error: "Daily estimate AI limit reached" };
  let last = "no image returned";
  const instruction = `Edit this photo. ${input.prompt}\n\nKeep the building, the camera position, the street, the sky and the lighting unchanged. Do not add people, vehicles, text, logos or watermarks. Return only the edited photo.`;
  const gatewayOptions = { user: input.ctx.orgId, tags: [`tenant:${input.ctx.tenantId}`, "feature:estimate-render"] };
  for (const model of [RENDER_MODEL(), ...RENDER_FALLBACKS()]) {
    const started = Date.now();
    try {
      if (isChatImageModel(model)) {
        const res = await generateText({
          model,
          messages: [{ role: "user", content: [{ type: "text", text: instruction }, { type: "file", data: input.photo.bytes, mediaType: input.photo.contentType }] }],
          abortSignal: AbortSignal.timeout(90_000),
          maxRetries: 1,
          providerOptions: { gateway: gatewayOptions, google: { responseModalities: ["TEXT", "IMAGE"] } },
        });
        const file = res.files.find((f) => f.mediaType.startsWith("image/"));
        await logGeneration(input.ctx, model, Boolean(file), false, Date.now() - started, res.usage?.inputTokens, res.usage?.outputTokens);
        if (file) return { ...(await compress(file.uint8Array, file.mediaType)), model };
      } else {
        // Image-edit call: the customer's photo goes in as the reference image.
        const res = await generateImage({
          model: gateway.imageModel(model),
          prompt: { text: instruction, images: [input.photo.bytes] },
          abortSignal: AbortSignal.timeout(90_000),
          maxRetries: 1,
          providerOptions: { gateway: gatewayOptions },
        });
        const image = res.images[0];
        await logGeneration(input.ctx, model, Boolean(image), false, Date.now() - started);
        if (image) return { ...(await compress(image.uint8Array, image.mediaType)), model };
      }
    } catch (err) {
      last = err instanceof Error ? err.message.slice(0, 200) : "image model error";
      await logGeneration(input.ctx, model, false, false, Date.now() - started);
    }
  }
  return { error: last };
}

/** Image models return multi-megabyte PNGs. Re-encode for the web; if sharp isn't available, keep the original. */
async function compress(bytes: Uint8Array, contentType: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    return { bytes: new Uint8Array(out), contentType: "image/jpeg" };
  } catch {
    return { bytes, contentType };
  }
}

async function logGeneration(ctx: { orgId: string; tenantId: string }, model: string | null, ok: boolean, template: boolean, ms: number, inTok?: number, outTok?: number) {
  await query(
    `insert into ai_generations (id, org_id, tenant_id, model, ok, used_fallback_template, input_tokens, output_tokens, ms, feature)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'estimate')`,
    [newId("gen"), ctx.orgId, ctx.tenantId, model, ok, template, inTok ?? null, outTok ?? null, ms],
  ).catch(() => undefined);
}

// ---------- Deterministic fallback ----------
// If every model is down, the lead still gets a real, priced first estimate:
// a standard scope for the requested service, clearly labeled as a template.

// First match wins, so order matters: specific requests ("tankless water
// heater", "ceiling fan", "river rock") come before the broad packages, and
// routine work comes before installs ("lawn mowing" must never become new sod).
// Every item a customer could plausibly ask for by name maps to a package that
// includes it; pure components (install kits, underlayment, permits) are only
// priced inside the packages that need them.
type Line = { sku: string; qty: number; why: string };
const BEDS = (mulch: string): Line[] => [
  { sku: "BED-PREP", qty: 2, why: "Typical front bed, about 200 sq ft" },
  { sku: "SOIL-BED", qty: 1, why: "Top up tired bed soil" },
  { sku: "PLANT-3G", qty: 8, why: "Foundation shrubs every 3 to 4 ft" },
  { sku: "PLANT-1G", qty: 14, why: "Perennial color along the front edge" },
  { sku: mulch, qty: 2, why: "200 sq ft at 3 in deep" },
  { sku: "EDGE-STEEL", qty: 4, why: "About 40 ft of bed edge" },
];
const SOD = (sku: string): Line[] => [
  { sku, qty: 2, why: "About 900 sq ft of thin lawn" },
  { sku: "COMPOST", qty: 2, why: "Top-dress before laying sod" },
  { sku: "HAUL", qty: 1, why: "Old turf removal" },
];
// A family groups a broad rule with the more specific rules that refine it
// (tank -> tankless heater, hardwood -> cedar mulch). A note can only refine
// within a family, so unrelated words in it can't swap the job.
const TEMPLATE_SCOPES: [RegExp, Line[], family?: string][] = [
  // ---- Landscaping
  [/mow|lawn (care|maintenance|service)|weekly lawn|yard maintenance/i, [{ sku: "MOW-VISIT", qty: 4, why: "First month of weekly visits" }]],
  [/perennial|groundcover|annuals?\b|seasonal color/i, [{ sku: "BED-PREP", qty: 1, why: "Loosen and weed about 100 sq ft" }, { sku: "PLANT-1G", qty: 24, why: "Color planted about 12 in apart" }, { sku: "MULCH-HW", qty: 1, why: "Mulch the new planting" }]],
  [/clean ?-?ups?|leaf|leaves|seasonal/i, [{ sku: "TRIM-HR", qty: 3, why: "Half-day cleanup for a typical lot" }, { sku: "HAUL", qty: 1, why: "Debris haul-off" }]],
  [/landscape light|path light|low-?voltage|outdoor light/i, [{ sku: "LIGHT-PATH", qty: 6, why: "Lights every 6 to 8 ft along a walk" }]],
  [/limestone|stone edging|rock edging/i, [{ sku: "EDGE-STONE", qty: 40, why: "About 40 ft of bed edge" }], "edging"],
  [/edging/i, [{ sku: "EDGE-STEEL", qty: 6, why: "About 60 ft of bed edge" }], "edging"],
  [/weed barrier|landscape fabric|\bfabric\b/i, [{ sku: "FABRIC", qty: 2, why: "About 200 sq ft under rock or mulch" }, { sku: "MULCH-HW", qty: 2, why: "Cover the fabric" }]],
  [/river rock|rock bed|xeriscap|dry creek/i, [{ sku: "FABRIC", qty: 2, why: "About 200 sq ft under the rock" }, { sku: "ROCK-RIVER", qty: 2, why: "2 to 3 in deep over 200 sq ft" }, { sku: "EDGE-STEEL", qty: 4, why: "Hold the rock in place" }]],
  [/decomposed granite|\bdg\b/i, [{ sku: "GRANITE-DG", qty: 3, why: "About 200 sq ft, 3 in deep, compacted" }, { sku: "EDGE-STEEL", qty: 4, why: "Hold the edges" }]],
  // Trimming before planting: "tree and shrub trimming" is maintenance.
  [/trim|prun/i, [{ sku: "TRIM-HR", qty: 3, why: "Half-day trim for a typical lot" }, { sku: "HAUL", qty: 1, why: "Brush haul-off" }]],
  [/30[- ]?gal/i, [{ sku: "TREE-30G", qty: 1, why: "One larger shade tree" }, { sku: "COMPOST", qty: 0.5, why: "Amend the planting hole" }, { sku: "MULCH-HW", qty: 0.5, why: "Mulch ring" }], "tree"],
  [/tree (planting|install)|plant(ing)? (a |new )?trees?|new trees?|^trees?\b/i, [{ sku: "TREE-15G", qty: 2, why: "Two shade or ornamental trees" }, { sku: "COMPOST", qty: 0.5, why: "Amend the planting holes" }, { sku: "MULCH-HW", qty: 0.5, why: "Mulch rings" }], "tree"],
  [/ornamental grass/i, [{ sku: "PLANT-5G", qty: 6, why: "Grasses about 3 ft apart" }, { sku: "MULCH-HW", qty: 1, why: "Mulch the new planting" }]],
  [/shrub (planting|install)|plant(ing)? shrubs|new shrubs|^shrubs?\b/i, [{ sku: "BED-PREP", qty: 1, why: "Prep about 100 sq ft" }, { sku: "PLANT-3G", qty: 8, why: "Shrubs every 3 to 4 ft" }, { sku: "MULCH-HW", qty: 1, why: "Mulch the new planting" }]],
  [/cedar/i, BEDS("MULCH-CEDAR"), "beds"],
  [/mulch|bed|flower|plant|garden|native|landscap|curb|refresh|design/i, BEDS("MULCH-HW"), "beds"],
  [/bermuda/i, SOD("SOD-BERM"), "sod"],
  [/compost|top-?dress/i, [{ sku: "COMPOST", qty: 2, why: "About 1/4 in over a typical lawn" }]],
  [/sod|turf|lawn|grass/i, SOD("SOD-STAUG"), "sod"],
  [/irrigat|sprinkler|drip/i, [{ sku: "IRR-HEAD", qty: 4, why: "Typical repair visit" }, { sku: "DRIP-ZONE", qty: 1, why: "Convert front beds to drip" }]],
  [/tree|shrub|trim|prun/i, [{ sku: "TRIM-HR", qty: 3, why: "Half-day trim for a typical lot" }, { sku: "HAUL", qty: 1, why: "Brush haul-off" }]],
  [/stone|path|patio|hardscape|flagstone|walkway/i, [{ sku: "FLAG-OK", qty: 1, why: "About 100 sq ft of path" }, { sku: "GRANITE-DG", qty: 1.5, why: "Base and joints" }, { sku: "EDGE-STEEL", qty: 4, why: "Hold the path edges" }]],
  [/haul|debris|junk|dump/i, [{ sku: "HAUL", qty: 1, why: "One load" }]],
  // ---- Plumbing
  [/tankless/i, [{ sku: "WH-TANKLESS", qty: 1, why: "Whole-house tankless unit" }, { sku: "WH-KIT", qty: 1, why: "New lines, valve and pan" }, { sku: "WH-HAUL", qty: 1, why: "Remove the old tank" }], "heater"],
  [/50[- ]?gal/i, [{ sku: "WH-50G", qty: 1, why: "Like-for-like 50 gal replacement" }, { sku: "WH-KIT", qty: 1, why: "New lines, valve and pan" }, { sku: "WH-HAUL", qty: 1, why: "Remove the old tank" }], "heater"],
  [/heater|tank/i, [{ sku: "WH-40G", qty: 1, why: "Like-for-like 40 gal replacement" }, { sku: "WH-KIT", qty: 1, why: "New lines, valve and pan" }, { sku: "WH-HAUL", qty: 1, why: "Remove the old tank" }], "heater"],
  [/re-?pip/i, [{ sku: "SERVICE-CALL", qty: 1, why: "Walk the existing lines" }, { sku: "PEX-10", qty: 12, why: "About 120 ft for a partial repipe" }, { sku: "VALVE-SHUT", qty: 4, why: "New stops at each fixture" }]],
  [/shut-?off|\bvalves?\b/i, [{ sku: "SERVICE-CALL", qty: 1, why: "Visit" }, { sku: "VALVE-SHUT", qty: 2, why: "Replace the old stops" }]],
  [/camera/i, [{ sku: "CAM-INSPECT", qty: 1, why: "Camera the line and record it" }]],
  [/leak|pipe/i, [{ sku: "SERVICE-CALL", qty: 1, why: "Find the source" }, { sku: "LEAK-REPAIR", qty: 1, why: "One accessible repair" }]],
  [/drain|clog|sewer/i, [{ sku: "DRAIN-CLEAR", qty: 1, why: "Clear one line" }, { sku: "CAM-INSPECT", qty: 1, why: "Confirm the cause" }]],
  [/toilet/i, [{ sku: "TOILET", qty: 1, why: "One toilet, set and sealed" }, { sku: "VALVE-SHUT", qty: 1, why: "New stop valve" }], "fixture"],
  [/disposal/i, [{ sku: "DISPOSAL", qty: 1, why: "One 1/2 HP disposal" }], "fixture"],
  [/fixture|faucet|sink/i, [{ sku: "FAUCET", qty: 1, why: "One fixture" }, { sku: "VALVE-SHUT", qty: 2, why: "Replace old stops while we're there" }], "fixture"],
  // ---- Roofing. Specific repairs first; a whole new roof needs explicit wording,
  // and "a few missing shingles" must never fall through to a replacement.
  [/tarp|emergency/i, [{ sku: "TARP", qty: 1, why: "Cover the damaged area until the repair" }, { sku: "INSPECT", qty: 1, why: "Document the damage" }], "roof-repair"],
  [/flashing|pipe boot/i, [{ sku: "FLASH", qty: 2, why: "Reseal the flashing and one boot" }], "roof-repair"],
  [/\bvents?\b/i, [{ sku: "VENT", qty: 2, why: "Replace two vents" }], "roof-repair"],
  [/^(roof )?inspections?\b|inspection only/i, [{ sku: "INSPECT", qty: 1, why: "Document every slope with photos" }]],
  [/storm|hail|missing|damage|repair|patch|inspect/i, [{ sku: "INSPECT", qty: 1, why: "Document every slope" }, { sku: "SHINGLE-REPAIR", qty: 1, why: "Replace damaged shingles" }], "roof-repair"],
  [/replace(ment)?\b.*roof|roof\b.*replace|new roof|re-?roof|full roof|whole roof|tear-?off/i, [
    { sku: "TEAROFF", qty: 24, why: "Typical 2,400 sq ft roof" }, { sku: "UNDERLAY", qty: 24, why: "Full deck" },
    { sku: "ROOF-SQ", qty: 24, why: "Full deck" }, { sku: "RIDGE", qty: 6, why: "About 60 ft of ridge" },
  ]],
  [/roof|shingle/i, [{ sku: "INSPECT", qty: 1, why: "Document every slope" }, { sku: "SHINGLE-REPAIR", qty: 1, why: "Replace damaged shingles" }], "roof-repair"],
  [/gutter/i, [{ sku: "GUTTER", qty: 120, why: "Typical eave length" }]],
  // ---- Electrical
  [/fan.*light|light.*fan/i, [{ sku: "FAN", qty: 1, why: "One ceiling fan, customer supplied" }, { sku: "LIGHT-CAN", qty: 4, why: "One room of recessed lights" }], "fan"],
  [/\bfans?\b/i, [{ sku: "FAN", qty: 1, why: "One ceiling fan, customer supplied" }], "fan"],
  [/^breakers?\b|breaker (replace|swap)/i, [{ sku: "TROUBLE-HR", qty: 1, why: "Find the bad breaker" }, { sku: "BREAKER", qty: 1, why: "Replace it" }]],
  [/panel|breaker/i, [{ sku: "PANEL-200", qty: 1, why: "Upgrade to 200 amp" }, { sku: "PERMIT", qty: 1, why: "Required for a panel change" }]],
  [/charger|ev\b|circuit/i, [{ sku: "EV-L2", qty: 1, why: "One 240 V circuit" }, { sku: "WIRE-10", qty: 3, why: "About 30 ft from the panel" }, { sku: "PERMIT", qty: 1, why: "Required for a new circuit" }]],
  [/light|fixture|outlet/i, [{ sku: "LIGHT-CAN", qty: 4, why: "One room" }, { sku: "OUTLET-GFCI", qty: 2, why: "Kitchen or bath" }]],
  [/outage|troubleshoot/i, [{ sku: "TROUBLE-HR", qty: 2, why: "Typical diagnosis" }]],
  // ---- General
  [/labor|handyman|\bhours?\b/i, [{ sku: "LABOR-HR", qty: 4, why: "Half a day" }]],
];

function templateDraft(input: { service: string | null; message: string | null; business: string; profile: TradeProfile; sheet: CostItem[] }): EstimateDraft {
  const have = new Set(input.sheet.map((i) => i.sku));
  const match = (text: string | null): { i: number; lines: Line[]; family?: string } | null => {
    if (!text) return null;
    for (const [i, [re, lines, family]] of TEMPLATE_SCOPES.entries()) {
      if (!re.test(text)) continue;
      const usable = lines.filter((l) => have.has(l.sku));
      if (usable.length) return { i, lines: usable, family };
    }
    return null;
  };
  // The service the customer picked decides the package. The note is used when
  // the service matches nothing, or to refine it within the same family: a more
  // specific rule (earlier in the list) for the same kind of job, like a
  // tankless heater under "Water heaters". Unrelated words in the note ("the
  // panel is 25 feet away") can't swap an EV charger for a panel upgrade.
  const byService = match(input.service);
  const byNote = match(input.message);
  let scope: Line[] = byService?.lines ?? [];
  if (!byService) scope = byNote?.lines ?? [];
  else if (byNote && byService.family && byNote.family === byService.family && byNote.i < byService.i) scope = byNote.lines;
  if (!scope.length) {
    const first = input.sheet.find((i) => /visit|call|inspect|hour/i.test(`${i.name} ${i.unit}`)) ?? input.sheet[0];
    scope = [{ sku: first.sku, qty: 1, why: "Start with a visit to scope the job" }];
  }
  const what = input.service || `your ${input.profile.noun}`;
  return {
    usable: true,
    summary: `Thanks for the photos. Here's a standard first scope for ${what.toLowerCase()} so you have real numbers right away. ${input.business} will tighten it up after seeing the ${input.profile.noun} in person.`,
    observations: ["Photos received and saved with your request", "Scope below is the standard package for this service"],
    concept: {
      title: input.service ? `${input.service}: standard scope` : "Standard first scope",
      description: `A typical ${what.toLowerCase()} job for a home in this area, priced line by line from the current cost sheet. Quantities are placeholders until someone has measured.`,
    },
    scope,
    assumptions: ["Quantities are typical for the service, not measured from your photos", "Final price is confirmed on a site visit"],
    renderPrompt: "",
    confidence: "low",
  };
}

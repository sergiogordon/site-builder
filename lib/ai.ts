import { generateText, Output } from "ai";
import { SiteContentSchema, templateContent, type OnboardingAnswers, type SiteContent } from "./content";
import { query, newId } from "./db";
import { quotaLeft, reserveAiCall } from "./quota";
import { replaceDraft } from "./versions";

export type DraftResult = {
  content: SiteContent;
  source: "ai" | "template";
  model?: string;
  ms: number;
  reason?: string;
};

export const DRAFT_SYSTEM = `You write websites for small local service businesses (landscapers, plumbers, roofers).
Write plain, warm, specific copy a homeowner trusts. Rules:
- Use ONLY facts in the owner's answers. Never invent licenses, certifications, years in business, awards, prices, discounts, guarantees, review counts or staff names.
- Do not include phone numbers, emails, addresses or hours in any field; the site adds those from the owner's records.
- Mention the service area naturally. No hype words like "best", "#1", "unmatched".
- Pick the closest icon for each service from the allowed list.`;

export function draftPrompt(a: Pick<OnboardingAnswers, "businessName" | "trade" | "serviceArea" | "services" | "difference">) {
  return `Owner's answers:
Business name: ${a.businessName}
Trade: ${a.trade}
Service area: ${a.serviceArea}
Main services: ${a.services}
What makes them different: ${a.difference}`;
}

export function draftModels() {
  return {
    primary: process.env.AI_PRIMARY_MODEL || "openai/gpt-5-mini",
    fallbacks: (process.env.AI_FALLBACK_MODELS || "deepseek/deepseek-v4-flash").split(",").map((s) => s.trim()).filter(Boolean),
  };
}

export function draftGatewayAvailable() {
  return process.env.AI_FORCE_FALLBACK !== "1" && Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);
}

/** Replaces any unpublished draft for the tenant (one atomic statement) and records where it came from. */
export async function saveDraft(ctx: { orgId: string; tenantId: string }, r: DraftResult, tokens?: { input?: number; output?: number }) {
  await replaceDraft(ctx.tenantId, JSON.stringify(r.content), r.source === "ai" ? `ai:${r.model ?? ""}` : "template");
  await logGeneration(ctx, r, r.source === "ai", tokens?.input, tokens?.output);
}

export const DAILY_AI_LIMIT_PER_ORG = 12;

/** Read-only peek for friendly early errors. The real gate is reserveDraftCall, taken right before a model runs. */
export async function aiBudgetLeft(orgId: string) {
  return quotaLeft(orgId, "draft", DAILY_AI_LIMIT_PER_ORG);
}

/**
 * Atomically reserves one drafting call (the org's allowance, plus the shared
 * pool for anonymous sandboxes). Call it immediately before generating.
 */
export function reserveDraftCall(orgId: string) {
  return reserveAiCall(orgId, "draft", DAILY_AI_LIMIT_PER_ORG);
}

/**
 * Owner answers -> typed site JSON via AI SDK + AI Gateway.
 * - Structured output validated against a Zod schema (bad JSON never reaches the DB).
 * - Gateway fallback models if the primary provider fails.
 * - Hard timeout; on any failure a deterministic template fills the draft, so
 *   onboarding never dead-ends.
 * - Tagged per tenant so Gateway usage shows AI cost per business.
 */
export async function draftSite(a: OnboardingAnswers, ctx: { orgId: string; tenantId?: string }): Promise<DraftResult> {
  const started = Date.now();
  const primary = process.env.AI_PRIMARY_MODEL || "openai/gpt-5-mini";
  const fallbacks = (process.env.AI_FALLBACK_MODELS || "deepseek/deepseek-v4-flash")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const canCallGateway = Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL);

  let result: DraftResult;
  if (!canCallGateway || process.env.AI_FORCE_FALLBACK === "1") {
    result = { content: templateContent(a), source: "template", ms: Date.now() - started, reason: "AI Gateway not configured" };
  } else if (!(await reserveDraftCall(ctx.orgId))) {
    result = { content: templateContent(a), source: "template", ms: Date.now() - started, reason: "Daily AI limit reached" };
  } else {
    try {
      const res = await generateText({
        model: primary,
        system: DRAFT_SYSTEM,
        prompt: draftPrompt(a),
        output: Output.object({ schema: SiteContentSchema }),
        abortSignal: AbortSignal.timeout(25_000),
        maxRetries: 1,
        providerOptions: {
          gateway: {
            models: fallbacks,
            user: ctx.orgId,
            tags: [`tenant:${ctx.tenantId ?? "new"}`, "feature:onboarding"],
          },
        },
      });
      const content = SiteContentSchema.parse(res.output);
      const meta = res.providerMetadata as { gateway?: { routing?: { finalProvider?: string; resolvedProviderApiModelId?: string } } } | undefined;
      result = {
        content,
        source: "ai",
        model: meta?.gateway?.routing?.resolvedProviderApiModelId || res.response?.modelId || primary,
        ms: Date.now() - started,
      };
      await logGeneration(ctx, result, true, res.usage?.inputTokens, res.usage?.outputTokens);
      return result;
    } catch (err) {
      result = {
        content: templateContent(a),
        source: "template",
        ms: Date.now() - started,
        reason: err instanceof Error ? err.message.slice(0, 160) : "model error",
      };
    }
  }
  await logGeneration(ctx, result, false);
  return result;
}

async function logGeneration(
  ctx: { orgId: string; tenantId?: string },
  r: DraftResult,
  ok: boolean,
  inputTokens?: number,
  outputTokens?: number,
) {
  await query(
    `insert into ai_generations (id, org_id, tenant_id, model, ok, used_fallback_template, input_tokens, output_tokens, ms, feature)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft')`,
    [newId("gen"), ctx.orgId, ctx.tenantId ?? null, r.model ?? null, ok, r.source === "template", inputTokens ?? null, outputTokens ?? null, r.ms],
  ).catch(() => undefined);
}

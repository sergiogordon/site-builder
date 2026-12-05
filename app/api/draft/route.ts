import { createTextStreamResponse, Output, streamText, toTextStream } from "ai";
import { z } from "zod";
import { getSession, tenantForSession } from "@/lib/auth";
import { DRAFT_SYSTEM, draftGatewayAvailable, draftModels, draftPrompt, reserveDraftCall, saveDraft } from "@/lib/ai";
import { OnboardingSchema, SiteContentSchema, templateContent } from "@/lib/content";

export const maxDuration = 60;

const Body = z.object({ tenantId: z.string().min(3).max(40), answers: OnboardingSchema });

/**
 * Streams a site draft as it is written (AI SDK streamText + Output.object,
 * consumed by useObject in the browser).
 *
 * - The same Zod schema types the stream, validates the final JSON here, and
 *   backs the editor. Anything that fails validation is replaced by the template.
 * - Gateway fallback models cover a provider outage; a hard timeout covers a slow one.
 * - The draft is saved server-side when the stream finishes, so closing the tab
 *   mid-stream never loses it.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return new Response("Sign in.", { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Bad request", { status: 400 });
  const { tenantId, answers } = parsed.data;
  const t = await tenantForSession(tenantId, session);
  if (!t) return new Response("Not found", { status: 404 });
  const ctx = { orgId: session.orgId, tenantId: t.id };
  const started = Date.now();

  // Same daily cap as onboarding and "Regenerate", but reserved atomically
  // before any model runs, so parallel requests can't all slip under it.
  if (draftGatewayAvailable() && !(await reserveDraftCall(session.orgId))) {
    return new Response("Daily AI limit reached for this account.", { status: 429 });
  }

  if (!draftGatewayAvailable()) {
    // No model configured (local development): send the template in one piece.
    // It is labeled as a template in the editor; nothing pretends to be streaming.
    const content = templateContent(answers);
    await saveDraft(ctx, { content, source: "template", ms: 0, reason: "AI Gateway not configured" });
    return new Response(JSON.stringify(content), { headers: { "content-type": "text/plain; charset=utf-8", "x-draft-source": "template" } });
  }

  const { primary, fallbacks } = draftModels();
  const result = streamText({
    model: primary,
    system: DRAFT_SYSTEM,
    prompt: draftPrompt(answers),
    output: Output.object({ schema: SiteContentSchema }),
    abortSignal: AbortSignal.timeout(45_000),
    maxRetries: 1,
    providerOptions: { gateway: { models: fallbacks, user: session.orgId, tags: [`tenant:${t.id}`, "feature:onboarding"] } },
    onFinish: async ({ text, usage, response, providerMetadata }) => {
      let json: unknown = null;
      try { json = JSON.parse(text); } catch { /* handled below */ }
      const ok = SiteContentSchema.safeParse(json);
      const meta = providerMetadata as { gateway?: { routing?: { resolvedProviderApiModelId?: string } } } | undefined;
      if (ok.success) {
        await saveDraft(ctx, { content: ok.data, source: "ai", model: meta?.gateway?.routing?.resolvedProviderApiModelId || response?.modelId || primary, ms: Date.now() - started }, { input: usage?.inputTokens, output: usage?.outputTokens });
      } else {
        await saveDraft(ctx, { content: templateContent(answers), source: "template", ms: Date.now() - started, reason: "model output failed schema validation" });
      }
    },
    onError: async () => {
      await saveDraft(ctx, { content: templateContent(answers), source: "template", ms: Date.now() - started, reason: "model error" }).catch(() => undefined);
    },
  });
  return createTextStreamResponse({ stream: toTextStream({ stream: result.stream }), headers: { "x-draft-source": "ai" } });
}

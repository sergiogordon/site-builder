import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DESIGN, priceDesign } from "../lib/concierge/design";

test("a no-contact demo quote keeps Eve’s price through delivery and replay", async () => {
  process.env.PGLITE_DIR = "memory://";
  process.env.AI_FORCE_FALLBACK = "1";
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  const { query } = await import("../lib/db");
  const { createQuoteOnce } = await import("../lib/quote-idempotency");
  const { quoteFollowUp } = await import("../workflows/quote-follow-up");
  const { markEstimateFailed } = await import("../workflows/steps/estimate");
  const tenantId = "t_demo_brazos";
  await query("insert into tenants (id, slug, business_name, trade, service_area, phone, org_id, instant_estimates) values ($1,'test-yard','B','landscaping','Waco','555-0100','org_q',true) on conflict (id) do nothing", [tenantId]);
  const design = { ...DEFAULT_DESIGN, area: 370 };
  const { id } = await createQuoteOnce({
    tenantId, name: "Demo", phone: "", email: null, service: null, message: "Front bed",
    address: null, design, token: "demo-workflow-token-1234567890", idempotencyKey: "demo-workflow-key",
  });
  for (let run = 0; run < 2; run++) {
    assert.equal((await quoteFollowUp(id)).outcome, "demo-complete");
    // A late error must never overwrite a delivered estimate.
    await markEstimateFailed(id);
    const rows = await query<{ estimate_status: string; pricing: unknown }>(
      "select q.estimate_status, e.pricing from quote_requests q join estimates e on e.quote_id=q.id where q.id=$1", [id],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].estimate_status, "sent");
    assert.deepEqual(rows[0].pricing, priceDesign(design));
  }
});

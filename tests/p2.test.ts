import { test, before } from "node:test";
import assert from "node:assert/strict";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
(process.env as Record<string, string>).NODE_ENV = "test";

let q: typeof import("../lib/db");
let quota: typeof import("../lib/quota");
let versions: typeof import("../lib/versions");
let cost: typeof import("../lib/estimate/cost-write");
let routing: typeof import("../lib/routing");
let notify: typeof import("../lib/notify");

before(async () => {
  q = await import("../lib/db");
  quota = await import("../lib/quota");
  versions = await import("../lib/versions");
  cost = await import("../lib/estimate/cost-write");
  routing = await import("../lib/routing");
  notify = await import("../lib/notify");
  for (const id of ["p1", "p2", "p3"]) {
    await q.query("insert into tenants (id, slug, business_name, trade, service_area, phone, org_id) values ($1,$1,'B','landscaping','Waco','555-0100','org_x')", [id]);
  }
});

const rev = async (col: "content_rev" | "cost_rev", id: string) => (await q.one<Record<string, number>>(`select ${col} from tenants where id=$1`, [id]))![col];

test("quota: parallel reservations never exceed the limit", async () => {
  const results = await Promise.all(Array.from({ length: 12 }, () => quota.reserveQuota("org_a", "draft", 5)));
  assert.equal(results.filter(Boolean).length, 5);
  assert.equal(await quota.quotaLeft("org_a", "draft", 5), 0);
  assert.equal(await quota.reserveQuota("org_a", "draft", 5), false);
});

test("quota: sandbox orgs share a global pool, the demo org does not", async () => {
  process.env.SANDBOX_DAILY_DRAFTS = "3";
  const grants = [];
  for (let i = 0; i < 6; i++) grants.push(await quota.reserveAiCall(`org_sbx_${i}`, "draft", 12));
  assert.deepEqual(grants, [true, true, true, false, false, false]);
  // A refused sandbox call gives its own allowance back.
  assert.equal(await quota.quotaLeft("org_sbx_5", "draft", 12), 12);
  assert.equal(await quota.reserveAiCall("org_demo_agency", "draft", 12), true);
  delete process.env.SANDBOX_DAILY_DRAFTS;
});

test("quota: sandbox signups are capped per caller", async () => {
  process.env.SANDBOX_SIGNUPS_PER_IP = "2";
  const r = [];
  for (let i = 0; i < 4; i++) r.push(await quota.reserveSandboxSignup("same-ip"));
  assert.deepEqual(r, [true, true, false, false]);
  assert.equal(await quota.reserveSandboxSignup("other-ip"), true);
  delete process.env.SANDBOX_SIGNUPS_PER_IP;
});

test("draft: one row per tenant, and a stale editor revision is refused", async () => {
  const r0 = await rev("content_rev", "p1");
  assert.ok(await versions.replaceDraft("p1", JSON.stringify({ n: 1 }), "manual", r0));
  // Same base revision again (a second tab) must lose.
  assert.equal(await versions.replaceDraft("p1", JSON.stringify({ n: "stale" }), "manual", r0), false);
  assert.equal(await versions.publishContent("p1", JSON.stringify({ n: "stale" }), r0), false);
  // System writers (AI) replace without a base, in parallel, still leaving one draft.
  await Promise.all([1, 2, 3].map((n) => versions.replaceDraft("p1", JSON.stringify({ ai: n }), "ai:x")));
  const drafts = await q.query("select 1 from site_versions where tenant_id='p1' and status='draft'");
  assert.equal(drafts.length, 1);
  // The editor that loaded before the AI draft landed can no longer publish over it.
  assert.equal(await versions.publishContent("p1", JSON.stringify({ n: "old editor" }), r0 + 1), false);
  const r1 = await rev("content_rev", "p1");
  assert.ok(await versions.publishContent("p1", JSON.stringify({ n: "ok" }), r1));
  assert.equal(await rev("content_rev", "p1"), r1 + 1);
});

test("cost sheet: a stale save changes nothing, a current one applies and bumps the revision", async () => {
  const rows = (name: string) => [{ sku: "A-1", name, category: "Materials", unit: "each", unitCost: 5, laborMin: 10 }];
  const rates = { laborRate: 50, markupPct: 10, supplier: "S" };
  const r0 = await rev("cost_rev", "p2");
  assert.equal(await cost.replaceCostSheet("p2", rows("first"), rates, r0), true);
  assert.equal(await cost.replaceCostSheet("p2", rows("second, stale"), rates, r0), false);
  const item = await q.one<{ name: string }>("select name from cost_items where tenant_id='p2' and sku='A-1'");
  assert.equal(item?.name, "first");
  assert.equal(await rev("cost_rev", "p2"), r0 + 1);
});

test("routing: a custom host routes only for a verified claim, never from an unverified row", async () => {
  await q.query("insert into domains (id, tenant_id, hostname, kind, verified, verify_token) values ('d1','p3','shop.example.net','custom',false,'tok')");
  const info = { kind: "custom" as const, host: "shop.example.net" };
  assert.equal(await routing.resolveTenant(info), null);
  await q.query("update domains set verified = true where id = 'd1'");
  // resolveTenant memoizes for 15s; use a fresh host for the positive case.
  await q.query("insert into domains (id, tenant_id, hostname, kind, verified, verify_token) values ('d2','p3','ok.example.net','custom',true,'tok2')");
  assert.deepEqual(await routing.resolveTenant({ kind: "custom", host: "ok.example.net" }), { id: "p3", source: "database" });
});

test("notify: an email failure retries first, then falls back to the inbox instead of throwing", async () => {
  process.env.RESEND_API_KEY = "k";
  process.env.EMAIL_FROM = "a@b.test";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("down", { status: 500 })) as typeof fetch;
  try {
    await q.query("insert into quote_requests (id, tenant_id, name, phone) values ('q1','p1','N','555')");
    const msg = { tenantId: "p1", quoteId: "q1", kind: "estimate" as const, to: "c@d.test", subject: "s", body: "b" };
    await assert.rejects(() => notify.notifyOwner(msg), notify.EmailDeliveryError);
    // The row is already in the inbox while the email is pending.
    assert.equal((await q.query("select 1 from outbox where quote_id='q1' and kind='estimate'")).length, 1);
    assert.equal(await notify.notifyOwner(msg, { final: true }), "inbox");
    const row = await q.one<{ delivered_via: string; delivered_at: string | null }>("select delivered_via, delivered_at from outbox where quote_id='q1'");
    assert.equal(row?.delivered_via, "inbox");
    assert.ok(row?.delivered_at);
    assert.equal(await notify.notifyOwner(msg, { final: true }), "duplicate");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
  }
});

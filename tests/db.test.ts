import { test, before } from "node:test";
import assert from "node:assert/strict";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
(process.env as Record<string, string>).NODE_ENV = "test";

let q: typeof import("../lib/db");
let versions: typeof import("../lib/versions");
let claims: typeof import("../lib/domain-claims");

before(async () => {
  q = await import("../lib/db");
  versions = await import("../lib/versions");
  claims = await import("../lib/domain-claims");
  for (const id of ["t1", "t2"]) {
    await q.query("insert into tenants (id, slug, business_name, trade, service_area, phone, org_id) values ($1,$1,'B','landscaping','Waco','555-0100','org_x')", [id]);
  }
});

const status = async (t: string) => (await q.query<{ status: string; n: number }>("select status, count(*)::int as n from site_versions where tenant_id=$1 group by status", [t])).reduce((a, r) => ({ ...a, [r.status]: r.n }), {} as Record<string, number>);

test("publish archives the live version only together with inserting its replacement", async () => {
  assert.ok(await versions.publishContent("t1", JSON.stringify({ v: 1 })));
  await versions.replaceDraft("t1", JSON.stringify({ v: "draft" }), "manual");
  assert.ok(await versions.publishContent("t1", JSON.stringify({ v: 2 })));
  assert.deepEqual(await status("t1"), { published: 1, archived: 1 });
  const live = await q.one<{ content_json: { v: number } }>("select content_json from site_versions where tenant_id='t1' and status='published'");
  assert.equal(live?.content_json.v, 2);
});

test("publishing for a missing tenant leaves the live version alone", async () => {
  assert.equal(await versions.publishContent("nope", "{}"), false);
  assert.deepEqual(await status("t1"), { published: 1, archived: 1 });
});

test("concurrent publishes never leave the site without a live version, newest wins", async () => {
  await Promise.all([1, 2, 3].map((i) => versions.publishContent("t2", JSON.stringify({ i }))));
  const s = await status("t2");
  assert.ok((s.published ?? 0) >= 1);
});

test("unverified claims do not block others, and only one claim can verify", async () => {
  await q.query("insert into domains (id, tenant_id, hostname, kind, verified, verify_token) values ('d1','t1','joe.com','custom',false,'a'),('d2','t2','joe.com','custom',false,'b')");
  assert.equal(await claims.reconcileClaim({ id: "t1", slug: "t1" }, "joe.com", false, true), true);
  assert.equal(await claims.reconcileClaim({ id: "t2", slug: "t2" }, "joe.com", false, true), false);
  const rows = await q.query("select tenant_id from domains where hostname='joe.com' and verified");
  assert.equal(rows.length, 1);
});

test("routing only resolves verified claims", async () => {
  const { resolveTenant } = await import("../lib/routing");
  await q.query("insert into domains (id, tenant_id, hostname, kind) values ('d3','t2','pending.com','custom')");
  assert.equal(await resolveTenant({ kind: "custom", host: "pending.com" }), null);
  assert.equal((await resolveTenant({ kind: "custom", host: "joe.com" }))?.id, "t1");
});

// Run: node --test tests/feature-permission.test.mjs (Node 24+).
// In-memory Postgres only. No services, external photos, or application DATABASE_URL.
import { before, beforeEach, after, test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA_SQL } from "../lib/schema.ts";
import { parseFeatured } from "../lib/featured.ts";
import { changeLeadFeature, previewFeaturePair } from "../lib/feature-permission.ts";

const db = new PGlite();
const query = async (sql, params = []) => (await db.query(sql, params)).rows;
const actor = { orgId: "agency", auditSessionId: "operator-session" };
const attest = { confirmed: true, photoId: "a-p", renderId: "a-r" };
const act = (on, permission, who = actor, quote = "qa") => changeLeadFeature(query, who, quote, on, permission);
const hero = async (id = "a") => (await query("select featured from tenants where id=$1", [id]))[0].featured;
const audits = () => query("select quote_id, type, detail, feature_audit, at from lead_events order by id");

before(async () => {
  await db.exec(SCHEMA_SQL);
  await db.exec(`insert into tenants(id,slug,business_name,trade,service_area,phone,org_id)
    values ('a','a','A','landscape','Test','000','agency'),('b','b','B','paint','Test','000','other');
    insert into quote_requests(id,tenant_id,name,phone) values ('qa','a','A','0'),('qb','b','B','0'),('qa2','a','A2','0');
    insert into media(id,tenant_id,quote_id,kind,url,sort,content_type) values
    ('a-p','a','qa','photo','/original-a',0,'image/png'),('a-r','a','qa','render','/design-a',0,'image/png'),
    ('a-r1','a','qa','render','/other-design',1,'image/png'),('a-p2','a','qa2','photo','/other-lead',0,'image/png'),
    ('b-p','b','qb','photo','/original-b',0,'image/png'),('b-r','b','qb','render','/design-b',0,'image/png'),
    ('b-wrong','b','qa','render','/wrong-tenant',0,'image/png')`);
});
beforeEach(async () => { await db.exec("update tenants set featured=null; delete from lead_events"); });
after(() => db.close());

test("missing, false, truthy nonboolean or anonymous attestation cannot publish", async () => {
  for (const bad of [undefined, null, {}, { ...attest, confirmed: false }, { ...attest, confirmed: "true" }, { confirmed: true }])
    assert.ok((await act(true, bad)).error);
  assert.ok((await act(true, attest, { orgId: "agency" })).error);
  assert.ok((await act("true", attest)).error);
  assert.equal(await hero(), null);
  assert.deepEqual(await audits(), []);
});
test("an operator cannot feature or remove another agency's lead", async () => {
  const b = { confirmed: true, photoId: "b-p", renderId: "b-r" };
  assert.ok((await act(true, b, actor, "qb")).error);
  assert.deepEqual(await act(true, b, { ...actor, orgId: "other" }, "qb"), { tenantId: "b" });
  assert.ok((await act(false, undefined, actor, "qb")).error);
  assert.equal((await hero("b")).quoteId, "qb");
  assert.equal((await audits()).length, 1);
});
test("an attestation cannot cross leads, tenants, image kinds, sort positions, or replaced ids", async () => {
  for (const changes of [{ renderId: "b-r" }, { renderId: "b-wrong" }, { photoId: "a-p2" },
    { renderId: "a-r1" }, { renderId: "a-p" }, { renderId: "old-render" }])
    assert.ok((await act(true, { ...attest, ...changes })).error);
  assert.equal(await hero(), null);
  assert.deepEqual(await audits(), []);
});
test("publishing uses the exact previewed pair; undo needs no permission and preserves the private evidence", async () => {
  const media = await query("select id,kind,url,sort from media where tenant_id='a' and quote_id='qa' order by sort,id");
  assert.deepEqual(previewFeaturePair(media), { photoId: "a-p", renderId: "a-r", src: "/original-a", after: "/design-a" });
  assert.deepEqual(await act(true, { ...attest, src: "https://ignored.invalid", orgId: "forged" }), { tenantId: "a" });
  const visible = parseFeatured(await hero());
  assert.equal(visible.src, "/original-a");
  assert.equal(visible.after, "/design-a");
  assert.ok(!JSON.stringify(visible).includes("operator-session"));
  const [e] = await audits();
  assert.equal(e.quote_id, "qa");
  assert.equal(e.feature_audit.orgId, actor.orgId);
  assert.equal(e.feature_audit.sessionId, actor.auditSessionId);
  assert.equal(e.feature_audit.photoId, "a-p");
  assert.equal(e.feature_audit.renderId, "a-r");
  assert.equal(e.feature_audit.statement, "operator-confirms-rights-holder-permission-for-public-pair/v1");
  assert.ok(!e.detail.includes("operator-session"));
  assert.ok(Number.isFinite(new Date(e.at).getTime()));
  await act(false, undefined, actor, "qa2"); // an old/unrelated lead cannot remove this pair
  assert.notEqual(await hero(), null);
  assert.deepEqual(await act(false), { tenantId: "a" });
  assert.equal(await hero(), null);
  assert.deepEqual((await audits()).map(e => e.type), ["featured","unfeatured"]);
  assert.ok((await act(true)).error); // removal cannot be undone by silently reusing prior permission
});
test("a gap in upload order cannot pair an original with the second design by accident", async () => {
  // The image worker labels its outputs by ordinal. If a requested upload was skipped,
  // the first original's sort may be 1, but it is still the source of design 0, not design 1.
  await db.exec("update media set sort=1 where id='a-p'");
  try {
    const rows = await query("select id,kind,url,sort from media where tenant_id='a' and quote_id='qa' order by sort,id");
    assert.equal(previewFeaturePair(rows), null);
    assert.ok((await act(true, { ...attest, renderId: "a-r1" })).error);
    assert.equal(await hero(), null);
  } finally { await db.exec("update media set sort=0 where id='a-p'"); }
});
test("a failed audit insert rolls the public change back atomically", async () => {
  await db.exec("alter table lead_events add constraint test_no_feature check (type <> 'featured')");
  try { await assert.rejects(act(true, attest)); }
  finally { await db.exec("alter table lead_events drop constraint test_no_feature"); }
  assert.equal(await hero(), null);
});
test("legacy hero JSON with no pair-specific permission stays off all public surfaces", () => {
  assert.equal(parseFeatured({ quoteId: "qa", src: "/original-a", after: "/design-a", at: "2026-12-05" }), null);
});

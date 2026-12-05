import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
// @ts-expect-error plain JS worker
import worker from "../crm-mock/worker.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const env0 = { OIDC_ISSUER: "https://oidc.test/team", OIDC_AUDIENCE: "https://aud.test/team", OIDC_PROJECT_ID: "prj_1" };

function token(environment?: string) {
  const head = b64({ alg: "RS256", kid: "k1" });
  const body = b64({ iss: env0.OIDC_ISSUER, aud: env0.OIDC_AUDIENCE, project_id: "prj_1", exp: Math.floor(Date.now() / 1000) + 600, ...(environment ? { environment } : {}) });
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(privateKey).toString("base64url");
  return `${head}.${body}.${sig}`;
}

function kv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string, t?: string) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)!) : m.get(k)) : null),
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

const call = (env: unknown, path: string, method: string, tok: string, body?: unknown, extra: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://crm.test${path}`, { method, headers: { authorization: `Bearer ${tok}`, "idempotency-key": "abc123", "content-type": "application/json", ...extra }, body: body ? JSON.stringify(body) : undefined }), env) as Promise<Response>;

test("crm worker: preview tokens are sandboxed, production tokens are not", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as typeof fetch;
  try {
    const LEADS = kv();
    const env = { ...env0, LEADS };
    // Production writes to the production namespace and may flip the outage switch.
    assert.equal((await call(env, "/leads", "POST", token("production"), { name: "Prod" })).status, 201);
    assert.equal((await call(env, "/admin/outage", "POST", token("production"), { on: true })).status, 200);
    // While production is in an outage, preview traffic is neither blocked by it nor allowed to change it.
    assert.equal((await call(env, "/leads", "POST", token("preview"), { name: "Prev" }, { "idempotency-key": "prev1" })).status, 201);
    assert.equal((await call(env, "/admin/outage", "POST", token("preview"), { on: false })).status, 403);
    assert.equal((await call(env, "/admin/outage", "POST", token(), { on: false })).status, 403); // no claim = least privilege
    assert.ok(LEADS.m.has("flag:outage"));
    // Preview reads only its own leads.
    const list = (await (await call(env, "/leads", "GET", token("preview"))).json()) as { leads: { name: string }[] };
    assert.deepEqual(list.leads.map((l) => l.name), ["Prev"]);
    assert.ok([...LEADS.m.keys()].some((k) => k.startsWith("preview-lead:")));
    assert.equal((await call(env, "/leads", "POST", "garbage", {})).status, 401);
  } finally {
    globalThis.fetch = realFetch;
  }
});

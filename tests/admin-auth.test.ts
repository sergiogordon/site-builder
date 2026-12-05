import { test } from "node:test";
import assert from "node:assert/strict";
import { requireAdmin } from "../lib/admin-auth";

const req = (auth?: string) => new Request("http://x.test/api/admin/selftest", { headers: auth ? { authorization: auth } : {} });
const SECRET = "a-long-random-admin-secret-1234";

test("admin routes fail closed without a valid ADMIN_SECRET", async () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { ...env };
  try {
    env.NODE_ENV = "production";
    delete env.ADMIN_SECRET;
    assert.equal(requireAdmin(req("Bearer ")!)?.status, 401);
    assert.equal(requireAdmin(req())?.status, 401);
    env.ADMIN_SECRET = "dev-admin";
    assert.equal(requireAdmin(req("Bearer dev-admin"))?.status, 401);
    env.ADMIN_SECRET = SECRET;
    assert.equal(requireAdmin(req())?.status, 401);
    assert.equal(requireAdmin(req("Bearer nope"))?.status, 401);
    assert.equal(requireAdmin(req(`Bearer ${SECRET}`)), null);
  } finally {
    Object.assign(env, saved);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { authSecret, readSecret, isPlaceholderSecret, isLocalDev } from "../lib/secrets";

const prod = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
const preview = { NODE_ENV: "development", VERCEL_ENV: "preview" } as NodeJS.ProcessEnv;
const dev = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
const OLD_SAMPLE = "dev-secret-change-me-dev-secret-change-me";

test("missing AUTH_SECRET fails closed in production and preview", () => {
  assert.throws(() => authSecret(prod));
  assert.throws(() => authSecret(preview));
});

test("the old sample and the new placeholder are refused outside local dev", () => {
  for (const env of [prod, preview]) {
    assert.throws(() => authSecret({ ...env, AUTH_SECRET: OLD_SAMPLE }));
    assert.throws(() => authSecret({ ...env, AUTH_SECRET: "replace-me-run-openssl-rand-base64-32" }));
  }
});

test("short secrets are refused outside local dev, long random ones accepted", () => {
  assert.throws(() => authSecret({ ...prod, AUTH_SECRET: "short" }));
  const good = "k3Jx9vQ2mPz8Lw4Rt7YbN1cHd6FsUeA0";
  assert.equal(authSecret({ ...prod, AUTH_SECRET: good }), good);
});

test("local dev with no AUTH_SECRET gets a random key, never the old sample", () => {
  const k = authSecret(dev);
  assert.notEqual(k, OLD_SAMPLE);
  assert.ok(k.length >= 32);
  assert.equal(authSecret(dev), k);
});

test("admin and passcode placeholders are rejected in non-dev, accepted locally", () => {
  assert.equal(readSecret("ADMIN_SECRET", { env: { ...prod, ADMIN_SECRET: "dev-admin" } }), null);
  assert.equal(readSecret("DEMO_PASSCODE", { env: { ...preview, DEMO_PASSCODE: "demo" } }), null);
  assert.equal(readSecret("DEMO_PASSCODE", { env: { ...prod, DEMO_PASSCODE: "replace-me-choose-a-passcode" } }), null);
  assert.equal(readSecret("ADMIN_SECRET", { env: { ...dev, ADMIN_SECRET: "dev-admin" } }), "dev-admin");
  assert.ok(isPlaceholderSecret("changeme") && isLocalDev(dev) && !isLocalDev(prod));
});

test("only explicit development is exempt", () => {
  for (const NODE_ENV of ["test", undefined]) {
    const env = { NODE_ENV, AUTH_SECRET: "replace-me-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" } as NodeJS.ProcessEnv;
    assert.throws(() => authSecret(env));
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { appUrl, siteUrl, rootUrl } from "../lib/hosts.ts";

test("a preview with production DNS configured must not send reviewers or form submissions to production", () => {
  const env = { ROOT_DOMAIN: process.env.ROOT_DOMAIN, VERCEL_ENV: process.env.VERCEL_ENV };
  try {
    process.env.ROOT_DOMAIN = "business.example";
    process.env.VERCEL_ENV = "preview";
    assert.equal(siteUrl("brazos-valley"), "/s/brazos-valley");
    assert.equal(siteUrl("new-site", "customer.example"), "/s/new-site");
    assert.equal(appUrl("/sign-in"), "/sign-in");
    assert.equal(rootUrl("/"), "/");
    process.env.VERCEL_ENV = "production";
    assert.equal(siteUrl("brazos-valley"), "https://brazos-valley.business.example");
    assert.equal(siteUrl("new-site", "customer.example"), "https://customer.example");
    assert.equal(appUrl("/sign-in"), "https://app.business.example/sign-in");
  } finally {
    for (const k of ["ROOT_DOMAIN", "VERCEL_ENV"]) {
      if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
    }
  }
});

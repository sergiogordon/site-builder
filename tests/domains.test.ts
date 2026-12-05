import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlatformHost } from "../lib/hosts";

test("platform namespace hostnames are refused", () => {
  const env = { ROOT_DOMAIN: "sites.example.com", PLATFORM_DOMAINS: "career.example.org" } as unknown as NodeJS.ProcessEnv;
  process.env.ROOT_DOMAIN = "sites.example.com";
  for (const h of ["sites.example.com", "app.sites.example.com", "evil.sites.example.com", "x.vercel.app", "cname.vercel-dns.com", "career.example.org", "www.career.example.org", "localhost", "10.0.0.1"]) {
    assert.ok(isPlatformHost(h, env), h);
  }
  for (const h of ["joeslandscaping.com", "www.joeslandscaping.com", "notsites.example.com.evil.io"]) assert.ok(!isPlatformHost(h, env), h);
});

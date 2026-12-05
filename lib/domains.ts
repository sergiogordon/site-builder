import { Vercel } from "@vercel/sdk";

/**
 * Custom domains through the Vercel SDK (projects.addProjectDomain,
 * verifyProjectDomain, domains.getDomainConfig). The owner is only told a
 * domain "works" when Vercel reports it verified AND not misconfigured.
 *
 * The SDK needs a Vercel API token on this deployment (VERCEL_API_TOKEN). Without
 * one, the app still shows the exact DNS records and checks them over public DNS,
 * but can't attach the domain to the project by itself.
 */
export type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string };
export type DomainCheck = {
  attached: boolean;
  verified: boolean;
  misconfigured: boolean;
  records: DnsRecord[];
  mode: "vercel-sdk" | "public-dns";
  note?: string;
};

function client() {
  const token = process.env.VERCEL_API_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID;
  if (!token || !projectId) return null;
  return { sdk: new Vercel({ bearerToken: token }), projectId, teamId: process.env.VERCEL_TEAM_ID };
}

export function isApex(host: string) {
  return host.split(".").length === 2;
}

export function defaultRecords(host: string): DnsRecord[] {
  return isApex(host)
    ? [{ type: "A", name: "@", value: "76.76.21.21" }]
    : [{ type: "CNAME", name: host.split(".")[0], value: "cname.vercel-dns.com" }];
}

export function normalizeHost(input: string) {
  const h = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) return null;
  return h;
}

export async function attachDomain(host: string): Promise<{ attached: boolean; fresh?: boolean; note?: string }> {
  const c = client();
  if (!c) return { attached: false, note: "This deployment has no Vercel API token, so the domain was saved but not attached automatically." };
  try {
    await c.sdk.projects.addProjectDomain({ idOrName: c.projectId, teamId: c.teamId, requestBody: { name: host } });
    return { attached: true, fresh: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/already|in use|exists/i.test(msg)) return { attached: true, note: "Already attached to this project." };
    return { attached: false, note: msg.slice(0, 200) };
  }
}

export async function detachDomain(host: string) {
  const c = client();
  if (!c) return;
  await c.sdk.projects.removeProjectDomain({ idOrName: c.projectId, teamId: c.teamId, domain: host }).catch(() => undefined);
}

/** Ownership challenge: the claimant publishes a TXT record holding their claim's secret token. */
export const CHALLENGE_LABEL = "_sb-verify";
export function challengeValue(token: string) {
  return `sb-verify=${token}`;
}

async function doh(name: string, type: "A" | "CNAME" | "TXT") {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    const data = (await res.json()) as { Answer?: { data: string }[] };
    return (data.Answer ?? []).map((a) => (type === "TXT" ? a.data.replace(/^"|"$/g, "") : a.data.replace(/\.$/, "").toLowerCase()));
  } catch {
    return [];
  }
}

/** True only when the host's TXT challenge record carries this claim's token. */
export async function ownershipProven(host: string, token: string | null | undefined) {
  if (!token) return false;
  return (await doh(`${CHALLENGE_LABEL}.${host}`, "TXT")).includes(challengeValue(token));
}

/** Returns whether the host is already attached to the platform's Vercel project (null: can't tell). */
export async function projectHasDomain(host: string): Promise<boolean | null> {
  const c = client();
  if (!c) return null;
  try {
    await c.sdk.projects.getProjectDomain({ idOrName: c.projectId, domain: host, teamId: c.teamId });
    return true;
  } catch (err) {
    return /not.?found|404/i.test(err instanceof Error ? err.message : String(err)) ? false : null;
  }
}

/**
 * `token` is this claim's secret. A domain only reports verified when its DNS
 * points here AND the TXT challenge proves the claimant controls the zone.
 */
export async function checkDomain(host: string, token?: string | null): Promise<DomainCheck> {
  const check = await checkRouting(host);
  const owned = await ownershipProven(host, token);
  if (!owned && token) check.records.push({ type: "TXT", name: `${CHALLENGE_LABEL}.${host}`, value: challengeValue(token) });
  return { ...check, verified: check.verified && owned };
}

async function checkRouting(host: string): Promise<DomainCheck> {
  const c = client();
  if (c) {
    try {
      const [cfg, dom] = await Promise.all([
        c.sdk.domains.getDomainConfig({ domain: host, teamId: c.teamId, projectIdOrName: c.projectId }),
        c.sdk.projects.getProjectDomain({ idOrName: c.projectId, domain: host, teamId: c.teamId }).catch(() => null),
      ]);
      let verified = Boolean(dom?.verified);
      if (dom && !verified) {
        const v = await c.sdk.projects.verifyProjectDomain({ idOrName: c.projectId, domain: host, teamId: c.teamId }).catch(() => null);
        verified = Boolean(v?.verified);
      }
      const records: DnsRecord[] = [];
      const ip = cfg.recommendedIPv4?.[0]?.value?.[0];
      const cname = cfg.recommendedCNAME?.[0]?.value;
      if (isApex(host) && ip) records.push({ type: "A", name: "@", value: ip });
      else if (cname) records.push({ type: "CNAME", name: host.split(".")[0], value: cname.replace(/\.$/, "") });
      for (const v of dom?.verification ?? []) records.push({ type: v.type as DnsRecord["type"], name: v.domain, value: v.value });
      return {
        attached: Boolean(dom),
        verified,
        misconfigured: cfg.misconfigured,
        records: records.length ? records : defaultRecords(host),
        mode: "vercel-sdk",
      };
    } catch (err) {
      return { attached: false, verified: false, misconfigured: true, records: defaultRecords(host), mode: "vercel-sdk", note: err instanceof Error ? err.message.slice(0, 160) : undefined };
    }
  }
  // No token: check the records ourselves over public DNS.
  const records = defaultRecords(host);
  let ok = false;
  if (isApex(host)) ok = (await doh(host, "A")).includes("76.76.21.21");
  else {
    const cn = await doh(host, "CNAME");
    ok = cn.some((v) => v.endsWith("vercel-dns.com")) || (await doh(host, "A")).includes("76.76.21.21");
  }
  return {
    attached: false,
    // Public DNS alone never verifies: going live also needs Vercel's own verification.
    verified: false,
    misconfigured: !ok,
    records,
    mode: "public-dns",
    note: "Checked over public DNS. Going live needs Vercel verification, which needs a Vercel API token on this deployment.",
  };
}

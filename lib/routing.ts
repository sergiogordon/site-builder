import { query } from "./db";
import type { HostInfo } from "./hosts";

/**
 * Hostname -> tenant lookups for proxy.ts.
 * Fast path: Global Config (Edge Config) keys `subdomain_<slug>` / `domain_<host>`.
 * Fallback: Postgres (the source of truth), memoized per instance for 15s.
 */
export function gcKey(prefix: "subdomain" | "domain", value: string) {
  // Global Config keys allow only [A-Za-z0-9_-]
  return `${prefix}_${value.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;
}

type Hit = { id: string; source: "global-config" | "database" };
const memo = new Map<string, { at: number; hit: Hit | null }>();

async function fromGlobalConfig(key: string): Promise<string | null> {
  if (!process.env.GLOBAL_CONFIG && !process.env.EDGE_CONFIG) return null;
  try {
    const { get } = await import("@vercel/global-config");
    const v = await get<{ id?: string }>(key);
    return v?.id ?? null;
  } catch {
    return null;
  }
}

async function fromDatabase(info: HostInfo): Promise<string | null> {
  if (info.kind === "tenant") {
    const rows = await query<{ id: string }>("select id from tenants where slug = $1", [info.slug]);
    return rows[0]?.id ?? null;
  }
  if (info.kind === "custom") {
    const rows = await query<{ tenant_id: string }>("select tenant_id from domains where hostname = $1 and verified and verify_token is not null and kind = 'custom'", [info.host]);
    return rows[0]?.tenant_id ?? null;
  }
  return null;
}

export async function resolveTenant(info: HostInfo): Promise<Hit | null> {
  if (info.kind !== "tenant" && info.kind !== "custom") return null;
  const key = info.kind === "tenant" ? gcKey("subdomain", info.slug) : gcKey("domain", info.host);
  // Custom hosts are never memoized: every request re-checks the exact hostname against a current verified claim,
  // so removal or revocation takes effect immediately and no two hostnames can share a cache entry.
  if (info.kind === "custom") {
    const db = await fromDatabase(info).catch(() => null);
    return db ? { id: db, source: "database" } : null;
  }
  const cached = memo.get(key);
  if (cached && Date.now() - cached.at < 15_000) return cached.hit;

  // Custom hosts are never trusted from Global Config: only a current verified claim in Postgres routes.
  const gc = info.kind === "tenant" ? await fromGlobalConfig(key) : null;
  let hit: Hit | null = gc ? { id: gc, source: "global-config" } : null;
  if (!hit) {
    const db = await fromDatabase(info).catch(() => null);
    hit = db ? { id: db, source: "database" } : null;
  }
  memo.set(key, { at: Date.now(), hit });
  return hit;
}

/**
 * Writes routing keys to Global Config. Needs a Vercel API token with access to
 * the store; without one we rely on the database fallback and say so in the UI.
 */
export async function syncRouting(
  tenantId: string,
  slug: string,
  customHosts: string[] = [],
  remove: string[] = [],
): Promise<"synced" | "skipped" | "failed"> {
  const token = process.env.VERCEL_API_TOKEN;
  const id = process.env.EDGE_CONFIG_ID;
  if (!token || !id) return "skipped";
  const items = [
    { operation: "upsert", key: gcKey("subdomain", slug), value: { id: tenantId } },
    // Custom hosts are never written: routing for them comes only from verified claims in Postgres.
    void customHosts,
    ...remove.map((h) => ({ operation: "delete", key: gcKey("domain", h) })),
  ];
  const team = process.env.VERCEL_TEAM_ID ? `?teamId=${process.env.VERCEL_TEAM_ID}` : "";
  try {
    const res = await fetch(`https://api.vercel.com/v1/edge-config/${id}/items${team}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    return res.ok ? "synced" : "failed";
  } catch {
    return "failed";
  }
}

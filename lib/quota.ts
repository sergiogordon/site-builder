import { query } from "./db";
import { isSandboxOrg } from "./demo-org";

/**
 * Daily AI allowances, reserved BEFORE a model is called. Each reservation is one
 * atomic upsert (the row lock plus the WHERE re-check decide), so N concurrent
 * requests can never all pass a "count so far" check and overspend.
 * Days are UTC. A reservation is not refunded when the model fails: a failing
 * call still costs money and a retry loop must not become free.
 */
const today = "(now() at time zone 'utc')::date";

export async function reserveQuota(key: string, feature: string, limit: number, cost = 1): Promise<boolean> {
  if (limit < cost) return false;
  const rows = await query(
    `insert into ai_quota (key, feature, day, used) values ($1, $2, ${today}, $4::int)
     on conflict (key, feature, day) do update set used = ai_quota.used + $4::int
       where ai_quota.used + $4::int <= $3::int
     returning used`,
    [key, feature, limit, cost],
  );
  return rows.length > 0;
}

export async function releaseQuota(key: string, feature: string, cost = 1) {
  await query(`update ai_quota set used = greatest(0, used - $3::int) where key = $1 and feature = $2 and day = ${today}`, [key, feature, cost]);
}

export async function quotaLeft(key: string, feature: string, limit: number) {
  const rows = await query<{ used: number }>(`select used from ai_quota where key = $1 and feature = $2 and day = ${today}`, [key, feature]);
  return limit - (rows[0]?.used ?? 0);
}

const num = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 && process.env[name] !== undefined && process.env[name] !== "" ? n : fallback;
};

/** All anonymous sandbox workspaces together share these pools, so spend is capped however many are created. */
export const SANDBOX_POOL_KEY = "__sandbox__";
export const sandboxPoolLimit = (feature: "draft" | "estimate") =>
  feature === "draft" ? num("SANDBOX_DAILY_DRAFTS", 60) : num("SANDBOX_DAILY_ESTIMATE_CALLS", 150);

/**
 * Reserves one AI call for an organization: its own allowance first, then (for
 * sandbox organizations) the shared sandbox pool. True means the call may run.
 */
export async function reserveAiCall(orgId: string, feature: "draft" | "estimate", orgLimit: number): Promise<boolean> {
  if (!(await reserveQuota(orgId, feature, orgLimit))) return false;
  if (isSandboxOrg(orgId) && !(await reserveQuota(SANDBOX_POOL_KEY, feature, sandboxPoolLimit(feature)))) {
    await releaseQuota(orgId, feature);
    return false;
  }
  return true;
}

/** Sandbox creation is capped per caller (hashed IP) and in total per day. */
export async function reserveSandboxSignup(callerKey: string): Promise<boolean> {
  if (!(await reserveQuota(`ip:${callerKey}`, "sandbox_signup", num("SANDBOX_SIGNUPS_PER_IP", 5)))) return false;
  if (!(await reserveQuota(SANDBOX_POOL_KEY, "sandbox_signup", num("SANDBOX_SIGNUPS_PER_DAY", 200)))) {
    await releaseQuota(`ip:${callerKey}`, "sandbox_signup");
    return false;
  }
  return true;
}

import { randomBytes } from "node:crypto";
import { query } from "./db";
import { syncRouting } from "./routing";
import * as vercel from "./domains";

/**
 * A custom-domain claim is inert until proven: it does not route traffic, is
 * not written to Global Config, and does not block anyone else from claiming
 * the same hostname. Only one claim per hostname can ever be verified (partial
 * unique index), and verification needs a TXT token only the claimant sees.
 */
export function newClaimToken() {
  return randomBytes(16).toString("hex");
}

export type Claim = { id: string; hostname: string; verify_token: string | null };

/** Vercel/DNS operations, swappable so tests can interleave them deterministically. */
let ops: Pick<typeof vercel, "attachDomain" | "detachDomain" | "ownershipProven" | "projectHasDomain"> = vercel;
export function _setVercelOps(o: typeof ops | null) {
  ops = o ?? vercel;
}

const LEASE_SECONDS = 30;

/**
 * Per-hostname lease. Attach, verify and remove for one hostname run one at a
 * time, including their Vercel calls (which can't sit inside a database
 * transaction), so no step acts on a state another step is about to change. A
 * lease that is never released expires, so a crashed request can't wedge a host.
 */
async function withHostLock<T>(hostname: string, fn: () => Promise<T>, waitMs: number): Promise<{ ok: true; value: T } | { ok: false }> {
  const holder = newClaimToken();
  const deadline = Date.now() + waitMs;
  for (;;) {
    const got = await query(
      `insert into domain_locks (hostname, holder, expires_at) values ($1, $2, now() + interval '${LEASE_SECONDS} seconds')
       on conflict (hostname) do update set holder = $2, expires_at = now() + interval '${LEASE_SECONDS} seconds' where domain_locks.expires_at < now() returning holder`,
      [hostname, holder],
    );
    if (got.length) break;
    if (Date.now() >= deadline) return { ok: false };
    await new Promise((r) => setTimeout(r, 100));
  }
  try {
    return { ok: true, value: await fn() };
  } finally {
    await query("delete from domain_locks where hostname = $1 and holder = $2", [hostname, holder]).catch(() => undefined);
  }
}

const claimStillExists = async (tenantId: string, c: Claim) =>
  (await query("select 1 from domains where id = $1 and tenant_id = $2 and hostname = $3 and verify_token = $4", [c.id, tenantId, c.hostname, c.verify_token])).length > 0;

/**
 * Detaches a host, then checks whether a verified claim now relies on it. This
 * is one half of a handshake with going live: a verifier that wrote verified=true
 * before this check gets its attachment restored here (and owns it); one that
 * writes later re-checks attachment after its write and sees the detach. Either
 * order, a verified claim is never left routed without an attachment, even when
 * this runs after its lease expired and another holder took over.
 */
async function detachAndHeal(hostname: string) {
  await ops.detachDomain(hostname);
  const live = await query<{ id: string }>("select id from domains where hostname = $1 and verified", [hostname]);
  if (!live.length) return;
  const res = await ops.attachDomain(hostname);
  if (res.fresh) await query("update domains set attached_by_app = true where id = $1", [live[0].id]);
}

/**
 * Must run under the host lease. Once the TXT proof passes, makes sure the host
 * is attached to the Vercel project (only attaching when it is definitely absent)
 * and records attached_by_app for an attachment this call created. Returns
 * whether the proof passed.
 */
async function ensureAttached(tenantId: string, claim: Claim): Promise<boolean> {
  if (!(await ops.ownershipProven(claim.hostname, claim.verify_token))) return false;
  if ((await ops.projectHasDomain(claim.hostname)) === false) {
    const res = await ops.attachDomain(claim.hostname);
    if (res.fresh) {
      const rows = await query(
        "update domains set attached_by_app = true where id = $1 and tenant_id = $2 and hostname = $3 and verify_token = $4 returning id",
        [claim.id, tenantId, claim.hostname, claim.verify_token],
      );
      // The claim vanished while we attached (lease expiry). Pending claims don't need the
      // attachment (they attach after their own proof), so don't leave an unowned one behind.
      if (!rows.length) await detachAndHeal(claim.hostname);
    }
  }
  return true;
}

/** Attaches a proven claim's host to the Vercel project; skipped if another step holds the host. */
export async function attachIfProven(tenantId: string, claim: Claim) {
  await withHostLock(claim.hostname, async () => {
    if (await claimStillExists(tenantId, claim)) await ensureAttached(tenantId, claim);
  }, 2000);
}

/**
 * Applies a fresh check result to the stored claim. Returns whether the claim is
 * now verified. Going live is decided under the host lease and re-confirms, with
 * the lease held, that the claim still exists and the host is attached to the
 * project, because the check result may predate a removal that detached it. An
 * unverified claim never touches routing.
 */
export async function reconcileClaim(t: { id: string; slug: string }, claim: Claim, wasVerified: boolean, live: boolean) {
  const hostname = claim.hostname;
  if (live === wasVerified) return wasVerified;
  if (live) {
    const res = await withHostLock(hostname, async () => {
      if (!(await claimStillExists(t.id, claim))) return false;
      if (!(await ensureAttached(t.id, claim))) return false;
      if ((await ops.projectHasDomain(hostname)) !== true) return false;
      // Another tenant verified this hostname first: the unique index refuses us.
      const rows = await query(
        "update domains set verified = true where id = $1 and tenant_id = $2 and hostname = $3 and verify_token = $4 and verified = false and not exists (select 1 from domains d where d.hostname = $3 and d.verified) returning id",
        [claim.id, t.id, hostname, claim.verify_token],
      ).catch(() => []);
      if (!rows.length) return false;
      // A previous lease holder's detach may complete after our attach check: confirm
      // after the write, and step back to pending if the host is not attached.
      if ((await ops.projectHasDomain(hostname)) !== true) {
        await query("update domains set verified = false where id = $1 and verify_token = $2 and verified", [claim.id, claim.verify_token]);
        await syncRouting(t.id, t.slug, [], [hostname]);
        return false;
      }
      return true;
    }, 5000);
    return res.ok && res.value;
  }
  const rows = await query("update domains set verified = false where id = $1 and tenant_id = $2 and hostname = $3 and verify_token = $4 and verified returning id", [claim.id, t.id, hostname, claim.verify_token]);
  if (rows.length) await syncRouting(t.id, t.slug, [], [hostname]); // clears any legacy key
  return false;
}

/**
 * Removes the tenant's own custom claim and, under the host lease, detaches the
 * host from Vercel only if this app attached it for that claim and no other
 * verified claim relies on it. Returns false if the claim was not removed
 * (not found, or the host is busy: try again).
 */
export async function removeClaim(t: { id: string; slug: string }, hostname: string, platformOwned: boolean) {
  const res = await withHostLock(hostname, async () => {
    const rows = await query<{ verified: boolean; attached_by_app: boolean }>(
      "delete from domains where tenant_id = $1 and hostname = $2 and kind = 'custom' returning verified, attached_by_app", [t.id, hostname]);
    if (!rows.length) return false;
    if (rows[0].verified) await syncRouting(t.id, t.slug, [], [hostname]);
    if (rows[0].attached_by_app && !platformOwned && !(await query("select 1 from domains where hostname = $1 and verified", [hostname])).length) {
      await detachAndHeal(hostname);
    }
    return true;
  }, 10000);
  return res.ok && res.value;
}

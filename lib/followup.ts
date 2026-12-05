import { start } from "workflow/api";
import { query } from "./db";
import { logEvent } from "./leads";
import { quoteFollowUp } from "@/workflows/quote-follow-up";

const CLAIM_SECONDS = 120;

/**
 * Starts the durable follow-up workflow for a saved lead, at most once at a time
 * and until a run id is stored. The claim (a timestamp, taken atomically) stops
 * two callers from starting two runs; if starting fails the claim simply expires
 * and the sweeper (or the next call) tries again, so a lead is never left
 * without a follow-up because one start attempt failed.
 */
export async function startFollowUp(quoteId: string): Promise<"started" | "claimed" | "failed" | "already"> {
  const claimed = await query(
    `update quote_requests set followup_claimed_at = now()
      where id = $1 and workflow_run_id is null
        and (followup_claimed_at is null or followup_claimed_at < now() - ($2::int * interval '1 second'))
      returning id`,
    [quoteId, CLAIM_SECONDS],
  );
  if (!claimed.length) {
    const row = await query<{ workflow_run_id: string | null }>("select workflow_run_id from quote_requests where id = $1", [quoteId]);
    return row[0]?.workflow_run_id ? "already" : "claimed";
  }
  try {
    const run = await start(quoteFollowUp, [quoteId]);
    // Storing the id is best effort: the run exists either way, and a missing id only
    // means the sweeper may try once more (the workflow's own steps are idempotent).
    await query("update quote_requests set workflow_run_id = $1 where id = $2", [run.runId, quoteId]).catch(() => undefined);
    return "started";
  } catch (err) {
    await logEvent(quoteId, "workflow_start_failed", err instanceof Error ? err.message.slice(0, 160) : undefined).catch(() => undefined);
    return "failed";
  }
}

/** Starts follow-ups for leads whose start never completed (older than a minute, no run id). */
export async function sweepStrandedFollowUps(limit = 20) {
  const rows = await query<{ id: string }>(
    `select id from quote_requests
      where workflow_run_id is null and created_at < now() - interval '1 minute'
        and created_at > now() - interval '7 days' and status = 'new'
      order by created_at limit $1`,
    [limit],
  );
  const out = { found: rows.length, started: 0 };
  for (const r of rows) if ((await startFollowUp(r.id)) === "started") out.started++;
  return out;
}

import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { readSecret } from "@/lib/secrets";
import { sweepStrandedFollowUps } from "@/lib/followup";

/**
 * Starts follow-ups that failed to start with the lead. Call it from a cron with
 * `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends that header). Fails closed without a secret.
 */
export async function GET(req: Request) {
  const expected = readSecret("CRON_SECRET", { minLength: 16 }) ?? "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!expected || got.length !== expected.length || !timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await sweepStrandedFollowUps());
}

import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { readSecret } from "./secrets";

/**
 * App-level admin check for /api/admin/*: `Authorization: Bearer <ADMIN_SECRET>`.
 * Fails closed: an unset, placeholder or too-short ADMIN_SECRET (outside local dev)
 * means nobody gets in. Returns a 401 response to send, or null when allowed.
 */
export function requireAdmin(req: Request): NextResponse | null {
  const expected = readSecret("ADMIN_SECRET", { minLength: 16 }) ?? "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ok = expected.length > 0 && got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  return ok ? null : NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

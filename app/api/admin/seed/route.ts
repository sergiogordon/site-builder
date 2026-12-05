import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { timingSafeEqual } from "node:crypto";
import { readSecret } from "@/lib/secrets";
import { seedDemo, DEMO_TENANTS } from "@/lib/seed";
import { syncRouting } from "@/lib/routing";
import { siteKeyTag, tenantTag } from "@/lib/site-data";

/** Resets the demo agency's two businesses. Protected by ADMIN_SECRET (Bearer). */
export async function POST(req: Request) {
  const expected = readSecret("ADMIN_SECRET", { minLength: 16 }) ?? "";
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ok = expected.length > 0 && got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const result = await seedDemo();
  const routing = await Promise.all(DEMO_TENANTS.map((t) => syncRouting(t.id, t.slug)));
  for (const t of DEMO_TENANTS) {
    revalidateTag(tenantTag(t.id), { expire: 0 });
    revalidateTag(siteKeyTag(t.id), { expire: 0 });
    revalidateTag(siteKeyTag(t.slug), { expire: 0 });
  }
  return NextResponse.json({ ok: true, ...result, routing });
}

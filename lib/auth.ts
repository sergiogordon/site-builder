import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { one, newId } from "./db";

/**
 * Session = one organization (an agency workspace). Every dashboard query is
 * scoped by session.orgId; nothing in a URL or header can widen it.
 *
 * Two ways in for the demo:
 *  - "Demo agency" (passcode): the seeded org that owns the two demo businesses.
 *  - "Sandbox": a brand new, empty org per visitor, so anyone can try the
 *    builder without touching the showcase data.
 * The cookie is host-only on the dashboard host, so tenant subdomains can't read it.
 */
export type Session = { orgId: string; orgName: string; kind: "demo" | "sandbox"; auditSessionId?: string };

export const DEMO_ORG_ID = "org_demo_agency";
export const DEMO_ORG_NAME = "Lone Star Local Marketing (demo agency)";
const COOKIE = "sb_session";

function secret() {
  const s = process.env.AUTH_SECRET || (process.env.NODE_ENV !== "production" ? "dev-secret-change-me-dev-secret-change-me" : "");
  if (!s) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function createSession(s: Session) {
  const token = await new SignJWT({ ...s })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (typeof payload.orgId !== "string" || typeof payload.orgName !== "string") return null;
    // Older cookies have no jti. Identify the verified session without storing its bearer token.
    const auditSessionId = typeof payload.jti === "string" ? payload.jti
      : Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
          (byte) => byte.toString(16).padStart(2, "0")).join("");
    return { orgId: payload.orgId, orgName: payload.orgName, auditSessionId, kind: payload.kind === "demo" ? "demo" : "sandbox" };
  } catch {
    return null;
  }
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/sign-in");
  return s;
}

export function newSandboxSession(): Session {
  return { orgId: newId("org"), orgName: "Your sandbox agency", kind: "sandbox" };
}

export type TenantRow = {
  id: string;
  slug: string;
  business_name: string;
  trade: string;
  service_area: string;
  phone: string;
  email: string | null;
  hours: string | null;
  accent: string;
  org_id: string;
  logo_url: string | null;
  follow_up_minutes: number;
  created_at: string;
  launched_at: string | null;
  labor_rate: number | string;
  markup_pct: number | string;
  supplier_name: string | null;
  instant_estimates: boolean;
  pricing_saved_at: string | null;
  featured: unknown;
};

/** The only way dashboard code loads a tenant: by id AND the signed-in org. */
export async function tenantForSession(tenantId: string, session: Session) {
  return one<TenantRow>("select * from tenants where id = $1 and org_id = $2", [tenantId, session.orgId]);
}

import { NextResponse, type NextRequest } from "next/server";
import { classifyHost, isPlatformHost } from "@/lib/hosts";
import { resolveTenant } from "@/lib/routing";

/**
 * Multi-tenant routing (Next.js 16 proxy, run by Vercel as Routing Middleware).
 * 1. Strip any inbound x-tenant-* headers so nobody can spoof a tenant.
 * 2. Classify the host: root, app (dashboard), tenant subdomain or custom domain.
 * 3. Tenant hosts rewrite to /s/<tenantId>/...; unknown hosts rewrite to /not-found.
 * Routing only identifies a tenant. Authorization happens in the dashboard,
 * from the signed-in organization, never from these headers.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) {
    if (key.toLowerCase().startsWith("x-tenant-")) headers.delete(key);
  }

  const info = classifyHost(request.headers.get("host"));

  if (info.kind === "app") {
    if (url.pathname === "/") return NextResponse.redirect(new URL("/dashboard", url));
    return NextResponse.next({ request: { headers } });
  }

  if (info.kind === "root") {
    return NextResponse.next({ request: { headers } });
  }

  // Tenant subdomain or custom domain
  if (url.pathname.startsWith("/dashboard") || url.pathname.startsWith("/sign-in") || url.pathname.startsWith("/preview") || url.pathname.startsWith("/api/admin")) {
    return NextResponse.rewrite(new URL("/not-found", url), { request: { headers } });
  }
  // The customer's estimate page lives at /e/<token> on every host.
  if (url.pathname.startsWith("/e/")) return NextResponse.next({ request: { headers } });
  // A custom host in the platform's own namespace is never a tenant's, whatever a stale row says.
  if (info.kind === "custom" && isPlatformHost(info.host)) {
    return NextResponse.rewrite(new URL("/not-found", url), { request: { headers } });
  }
  // Custom domains route only while a verified claim exists (resolveTenant reads the database for them).
  const hit = await resolveTenant(info);
  if (!hit) {
    return NextResponse.rewrite(new URL("/not-found", url), { request: { headers } });
  }
  headers.set("x-tenant-id", hit.id);
  headers.set("x-tenant-routing", hit.source);
  const target = new URL(`/s/${hit.id}${url.pathname === "/" ? "" : url.pathname}`, url);
  target.search = url.search;
  const res = NextResponse.rewrite(target, { request: { headers } });
  res.headers.set("x-tenant-routing", hit.source);
  return res;
}

export const config = {
  matcher: [
    // Skip Next internals, Workflow endpoints, API routes and shared showcase artwork.
    "/((?!_next/|api/|showcase/|samples/|\\.well-known/workflow/|favicon.ico|robots.txt|[\\w-]+\\.\\w+$).*)",
  ],
};

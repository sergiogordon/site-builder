import { NextResponse, type NextRequest } from "next/server";
import { classifyHost } from "@/lib/hosts";
import { resolveTenant } from "@/lib/routing";

/**
 * Multi-tenant routing (Next.js 16 proxy, run by Vercel as Routing Middleware).
 * 1. Strip any inbound x-tenant-* headers so nobody can spoof a tenant.
 * 2. Classify the host: root, app, tenant subdomain or custom domain.
 * 3. Tenant hosts rewrite to /s/<tenantId>/...; unknown hosts rewrite to /not-found.
 * Routing only identifies a tenant. Never trust these headers for authorization.
 */
export async function proxy(request: NextRequest) {
  const url = request.nextUrl;
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) {
    if (key.toLowerCase().startsWith("x-tenant-")) headers.delete(key);
  }

  const info = classifyHost(request.headers.get("host"));

  if (info.kind === "app") {
    return NextResponse.next({ request: { headers } });
  }

  if (info.kind === "root") {
    return NextResponse.next({ request: { headers } });
  }

  // Tenant subdomain or custom domain
  if (url.pathname.startsWith("/api/admin")) {
    return NextResponse.rewrite(new URL("/not-found", url), { request: { headers } });
  }
  // The customer's estimate page lives at /e/<token> on every host.
  if (url.pathname.startsWith("/e/")) return NextResponse.next({ request: { headers } });
  const hit = await resolveTenant(info);
  if (!hit) {
    // The workspace proxy may forward an internal hostname rather than its public preview alias.
    if (info.kind === "custom" && process.env.NODE_ENV === "development" && process.env.V0_WORKSPACE_ROOT) {
      return NextResponse.next({ request: { headers } });
    }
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
    // Skip Next internals, Workflow endpoints, API routes, the Eve agent (/eve/v1) and shared showcase artwork.
    "/((?!_next/|api/|eve/|showcase/|samples/|\\.well-known/workflow/|favicon.ico|robots.txt|[\\w-]+\\.\\w+$).*)",
  ],
};

/**
 * Host classification shared by proxy.ts and server code.
 *  - root:   the platform's own domain (marketing + presentation, path-mode demo)
 *  - app:    app.<root> (legacy app host; the only host that sets auth cookies)
 *  - tenant: <slug>.<root>
 *  - custom: any other hostname (a business's own domain)
 */
export type HostInfo =
  | { kind: "root"; host: string }
  | { kind: "app"; host: string }
  | { kind: "tenant"; host: string; slug: string }
  | { kind: "custom"; host: string };

export const RESERVED_SLUGS = new Set([
  "app", "www", "api", "admin", "dashboard", "mail", "static", "assets", "s", "status", "help",
]);

const CREWLANDING_ROOT = "crewlanding.sergiogordon.us";
const LEGACY_CREWLANDING_ROOT = "sites.sergiogordon.us";

export function rootDomain() {
  const configured = (process.env.ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "")
    .toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return configured === LEGACY_CREWLANDING_ROOT ? CREWLANDING_ROOT : configured;
}

// Keep previously shared URLs and host-only dashboard sessions working during the rename.
function routingRoots() {
  const root = rootDomain();
  if (!root) return [];
  return root === CREWLANDING_ROOT ? [root, LEGACY_CREWLANDING_ROOT] : [root];
}

export function classifyHost(rawHost: string | null | undefined): HostInfo {
  const host = (rawHost || "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

  // Local development: localhost, app.localhost, <slug>.localhost
  if (host === "localhost" || host === "127.0.0.1") return { kind: "root", host };
  if (host.endsWith(".localhost")) {
    const sub = host.slice(0, -".localhost".length);
    if (sub === "app") return { kind: "app", host };
    if (sub === "www") return { kind: "root", host };
    return { kind: "tenant", host, slug: sub };
  }

  // Vercel deployment URLs (production alias and previews) act as the root in path mode.
  if (host.endsWith(".vercel.app") || host.endsWith(".v0.build")) return { kind: "root", host };

  for (const root of routingRoots()) {
    if (host === root || host === `www.${root}`) return { kind: "root", host };
    if (host === `app.${root}`) return { kind: "app", host };
    if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -(root.length + 1));
      if (!sub.includes(".")) return { kind: "tenant", host, slug: sub };
    }
  }
  return { kind: "custom", host };
}

/**
 * True for any hostname the platform itself owns or serves: the root domain and
 * everything under it, deployment URLs, localhost, Vercel's DNS targets, and any
 * extra hostnames listed in PLATFORM_DOMAINS (comma separated, each also covers
 * its subdomains). Tenants may never claim these as custom domains.
 */
export function isPlatformHost(rawHost: string, env: NodeJS.ProcessEnv = process.env) {
  const host = rawHost.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const roots = [
    ...routingRoots(),
    ...(env.PLATFORM_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()),
    "localhost", "v0.build", "vercel.app", "vercel.dev", "vercel.com", "vercel-dns.com", "vercel-dns-0.com",
  ].filter(Boolean);
  if (/^[\d.]+$/.test(host) || host.includes(":")) return true; // IP literals
  return roots.some((r) => host === r || host.endsWith(`.${r}`));
}

/**
 * Slugs that have their own <slug>.<root> DNS records. There is no wildcard
 * certificate (DNS is on Cloudflare), so every other site is shown and linked by
 * path (/s/<slug> on the root domain), which resolves through the database.
 */
const SUBDOMAIN_SLUGS = new Set(["brazos-valley", "cedar-creek"]);

function usePathMode() {
  return process.env.VERCEL_ENV === "preview" || (process.env.NODE_ENV === "development" && Boolean(process.env.V0_WORKSPACE_ROOT));
}

export function siteUrl(slug: string, customHost?: string | null) {
  // Reviewer actions stay inside the deployment being reviewed, even with production DNS configured.
  if (usePathMode()) return `/s/${slug}`;
  if (customHost) return `https://${customHost}`;
  const root = rootDomain();
  if (root && SUBDOMAIN_SLUGS.has(slug)) return `https://${slug}.${root}`;
  if (root) return `https://${root}/s/${slug}`;
  return `/s/${slug}`;
}

export function rootUrl(path = "/") {
  if (usePathMode()) return path;
  const root = rootDomain();
  return root ? `https://${root}${path}` : path;
}

export function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/\(demo\)/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

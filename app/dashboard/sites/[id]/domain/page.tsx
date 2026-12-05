import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { connection } from "next/server";
import { Globe } from "lucide-react";
import { requireSession, tenantForSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { rootDomain, siteUrl } from "@/lib/hosts";
import { checkDomain } from "@/lib/domains";
import { attachIfProven, newClaimToken, reconcileClaim } from "@/lib/domain-claims";
import { DomainForm, DomainRow } from "./domain-ui";

export default function DomainPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DomainPageContent {...props} />
    </Suspense>
  );
}

async function DomainPageContent({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const s = await requireSession();
  const t = (await tenantForSession(id, s))!;
  let domains = await query<{ id: string; hostname: string; verified: boolean; verify_token: string | null }>("select id, hostname, verified, verify_token from domains where tenant_id = $1 order by created_at", [t.id]);
  // Claims made before ownership tokens existed get one now.
  await Promise.all(domains.filter((d) => !d.verify_token).map((d) => {
    d.verify_token = newClaimToken();
    return query("update domains set verify_token = $3 where tenant_id = $1 and hostname = $2 and verify_token is null", [t.id, d.hostname, d.verify_token]);
  }));
  domains = await query("select id, hostname, verified, verify_token from domains where tenant_id = $1 order by created_at", [t.id]);
  await Promise.all(domains.map((d) => attachIfProven(t.id, d)));
  const checks = await Promise.all(domains.map((d) => checkDomain(d.hostname, d.verify_token)));
  // Keep the stored flag (and routing) in line with what Vercel, DNS and the ownership TXT report right now.
  const live = await Promise.all(domains.map((d, i) => reconcileClaim(t, d, d.verified, checks[i].verified && !checks[i].misconfigured)));
  checks.forEach((c, i) => { if (!live[i]) c.verified = false; });
  const root = rootDomain();

  return (
    <div className="space-y-6">
      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold"><Globe className="size-4" aria-hidden /> Platform address</h2>
        <p className="mt-1 text-sm text-muted-foreground">Every business gets one the moment it publishes. No DNS needed.</p>
        <p className="mt-3 break-all font-mono text-sm">{siteUrl(t.slug).replace(/^https:\/\//, "")}</p>
        {!root && <p className="mt-2 text-xs text-muted-foreground">This deployment has no platform domain set, so sites are served by path.</p>}
      </section>

      <section className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Custom domain</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Point the business&apos;s own domain here. We show the exact record to add at their registrar and only call it live once Vercel reports it verified and not misconfigured.
          </p>
        </div>
        {domains.map((d, i) => (
          <DomainRow key={d.hostname} tenantId={t.id} hostname={d.hostname} check={checks[i]} />
        ))}
        <DomainForm tenantId={t.id} />
      </section>
    </div>
  );
}

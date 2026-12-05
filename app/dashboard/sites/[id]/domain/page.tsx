import { WorkHeading } from "@/components/work-heading";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { connection } from "next/server";
import { Globe } from "lucide-react";
import { requireSession, tenantForSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { rootDomain, siteUrl } from "@/lib/hosts";
import { checkDomain } from "@/lib/domains";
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
  const domains = await query<{ hostname: string; verified: boolean }>("select hostname, verified from domains where tenant_id = $1 order by created_at", [t.id]);
  const checks = await Promise.all(domains.map((d) => checkDomain(d.hostname)));
  // Keep the stored flag in line with what Vercel / DNS report right now.
  await Promise.all(domains.map((d, i) => {
    const live = checks[i].verified && !checks[i].misconfigured;
    return live === d.verified ? null : query("update domains set verified = $3 where tenant_id = $1 and hostname = $2", [t.id, d.hostname, live]);
  }));
  const root = rootDomain();

  return (
    <div className="space-y-6"><WorkHeading title="Web addresses">Use the included address or connect a domain the business owns.</WorkHeading>
      <section className="card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold"><Globe className="size-4" aria-hidden /> Platform address</h2>
        <p className="mt-1 text-sm text-muted-foreground">This address is available when the site is published.</p>
        <p className="mt-3 break-all font-mono text-sm">{siteUrl(t.slug).replace(/^https:\/\//, "")}</p>
        {!root && <p className="mt-2 text-xs text-muted-foreground">This deployment has no platform domain set, so sites are served by path.</p>}
      </section>

      <section className="card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="font-semibold">Custom domain</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Add the domain, copy the DNS record to its provider, then check verification here.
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

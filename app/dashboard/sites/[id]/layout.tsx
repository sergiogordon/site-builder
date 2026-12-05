import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { requireSession, tenantForSession } from "@/lib/auth";
import { one } from "@/lib/db";
import { siteUrl } from "@/lib/hosts";
import { SiteTabs } from "./tabs";

type Props = { children: React.ReactNode; params: Promise<{ id: string }> };

export default function SiteLayout(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SiteLayoutContent {...props} />
    </Suspense>
  );
}

async function SiteLayoutContent({ children, params }: Props) {
  const { id } = await params;
  const s = await requireSession();
  const t = await tenantForSession(id, s);
  if (!t) notFound();
  const live = await one("select 1 from site_versions where tenant_id = $1 and status = 'published'", [t.id]);
  const custom = await one<{ hostname: string }>("select hostname from domains where tenant_id = $1 and verified order by created_at limit 1", [t.id]);
  const url = siteUrl(t.slug, custom?.hostname);
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link className="work-label mb-2 inline-block hover:underline" href="/dashboard">Workspace / Sites</Link><h1 className="work-heading break-words">{t.business_name}</h1>
          <p className="truncate text-sm text-muted-foreground">{t.trade} · {t.service_area}</p>
        </div>
        {live ? (
          <a href={url} target="_blank" rel="noreferrer" className="btn-ghost max-w-full py-2">
            <span className="truncate font-mono text-xs">{url.replace(/^https:\/\//, "")}</span> <ArrowUpRight className="size-4 shrink-0" aria-hidden />
          </a>
        ) : (
          <span className="chip">Not live yet</span>
        )}
      </div>
      <SiteTabs id={t.id} />
      <div className="mt-6">{children}</div>
    </div>
  );
}

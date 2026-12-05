import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowUpRight, ShieldCheck, Clock, Inbox, NotebookPen } from "lucide-react";
import { requireSession, type TenantRow } from "@/lib/auth";
import { query } from "@/lib/db";
import { siteUrl } from "@/lib/hosts";
import { accentOf } from "@/lib/content";
import { LeadBadge, CrmBadge, ago, windowLabel } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";

export default function DashboardHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardHomeContent />
    </Suspense>
  );
}

async function DashboardHomeContent() {
  await connection();
  const s = await requireSession();
  const [sites, leads, stats] = await Promise.all([
    query<TenantRow & { published: boolean; leads_7d: number; open_leads: number }>(
      `select t.*,
              exists (select 1 from site_versions v where v.tenant_id = t.id and v.status = 'published') as published,
              (select count(*)::int from quote_requests q where q.tenant_id = t.id and q.created_at > now() - interval '7 days') as leads_7d,
              (select count(*)::int from quote_requests q where q.tenant_id = t.id and q.status in ('new','overdue')) as open_leads
         from tenants t where t.org_id = $1 order by t.created_at`,
      [s.orgId],
    ),
    query<{ id: string; name: string; service: string | null; status: string; crm_status: string; created_at: string; tenant_id: string; business_name: string }>(
      `select q.id, q.name, q.service, q.status, q.crm_status, q.created_at, q.tenant_id, t.business_name
         from quote_requests q join tenants t on t.id = q.tenant_id
        where t.org_id = $1 order by q.created_at desc limit 8`,
      [s.orgId],
    ),
    query<{ followed: number; total: number; median_min: number | null; bots: number; ai: number }>(
      `select
         (select count(*)::int from quote_requests q join tenants t on t.id=q.tenant_id where t.org_id=$1 and q.status='contacted') as followed,
         (select count(*)::int from quote_requests q join tenants t on t.id=q.tenant_id where t.org_id=$1) as total,
         (select round((percentile_cont(0.5) within group (order by extract(epoch from (q.contacted_at - q.created_at))/60))::numeric, 1)::float
            from quote_requests q join tenants t on t.id=q.tenant_id where t.org_id=$1 and q.contacted_at is not null) as median_min,
         (select count(*)::int from bot_blocks b join tenants t on t.id=b.tenant_id where t.org_id=$1) as bots,
         (select count(*)::int from ai_generations where org_id=$1 and feature='draft' and ok and not used_fallback_template) as ai`,
      [s.orgId],
    ),
  ]);
  const st = stats[0];

  return (
    <div className="space-y-8">
      <AutoRefresh ms={8000} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="work-label mb-2">Agency workspace</p><h1 className="work-heading">Your sites</h1>
          <p className="text-sm text-muted-foreground">{s.orgName}</p>
        </div>
      </div>

      <div className="work-stats grid grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Inbox className="size-4" />} label="Leads followed up" value={`${st?.followed ?? 0} / ${st?.total ?? 0}`} />
        <Stat icon={<Clock className="size-4" />} label="Median time to call back" value={st?.median_min != null ? `${st.median_min} min` : "n/a"} />
        <Stat icon={<ShieldCheck className="size-4" />} label="Spam blocked" value={String(st?.bots ?? 0)} />
        <Stat icon={<NotebookPen className="size-4" />} label="Site drafts written" value={String(st?.ai ?? 0)} />
      </div>

      {sites.length === 0 ? (
        <div className="card flex flex-col items-center px-6 py-14 text-center">
          <NotebookPen className="size-8 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold">No sites yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Start with a business name, its services and an area. Review the first draft before publishing.</p>
          <Link href="/dashboard/new" className="btn-primary mt-5">Create a site</Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sites.map((t) => {
            const a = accentOf(t.accent);
            return (
              <div key={t.id} className="card flex flex-col overflow-hidden">
                <div className="h-1.5" style={{ background: a.hex }} />
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/dashboard/sites/${t.id}`} className="block truncate font-semibold hover:underline">{t.business_name}</Link>
                      <p className="truncate text-sm text-muted-foreground">{t.trade} · {t.service_area}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${t.published ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>
                      {t.published ? "Live" : "Draft"}
                    </span>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-xs text-muted-foreground">Leads 7d</dt><dd className="font-medium">{t.leads_7d}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Open</dt><dd className="font-medium">{t.open_leads}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Follow-up</dt><dd className="font-medium">{windowLabel(t.follow_up_minutes)}</dd></div>
                  </dl>
                  <div className="mt-auto flex items-center gap-2 pt-5">
                    <Link href={`/dashboard/sites/${t.id}`} className="btn-ghost flex-1 py-2">Edit</Link>
                    <Link href={`/dashboard/sites/${t.id}/leads`} className="btn-ghost flex-1 py-2">Leads</Link>
                    {t.published && (
                      <a href={siteUrl(t.slug)} target="_blank" rel="noreferrer" className="btn-ghost min-w-11 px-2.5 py-2" aria-label="Open live site" title="Open live site">
                        <ArrowUpRight className="size-4" aria-hidden />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <section>
        <h2 className="mb-3 work-h2">Latest quote requests</h2>
        {leads.length === 0 ? (
          <p className="card px-5 py-8 text-center text-sm text-muted-foreground">No quote requests yet. Requests from published sites will appear here.</p>
        ) : (
          <ul className="card divide-y divide-line">
            {leads.map((l) => (
              <li key={l.id}>
                <Link href={`/dashboard/sites/${l.tenant_id}/leads#${l.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-panel">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l.name} <span className="font-normal text-muted-foreground">· {l.service || "General"}</span></p>
                    <p className="truncate text-xs text-muted-foreground">{l.business_name} · {ago(l.created_at)}</p>
                  </div>
                  <CrmBadge status={l.crm_status} />
                  <LeadBadge status={l.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon} {label}</div>
      <div className="mt-1.5 text-2xl font-medium tracking-tight tabular-nums">{value}</div>
    </div>
  );
}

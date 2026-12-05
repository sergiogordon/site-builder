import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession, tenantForSession } from "@/lib/auth";
import { one } from "@/lib/db";
import type { SiteContent } from "@/lib/content";
import { Storefront } from "@/components/site/storefront";
import { parseFeatured } from "@/lib/featured";

export async function PreviewInner({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const t = await tenantForSession(id, s);
  if (!t) notFound();
  const v = await one<{ content_json: SiteContent }>(
    "select content_json from site_versions where tenant_id = $1 and status in ('draft','published') order by (status = 'draft') desc, created_at desc limit 1", [t.id]);
  if (!v) notFound();
  const now = new Date().toISOString();
  return (
    <div>
      <aside aria-label="Preview notice" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-950"><strong>Draft preview</strong><span>Not visible to visitors.</span><Link href={`/dashboard/sites/${t.id}`} className="underline underline-offset-4">Return to editor</Link></aside>
      <Storefront preview site={{ tenant: { ...t, featured: parseFeatured(t.featured) }, content: v.content_json, publishedAt: now, renderedAt: now }} />
    </div>
  );
}

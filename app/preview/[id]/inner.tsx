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
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Draft preview. Visitors still see the published version.</div>
      <Storefront preview site={{ tenant: { ...t, featured: parseFeatured(t.featured) }, content: v.content_json, publishedAt: now, renderedAt: now }} />
    </div>
  );
}

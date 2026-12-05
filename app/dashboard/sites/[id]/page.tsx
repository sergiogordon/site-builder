import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { requireSession, tenantForSession } from "@/lib/auth";
import { one } from "@/lib/db";
import type { SiteContent } from "@/lib/content";
import { ContentEditor } from "./content-editor";
import { RegenerateButton } from "./regenerate-button";

export default function ContentPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ drafted?: string; saved?: string; routing?: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ContentPageContent {...props} />
    </Suspense>
  );
}

async function ContentPageContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ drafted?: string; saved?: string; routing?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const s = await requireSession();
  const t = (await tenantForSession(id, s))!;
  const draft = await one<{ content_json: SiteContent; source: string; created_at: string }>(
    "select content_json, source, created_at from site_versions where tenant_id = $1 and status = 'draft' order by created_at desc limit 1", [t.id]);
  const pub = await one<{ content_json: SiteContent; published_at: string }>(
    "select content_json, published_at from site_versions where tenant_id = $1 and status = 'published' order by published_at desc limit 1", [t.id]);
  const current = draft ?? pub;
  const content = (current?.content_json ?? null) as SiteContent | null;

  return (
    <div className="space-y-4">
      {sp.saved === "published" && (
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Published. Only this business&apos;s site was refreshed{sp.routing === "synced" ? "; routing updated in Global Config" : ""}.
        </p>
      )}
      {sp.drafted === "ai" && draft && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          AI drafted this from your answers{draft.source.startsWith("ai:") && draft.source.length > 3 ? ` (${draft.source.slice(3)} via AI Gateway)` : ""}. Read it through, fix anything that isn't right, then publish.
        </p>
      )}
      {sp.drafted === "template" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The AI model didn't answer in time, so this is the template draft built from your answers. You can edit it or try the AI again.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {draft ? "Editing an unpublished draft." : pub ? "No changes since the last publish." : ""}
          {pub && <> Last published {new Date(pub.published_at).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} CT.</>}
        </p>
        <div className="flex gap-2">
          <RegenerateButton tenantId={t.id} />
          <Link href={`/preview/${t.id}`} target="_blank" className="btn-ghost py-2"><ExternalLink className="size-4" aria-hidden /> Preview</Link>
        </div>
      </div>
      {content ? <ContentEditor key={t.content_rev} tenantId={t.id} rev={t.content_rev} content={content} hasDraft={Boolean(draft)} /> : <p className="card p-6 text-sm text-muted-foreground">No content yet.</p>}
    </div>
  );
}

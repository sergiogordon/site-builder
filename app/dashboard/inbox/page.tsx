import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { ago } from "@/components/badges";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { title: "Owner inbox · CrewLanding" };

export default function InboxPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <InboxPageContent />
    </Suspense>
  );
}

async function InboxPageContent() {
  await connection();
  const s = await requireSession();
  const msgs = await query<{ id: string; kind: string; to_addr: string; subject: string; body: string; delivered_via: string; created_at: string; business_name: string }>(
    `select o.*, t.business_name from outbox o join tenants t on t.id = o.tenant_id where t.org_id = $1 order by o.created_at desc limit 50`,
    [s.orgId],
  );
  return (
    <div className="space-y-4">
      <AutoRefresh ms={5000} />
      <div>
        <p className="work-label mb-2">Workspace / Messages</p>
        <h1 className="work-heading">Owner inbox</h1>
        <p className="text-sm text-muted-foreground">New lead notices and callback reminders from your sites. Each message records how it was delivered.</p>
      </div>
      {msgs.length === 0 ? (
        <p className="card px-6 py-12 text-center text-sm text-muted-foreground">Your inbox is clear. The next quote request or overdue callback will appear here.</p>
      ) : (
        <ul className="card divide-y divide-line">
          {msgs.map((m) => (
            <li key={m.id} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{m.subject}</p>
                <span className="text-xs text-muted-foreground">{ago(m.created_at)}</span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                To {m.business_name} · {m.kind === "overdue_nudge" ? "Reminder" : "New lead"} · {m.delivered_via === "email" ? "email + inbox" : "in-app inbox"}
              </p>
              <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm text-foreground/80">{m.body}</pre>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

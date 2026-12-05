import Link from "next/link";
import { Suspense } from "react";
import { LayoutGrid, LogOut, Plus, Inbox } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { signOut } from "@/lib/actions";

export const metadata = { title: "Dashboard · CrewLanding" };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="workspace">
      <a href="#workspace-content" className="skip-link">Skip to workspace</a>
      <Suspense fallback={<TopBar />}>
        <SessionBar />
      </Suspense>
      <main id="workspace-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-11">
        <Suspense fallback={<div className="space-y-3"><div className="h-8 w-48 animate-pulse rounded bg-black/5" /><div className="card h-64 animate-pulse" /></div>}>
          {children}
        </Suspense>
      </main>
    </div>
  );
}

async function SessionBar() {
  const s = await requireSession();
  return <TopBar orgName={s.orgName} kind={s.kind} />;
}

function TopBar({ orgName, kind }: { orgName?: string; kind?: string }) {
  return (
    <header className="work-top sticky top-0 z-20 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link href="/dashboard" aria-label="CrewLanding workspace" className="mr-2 flex items-center gap-2 font-semibold tracking-tight">
          <span className="maker-mark" aria-hidden>C</span>
          <span className="hidden sm:inline">CrewLanding</span>
        </Link>
        <nav aria-label="Workspace" className="flex items-center gap-1 text-sm">
          <Link href="/dashboard" aria-label="Sites" className="flex min-h-11 min-w-11 items-center justify-center sm:justify-start gap-1.5 rounded-md px-3 py-1.5 text-muted-foreground hover:bg-panel hover:text-ink"><LayoutGrid className="size-4" aria-hidden /> <span className="hidden sm:inline">Sites</span></Link>
          <Link href="/dashboard/inbox" aria-label="Owner inbox" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md p-2 text-muted-foreground hover:bg-panel"><Inbox className="size-4" aria-hidden /><span className="hidden sm:inline">Inbox</span></Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {orgName && <span className="hidden max-w-[16rem] truncate text-sm text-muted-foreground md:inline">{orgName}{kind === "sandbox" ? " · sandbox" : ""}</span>}
          <Link href="/dashboard/new" aria-label="New site" className="btn-primary min-w-11 justify-center px-3 py-1.5"><Plus className="size-4" aria-hidden /> <span className="hidden sm:inline">New site</span></Link>
          {orgName && (
            <form action={signOut}>
              <button className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-panel hover:text-ink" aria-label="Sign out" title="Sign out"><LogOut className="size-4" aria-hidden /></button>
            </form>
          )}
        </div>
      </div>
    </header>
  );
}

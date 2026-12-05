import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { EstimateLive } from "@/components/estimate/estimate-live";
import { SiteMark } from "@/components/site/mark";
import { Skeleton } from "@/components/ui/skeleton";
import { estimateViewFor } from "@/lib/estimate/store";
import { logEventOnce } from "@/lib/leads";
import type { Treatment } from "@/lib/trades";

export const metadata: Metadata = { title: "Your estimate", robots: { index: false } };

type Props = { params: Promise<{ token: string }> };

/**
 * The customer's estimate. Opens the moment they submit the form, shows the
 * durable workflow's progress live, then becomes the estimate itself. The same
 * link is what the email carries. The token in the URL is the only credential.
 */
export default function EstimatePage({ params }: Props) {
  return (
    <Suspense fallback={<div aria-busy="true" role="status" className="mx-auto max-w-2xl space-y-4 px-6 pt-24"><span className="sr-only">Loading estimate</span><Skeleton className="h-12 w-3/4" /><Skeleton className="h-64" /></div>}>
      <Estimate params={params} />
    </Suspense>
  );
}

async function Estimate({ params }: Props) {
  await connection();
  const { token } = await params;
  if (!/^[a-z0-9]{20,40}$/.test(token)) notFound();
  const view = await estimateViewFor({ token });
  if (!view) notFound();
  if (view.stage === "sent") await logEventOnce(view.quoteId, "estimate_viewed");
  const treatment = view.business.treatment as Treatment;
  return (
    <div data-theme={treatment} className="min-h-dvh bg-background text-foreground">
      <header className="border-b bg-card/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <span className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight">
            <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground"><SiteMark treatment={treatment} className="size-[18px]" /></span>
            {view.business.name}
          </span>
          <span className="hidden text-sm text-muted-foreground sm:block">{view.customer.service ?? "Estimate"} · requested {new Date(view.createdAt).toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", month: "short", day: "numeric" })}</span>
        </div>
      </header>
      <main id="content"><EstimateLive initial={view} /></main>
    </div>
  );
}

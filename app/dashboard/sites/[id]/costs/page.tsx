import { WorkHeading } from "@/components/work-heading";
import { Suspense } from "react";
import { connection } from "next/server";
import { PageSkeleton } from "@/components/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CostSheetForm } from "@/components/dashboard/cost-sheet-form";
import { requireSession, tenantForSession } from "@/lib/auth";
import { costSheetFor } from "@/lib/estimate/cost-sheet";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; rev?: string }> };

export default function CostsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Costs {...props} />
    </Suspense>
  );
}

async function Costs({ params, searchParams }: Props) {
  await connection();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const s = await requireSession();
  const t = (await tenantForSession(id, s))!;
  const sheet = await costSheetFor(t);
  return (
    <div className="space-y-4"><WorkHeading title="Cost sheet">Set the prices behind new estimates. Previously issued estimates keep their original amounts.</WorkHeading>
      {sp.saved && (
        <Alert variant="ok">
          <AlertTitle>{sp.saved === "reset" ? "Starter list restored." : "Cost sheet saved."}</AlertTitle>
          <AlertDescription>The next estimate is priced from these numbers. Estimates already sent keep the prices they were sent with.</AlertDescription>
        </Alert>
      )}
      {/* key: every save or reset carries a new rev, so the form remounts from the database rows */}
      <CostSheetForm key={`${sp.saved ?? "0"}:${sp.rev ?? ""}`} tenantId={t.id} items={sheet.items} laborRate={sheet.laborRate} markupPct={sheet.markupPct} supplier={sheet.supplier} />
    </div>
  );
}

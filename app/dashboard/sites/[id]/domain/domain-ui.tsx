"use client";

import { useActionState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, Loader2, RefreshCcw, TriangleAlert, X } from "lucide-react";
import { addDomain, removeDomain } from "@/lib/actions";
import type { DomainCheck } from "@/lib/domains";
import { FormMessage, SubmitButton } from "@/components/forms";

export function DomainForm({ tenantId }: { tenantId: string }) {
  const [state, action] = useActionState(addDomain.bind(null, tenantId), undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="hostname" className="sr-only">Domain</label>
        <input id="hostname" name="hostname" required placeholder="www.joeslandscaping.com" className="input font-mono" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <SubmitButton pending="Adding…" className="btn-primary shrink-0">Add domain</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DomainRow({ tenantId, hostname, check }: { tenantId: string; hostname: string; check: DomainCheck }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const live = check.verified && !check.misconfigured;

  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-panel px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {live ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden /> : <TriangleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />}
          <span className="truncate font-mono text-sm">{hostname}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${live ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            {live ? "Live" : check.attached || check.mode === "public-dns" ? "Waiting for ownership proof and DNS" : "Not attached"}
          </span>
        </div>
        <div className="flex gap-1">
          <button className="btn-ghost px-2.5 py-1.5 text-xs" disabled={pending} onClick={() => start(() => router.refresh())}>
            {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCcw className="size-3.5" aria-hidden />} Check again
          </button>
          <button className="rounded-md p-1.5 text-muted-foreground hover:bg-white hover:text-red-600" aria-label={`Remove ${hostname}`}
            onClick={() => { if (confirm(`Remove ${hostname} from this site? Only this site's claim is removed; shared platform domains are never detached.`)) start(() => removeDomain(tenantId, hostname)); }}>
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      {!live && (
        <div className="px-4 py-3">
          <p className="mb-2 text-sm">Add these at the domain&apos;s DNS provider. The domain does not serve this site until the TXT ownership record and DNS both check out:</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground"><tr><th className="py-1 pr-4 font-medium">Type</th><th className="py-1 pr-4 font-medium">Name</th><th className="py-1 font-medium">Value</th></tr></thead>
              <tbody className="font-mono">
                {check.records.map((r) => (
                  <tr key={r.type + r.name + r.value} className="border-t border-line">
                    <td className="py-2 pr-4">{r.type}</td>
                    <td className="py-2 pr-4">{r.name}</td>
                    <td className="py-2">
                      <span className="inline-flex items-center gap-2">{r.value}
                        <button type="button" className="text-muted-foreground hover:text-ink" aria-label="Copy value" onClick={() => navigator.clipboard?.writeText(r.value)}><Copy className="size-3.5" aria-hidden /></button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {check.note && <p className="mt-2 text-xs text-muted-foreground">{check.note}</p>}
        </div>
      )}
    </div>
  );
}

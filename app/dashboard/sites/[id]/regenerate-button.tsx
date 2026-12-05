"use client";

import { useTransition } from "react";
import { Loader2, RefreshCcw } from "lucide-react";
import { regenerateDraft } from "@/lib/actions";

export function RegenerateButton({ tenantId }: { tenantId: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      className="btn-ghost py-2"
      disabled={pending}
      onClick={() => {
        if (confirm("Replace the current draft with a fresh draft? The live site doesn't change until you publish.")) start(() => regenerateDraft(tenantId).then(() => undefined));
      }}
    >
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCcw className="size-4" aria-hidden />} Create a fresh draft
    </button>
  );
}

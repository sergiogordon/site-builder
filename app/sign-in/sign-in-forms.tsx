"use client";

import { useActionState } from "react";
import { ArrowRight, Building2, FlaskConical } from "lucide-react";
import { signInDemo, signInSandbox } from "@/lib/actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export function SignInForms() {
  const [state, action] = useActionState(signInDemo, undefined);
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-[0_10px_32px_-25px_#284837]">
      <form action={signInSandbox} className="border-t-[3px] border-t-primary p-6 sm:p-8">
        <div className="flex items-center gap-2 text-sm font-medium"><FlaskConical className="size-4" aria-hidden /> Personal sandbox</div>
        <p className="mt-1 text-sm text-muted-foreground">Start with an empty workspace. Anything you change stays separate from the shared demo agency.</p>
        <SubmitButton className="btn-primary mt-4 w-full" pending="Creating your workspace…">Start a sandbox <ArrowRight className="size-4" aria-hidden /></SubmitButton>
      </form>
      <form action={action} className="space-y-3 border-t bg-muted/40 p-6 sm:p-8">
        <div className="flex items-center gap-2 text-sm font-medium"><Building2 className="size-4" aria-hidden /> Demo agency</div>
        <p className="text-sm text-muted-foreground">Lone Star Local Marketing, with two demo businesses and their leads.</p>
        <label htmlFor="passcode" className="label">Agency passcode</label>
        <input id="passcode" name="passcode" type="password" required placeholder="Passcode" className="input" autoComplete="current-password" />
        <FormMessage state={state} />
        <SubmitButton className="btn-ghost w-full" pending="Signing in…">Sign in</SubmitButton>
      </form>
    </div>
  );
}

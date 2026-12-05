"use client";

import { useActionState } from "react";
import { ArrowRight, Building2, FlaskConical } from "lucide-react";
import { signInDemo, signInSandbox } from "@/lib/actions";
import { FormMessage, SubmitButton } from "@/components/forms";

export function SignInForms() {
  const [state, action] = useActionState(signInDemo, undefined);
  const [sandboxState, sandboxAction] = useActionState(signInSandbox, undefined);
  return (
    <div className="card divide-y divide-line shadow-sm">
      <form action={sandboxAction} className="p-6">
        <div className="flex items-center gap-2 text-sm font-medium"><FlaskConical className="size-4" aria-hidden /> Try it yourself</div>
        <p className="mt-1 text-sm text-muted-foreground">Get an empty agency workspace and build a site for a made-up business in about two minutes.</p>
        <FormMessage state={sandboxState} />
        <SubmitButton className="btn-primary mt-4 w-full" pending="Creating your workspace…">Start a sandbox <ArrowRight className="size-4" aria-hidden /></SubmitButton>
      </form>
      <form action={action} className="space-y-3 p-6">
        <div className="flex items-center gap-2 text-sm font-medium"><Building2 className="size-4" aria-hidden /> Demo agency</div>
        <p className="text-sm text-muted-foreground">Lone Star Local Marketing, with two demo businesses and their leads.</p>
        <label htmlFor="passcode" className="sr-only">Passcode</label>
        <input id="passcode" name="passcode" type="password" required placeholder="Passcode" className="input" autoComplete="off" />
        <FormMessage state={state} />
        <SubmitButton className="btn-ghost w-full" pending="Signing in…">Sign in</SubmitButton>
      </form>
    </div>
  );
}

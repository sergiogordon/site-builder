"use client";

import { useActionState } from "react";
import { saveSettings } from "@/lib/actions";
import { ACCENTS } from "@/lib/content";
import type { TenantRow } from "@/lib/auth";
import { FormMessage, SubmitButton } from "@/components/forms";

const WINDOWS = [
  { v: 2, l: "2 minutes (demo)" },
  { v: 30, l: "30 minutes" },
  { v: 120, l: "2 hours" },
  { v: 1440, l: "24 hours" },
];

export function SettingsForm({ tenant: t }: { tenant: TenantRow }) {
  const [state, action] = useActionState(saveSettings.bind(null, t.id), undefined);
  const windows = WINDOWS.some((w) => w.v === t.follow_up_minutes) ? WINDOWS : [...WINDOWS, { v: t.follow_up_minutes, l: `${t.follow_up_minutes} minutes` }];
  return (
    <form action={action} className="card space-y-5 p-5 sm:p-6">
      <div>
        <h2 className="work-h2">Business details</h2>
        <p className="text-sm text-muted-foreground">These details appear as entered. Saving updates this business’s live site immediately.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="businessName">Business name</label>
          <input id="businessName" name="businessName" defaultValue={t.business_name} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone</label>
          <input id="phone" name="phone" defaultValue={t.phone} required type="tel" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="hours">Hours</label>
          <input id="hours" name="hours" defaultValue={t.hours ?? ""} className="input" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="serviceArea">Service area</label>
          <input id="serviceArea" name="serviceArea" defaultValue={t.service_area} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="email">Owner email for leads</label>
          <input id="email" name="email" type="email" defaultValue={t.email ?? ""} className="input" placeholder="owner@example.com" />
        </div>
        <div>
          <label className="label" htmlFor="followUpMinutes">Follow-up window</label>
          <select id="followUpMinutes" name="followUpMinutes" defaultValue={t.follow_up_minutes} className="input">
            {windows.map((w) => <option key={w.v} value={w.v}>{w.l}</option>)}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">How long a lead can wait before the owner gets a reminder. Applies to new requests.</p>
        </div>
      </div>
      <fieldset>
        <legend className="label">Accent color</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(ACCENTS).map(([key, a]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm has-[:checked]:border-ink has-[:checked]:ring-2 has-[:checked]:ring-black/5">
              <input type="radio" name="accent" value={key} defaultChecked={t.accent === key} className="sr-only" />
              <span className="size-4 rounded-full" style={{ background: a.hex }} aria-hidden /> {a.name}
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton>Save and update live site</SubmitButton>
    </form>
  );
}

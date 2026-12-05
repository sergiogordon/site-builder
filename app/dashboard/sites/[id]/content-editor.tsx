"use client";

import { useActionState, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveContent } from "@/lib/actions";
import { ICONS, type SiteContent } from "@/lib/content";
import { FormMessage, SubmitButton } from "@/components/forms";

function Field({ label, name, value, max, rows, hint }: { label: string; name: string; value: string; max: number; rows?: number; hint?: string }) {
  const [v, setV] = useState(value);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label className="text-sm font-medium" htmlFor={name}>{label}</label>
        <span className={`text-xs tabular-nums ${v.length > max ? "text-red-600" : "text-muted-foreground"}`}>{v.length}/{max}</span>
      </div>
      {rows ? (
        <textarea id={name} name={name} rows={rows} value={v} onChange={(e) => setV(e.target.value)} className="input" />
      ) : (
        <input id={name} name={name} value={v} onChange={(e) => setV(e.target.value)} className="input" />
      )}
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function ContentEditor({ tenantId, content, hasDraft, rev }: { tenantId: string; content: SiteContent; hasDraft: boolean; rev: number }) {
  const [state, action] = useActionState(saveContent.bind(null, tenantId), undefined);
  const [services, setServices] = useState(content.services.map((s, i) => ({ ...s, key: i })));
  const [faq, setFaq] = useState(content.faq.map((f, i) => ({ ...f, key: i })));

  return (
    <form action={action} className="space-y-4 pb-24">
      {/* The revision this editor was loaded from; a save based on an older one is refused. */}
      <input type="hidden" name="rev" value={state?.rev ?? rev} />
      <Section title="Hero">
        <Field label="Headline" name="headline" value={content.headline} max={80} />
        <Field label="Subhead" name="subhead" value={content.subhead} max={220} rows={2} />
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Field key={i} label={`Reason to choose you ${i + 1}${i === 3 ? " (optional)" : ""}`} name={`differentiators.${i}`} value={content.differentiators[i] ?? ""} max={90} />
          ))}
        </div>
      </Section>

      <Section title="Services">
        <div className="space-y-4">
          {services.map((s, i) => (
            <div key={s.key} className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-[1fr_9rem_auto]">
              <div className="space-y-3 sm:col-span-1">
                <Field label="Service" name={`services.${i}.name`} value={s.name} max={40} />
                <Field label="Description" name={`services.${i}.description`} value={s.description} max={180} rows={2} />
              </div>
              <div>
                <label className="label" htmlFor={`services.${i}.icon`}>Icon</label>
                <select id={`services.${i}.icon`} name={`services.${i}.icon`} defaultValue={s.icon} className="input">
                  {ICONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
                </select>
              </div>
              <div className="flex items-start justify-end">
                <button type="button" disabled={services.length <= 3} onClick={() => setServices(services.filter((x) => x.key !== s.key))}
                  className="rounded-md p-2 text-muted-foreground hover:bg-panel hover:text-red-600 disabled:opacity-30" aria-label={`Remove ${s.name}`}>
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            </div>
          ))}
        </div>
        {services.length < 6 && (
          <button type="button" className="btn-ghost py-2" onClick={() => setServices([...services, { name: "", description: "", icon: "wrench", key: Date.now() }])}>
            <Plus className="size-4" aria-hidden /> Add a service
          </button>
        )}
      </Section>

      <Section title="About">
        <Field label="Heading" name="about.heading" value={content.about.heading} max={60} />
        <Field label="Story" name="about.body" value={content.about.body} max={600} rows={5} />
      </Section>

      <Section title="FAQ">
        {faq.map((f, i) => (
          <div key={f.key} className="space-y-3 rounded-lg border border-line p-3">
            <div className="flex items-start gap-2">
              <div className="flex-1"><Field label={`Question ${i + 1}`} name={`faq.${i}.q`} value={f.q} max={120} /></div>
              <button type="button" disabled={faq.length <= 3} onClick={() => setFaq(faq.filter((x) => x.key !== f.key))}
                className="mt-6 rounded-md p-2 text-muted-foreground hover:bg-panel hover:text-red-600 disabled:opacity-30" aria-label="Remove question">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </div>
            <Field label="Answer" name={`faq.${i}.a`} value={f.a} max={320} rows={2} />
          </div>
        ))}
        {faq.length < 5 && (
          <button type="button" className="btn-ghost py-2" onClick={() => setFaq([...faq, { q: "", a: "", key: Date.now() }])}>
            <Plus className="size-4" aria-hidden /> Add a question
          </button>
        )}
      </Section>

      <Section title="Quote call to action">
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Field label="Heading" name="cta.heading" value={content.cta.heading} max={60} />
          <Field label="Button" name="cta.button" value={content.cta.button} max={28} />
        </div>
        <Field label="Text" name="cta.body" value={content.cta.body} max={200} rows={2} />
      </Section>

      <Section title="Search engines">
        <Field label="Page title" name="seo.title" value={content.seo.title} max={70} />
        <Field label="Description" name="seo.description" value={content.seo.description} max={160} rows={2} />
      </Section>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-6">
          <div className="min-w-0 flex-1"><FormMessage state={state} />{!state && <p className="text-sm text-muted-foreground">{hasDraft ? "Unpublished changes" : "Edit anything, then publish."}</p>}</div>
          <div className="flex gap-2">
            <SubmitButton className="btn-ghost flex-1 sm:flex-none" name="intent" value="draft" pending="Saving…">Save draft</SubmitButton>
            <SubmitButton className="btn-primary flex-1 sm:flex-none" name="intent" value="publish" pending="Publishing…">Publish</SubmitButton>
          </div>
        </div>
      </div>
    </form>
  );
}

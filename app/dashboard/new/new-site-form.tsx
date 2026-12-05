"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useObject } from "@ai-sdk/react";
import { ArrowRight, Check, Construction, Droplets, Leaf, Loader2, ShieldCheck, PenLine, Zap } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ServiceIcon } from "@/components/icon";
import { beginSite, finishSite } from "@/lib/actions";
import { ACCENTS, SiteContentSchema } from "@/lib/content";
import { treatmentFor } from "@/lib/trades";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  { label: "Landscaping", name: "Paluxy Creek Landscapes", icon: Leaf, data: {
    businessName: "Paluxy Creek Landscapes (demo)", trade: "Landscaping", serviceArea: "Godley, Cleburne and Johnson County, TX",
    services: "Native plant beds, sod and lawn renovation, flagstone paths, drip irrigation, seasonal cleanups",
    difference: "Owner designs every job. We use Texas natives that survive August. You see a rendering of your own yard before we start. Same crew start to finish.",
    phone: "(817) 555-0148", hours: "Mon–Sat, 7am–6pm", accent: "forest" } },
  { label: "Plumbing", name: "Nolan River Plumbing", icon: Droplets, data: {
    businessName: "Nolan River Plumbing (demo)", trade: "Plumbing", serviceArea: "Cleburne, Keene and Alvarado, TX",
    services: "Water heater replacement, leak repair, drain cleaning, fixture installs",
    difference: "The price is explained before work starts. Shoe covers every time. The plumber who quotes the job does the job.",
    phone: "(817) 555-0127", hours: "Mon–Fri, 7am–7pm", accent: "ocean" } },
  { label: "Roofing", name: "Pecan Hollow Roofing", icon: Construction, data: {
    businessName: "Pecan Hollow Roofing (demo)", trade: "Roofing", serviceArea: "Weatherford, Aledo and Parker County, TX",
    services: "Roof replacement, storm and hail damage repair, gutter installation, roof inspections",
    difference: "Family crew, not subcontractors. We photograph every part of the roof so you see what we see. Cleanup with a magnet sweep for nails.",
    phone: "(817) 555-0175", hours: "Mon–Sat, 7am–7pm", accent: "slate" } },
  { label: "Electrical", name: "Trinity Spark Electric", icon: Zap, data: {
    businessName: "Trinity Spark Electric (demo)", trade: "Electrician", serviceArea: "Arlington, Grand Prairie and Mansfield, TX",
    services: "Panel upgrades, EV charger installs, ceiling fans and lighting, troubleshooting outages",
    difference: "Same-week appointments. A clear explanation before work starts. We walk through the panel and write down what we find.",
    phone: "(682) 555-0133", hours: "Mon–Fri, 8am–6pm", accent: "clay" } },
] as const;

const EMPTY = { businessName: "", trade: "", serviceArea: "", services: "", difference: "", phone: "", hours: "", email: "", accent: "forest" };
type Answers = typeof EMPTY;

export function NewSiteForm() {
  const router = useRouter();
  const [a, setA] = useState<Answers>(EMPTY);
  const [example, setExample] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<"idle" | "creating" | "writing" | "saving">("idle");
  const tenant = useRef<string | null>(null);
  const answers = useRef<Answers>(EMPTY);
  const started = useRef(0);
  const set = (k: keyof Answers) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setA((p) => ({ ...p, [k]: e.target.value }));

  const { object, submit, isLoading } = useObject({
    api: "/api/draft",
    schema: SiteContentSchema,
    onFinish: async () => {
      // Whatever happened to the stream, the server guarantees a draft exists.
      setPhase("saving");
      const id = tenant.current!;
      const r = await finishSite(id, answers.current);
      router.push(`/dashboard/sites/${id}?drafted=${"source" in r ? r.source : "template"}`);
    },
    onError: async () => {
      const id = tenant.current;
      if (!id) return;
      await finishSite(id, answers.current);
      router.push(`/dashboard/sites/${id}?drafted=template`);
    },
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (phase !== "idle") return;
    setError("");
    setPhase("creating");
    answers.current = a;
    const r = await beginSite(a);
    if ("error" in r) { setError(r.error); setPhase("idle"); return; }
    tenant.current = r.tenantId;
    started.current = Date.now();
    setPhase("writing");
    submit({ tenantId: r.tenantId, answers: a });
  }

  const busy = phase !== "idle";
  const treatment = treatmentFor({ trade: a.trade || "general", business_name: a.businessName });
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start">
      <form onSubmit={onSubmit} className="space-y-4">
        <Card className="gap-3 border-brand/30 bg-brand-soft/40 py-4">
          <CardHeader className="px-4">
            <CardTitle className="text-sm">Start from an example brief</CardTitle>
            <CardDescription>Choose a fictional business to fill the brief, or write your own below.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 px-4 min-[430px]:grid-cols-2">
            {EXAMPLES.map((ex, i) => (
              <button key={ex.label} type="button" disabled={busy} aria-pressed={example === i}
                onClick={() => { setA({ ...EMPTY, ...ex.data }); setExample(i); }}
                className={cn("flex min-w-0 items-center gap-2.5 rounded-lg border bg-card p-2.5 text-left transition-colors hover:border-brand focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none", example === i && "border-brand ring-1 ring-brand")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary text-brand"><ex.icon className="size-4" aria-hidden /></span>
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{ex.name}</span><span className="block text-xs text-muted-foreground">{ex.label}</span></span>
                {example === i && <Check className="ml-auto size-4 shrink-0 text-brand" aria-hidden />}
              </button>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>The business</CardTitle><CardDescription>Who you are and where you work.</CardDescription></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" id="businessName"><Input id="businessName" required minLength={2} maxLength={60} value={a.businessName} onChange={set("businessName")} placeholder="Brazos Valley Landscaping" disabled={busy} /></Field>
            <Field label="Trade" id="trade">
              <Input id="trade" required list="trades" maxLength={40} value={a.trade} onChange={set("trade")} placeholder="Landscaping" disabled={busy} />
              <datalist id="trades">{["Landscaping", "Plumbing", "Roofing", "HVAC", "Electrician", "Pest control", "House cleaning", "Painting", "Fencing", "Pool service"].map((t) => <option key={t} value={t} />)}</datalist>
            </Field>
            <Field label="Service area" id="serviceArea" className="sm:col-span-2"><Input id="serviceArea" required maxLength={80} value={a.serviceArea} onChange={set("serviceArea")} placeholder="Granbury, Godley and Hood County, TX" disabled={busy} /></Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Services and approach</CardTitle><CardDescription>List work the crew actually offers and details a customer should know. Check claims before publishing.</CardDescription></CardHeader>
          <CardContent className="grid gap-4">
            <Field label="Top services, comma separated" id="services"><Textarea id="services" required rows={2} maxLength={300} value={a.services} onChange={set("services")} placeholder="Weekly mowing, flower beds, irrigation repair, tree trimming" disabled={busy} /></Field>
            <Field label="What makes you different?" id="difference"><Textarea id="difference" required rows={3} maxLength={300} value={a.difference} onChange={set("difference")} placeholder="Same crew every visit. Texts the day before. Owner walks every job." disabled={busy} /></Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Contact details</CardTitle><CardDescription>Phone and hours go on the site exactly as typed.</CardDescription></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" id="phone"><Input id="phone" required type="tel" autoComplete="off" value={a.phone} onChange={set("phone")} placeholder="(254) 555-0123" disabled={busy} /></Field>
            <Field label="Hours" id="hours"><Input id="hours" maxLength={60} value={a.hours} onChange={set("hours")} placeholder="Mon–Sat, 7am–6pm" disabled={busy} /></Field>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-sm font-medium">Dashboard color</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries(ACCENTS).map(([key, c]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-sm has-[:checked]:border-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/40">
                    <input type="radio" name="accent" value={key} checked={a.accent === key} onChange={() => setA((p) => ({ ...p, accent: key }))} className="sr-only" disabled={busy} />
                    <span className="size-3.5 rounded-full" style={{ background: c.hex }} aria-hidden /> {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? <><Loader2 className="animate-spin" aria-hidden /> {phase === "creating" ? "Setting up…" : phase === "writing" ? "Writing your site…" : "Opening the editor…"}</> : <><PenLine aria-hidden /> Draft my site <ArrowRight aria-hidden /></>}
          </Button>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-brand" aria-hidden /> Nothing goes live until you publish it.</p>
        </div>
      </form>

      <DraftPreview a={a} object={object} writing={phase === "writing" && isLoading} busy={busy} treatment={treatment} />
    </div>
  );
}

function Field({ label, id, className, children }: { label: string; id: string; className?: string; children: React.ReactNode }) {
  return <div className={cn("space-y-1.5", className)}><Label htmlFor={id}>{label}</Label>{children}</div>;
}

type Partial = ReturnType<typeof useObject<typeof SiteContentSchema>>["object"];

/** The site, appearing as the model writes it. Fields are undefined until their tokens arrive. */
function DraftPreview({ a, object: o, writing, busy, treatment }: { a: Answers; object: Partial; writing: boolean; busy: boolean; treatment: string }) {
  const name = a.businessName.replace(/\s*\(demo\)\s*/i, "") || "Your business";
  const Line = ({ w }: { w: string }) => <span className={cn("block h-3 rounded bg-foreground/8", busy && "animate-pulse", w)} />;
  return (
    <div className="lg:sticky lg:top-20">
      <div className="mb-2 flex items-center justify-between">
        <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Live preview</p>
        {writing ? <Badge variant="brand" className="gap-1.5"><span className="size-1.5 animate-pulse rounded-full bg-current" /> Writing draft</Badge> : <Badge variant="muted">{o ? "Draft written" : "Waiting for your answers"}</Badge>}
      </div>
      <div data-theme={treatment} className="overflow-hidden rounded-xl border bg-background text-foreground shadow-lg shadow-black/5">
        <div className="flex items-center gap-2 border-b bg-card px-4 py-2.5">
          <span className="flex gap-1.5" aria-hidden><i className="size-2.5 rounded-full bg-foreground/15" /><i className="size-2.5 rounded-full bg-foreground/15" /><i className="size-2.5 rounded-full bg-foreground/15" /></span>
          <span className="ml-2 truncate rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">{name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "your-business"}.sites…</span>
        </div>
        <div className="space-y-6 p-6">
          <div>
            <p className="font-mono text-[10px] font-semibold tracking-[0.16em] text-brand uppercase">{a.trade || "Trade"} · {a.serviceArea || "Service area"}</p>
            <h2 className="mt-2 min-h-[2.2em] font-display text-3xl leading-[1.05] font-semibold tracking-tight text-balance">{o?.headline ?? <span className="space-y-2"><Line w="w-11/12 h-6" /><Line w="w-2/3 h-6 mt-2" /></span>}</h2>
            <p className="mt-3 min-h-[3em] text-sm leading-relaxed text-muted-foreground">{o?.subhead ?? <span className="space-y-2"><Line w="w-full" /><Line w="w-4/5 mt-2" /></span>}</p>
            <span className="mt-4 inline-flex h-9 items-center rounded-md bg-brand px-4 text-sm font-medium text-brand-foreground">{o?.cta?.button ?? "Get an estimate"}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(o?.services?.length ? o.services : [undefined, undefined, undefined, undefined]).map((s, i) => (
              <div key={i} className={cn("rounded-lg border bg-card p-3", s && "animate-rise")}>
                <div className="flex items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-md bg-secondary text-brand">{s?.icon ? <ServiceIcon name={s.icon} className="size-4" /> : <span className="size-3 rounded-sm bg-foreground/10" />}</span>
                  <span className="text-sm font-medium">{s?.name ?? <Line w="w-24" />}</span>
                </div>
                <p className="mt-2 min-h-[2.4em] text-xs leading-snug text-muted-foreground">{s?.description ?? <Line w="w-full" />}</p>
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-secondary/70 p-4">
            <p className="font-display text-lg font-semibold tracking-tight">{o?.about?.heading ?? <Line w="w-40 h-4" />}</p>
            <p className="mt-2 min-h-[4em] text-sm leading-relaxed text-muted-foreground">{o?.about?.body ?? <span><Line w="w-full" /><Line w="w-full mt-2" /><Line w="w-2/3 mt-2" /></span>}</p>
            {o?.differentiators?.length ? (
              <ul className="mt-3 flex flex-wrap gap-1.5">{o.differentiators.map((d, i) => d && <li key={i} className="animate-rise rounded-full border bg-card px-2.5 py-1 text-xs font-medium">{d}</li>)}</ul>
            ) : null}
          </div>
          {o?.faq?.length ? (
            <ul className="divide-y rounded-lg border bg-card text-sm">
              {o.faq.map((f, i) => f?.q && <li key={i} className="animate-rise px-4 py-2.5"><p className="font-medium">{f.q}</p>{f.a && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{f.a}</p>}</li>)}
            </ul>
          ) : null}
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">This preview is private. The editor opens when the first draft is ready.</p>
    </div>
  );
}

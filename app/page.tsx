import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import {
  ArrowRight, ArrowUpRight, Camera, Check, CircleDot, Clock3, CloudOff, Database, GitBranch, Layers3, MoonStar, PencilRuler, PhoneCall,
  Receipt, ScanSearch, Send, ShieldCheck, Sparkles, Truck, Workflow, X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Compare } from "@/components/estimate/compare";
import { query } from "@/lib/db";
import { HERO_SAMPLE } from "@/lib/estimate/samples";
import type { Featured } from "@/lib/featured";
import { getPublishedSite } from "@/lib/site-data";
import QRCode from "qrcode";
import { appUrl, siteUrl } from "@/lib/hosts";
import { cn } from "@/lib/utils";

export const metadata = {
  title: "LocalSiteKit · Photos in, a rendering and a priced estimate back in five minutes",
  description:
    "A proposal for a local landscaper, built on Vercel: every lead's photos become a rendering of their own yard and an itemized estimate priced from the owner's cost sheet, and no lead is ever lost.",
};

const TIMELINE = [
  { t: "9:00", icon: Camera, label: "Photos arrive", note: "Lead saved first" },
  { t: "9:01", icon: ScanSearch, label: "Yard read", note: "Scope from the photos" },
  { t: "9:02", icon: PencilRuler, label: "Concept drawn", note: "On their own photo" },
  { t: "9:03", icon: Receipt, label: "Priced", note: "From the cost sheet" },
  { t: "9:04", icon: Send, label: "Estimate sent", note: "Owner and CRM notified" },
];

const TODAY = [
  { icon: MoonStar, title: "The lead lands in an inbox", body: "A homeowner fills in the form after dinner. Nobody sees it until the crew is back from a job." },
  { icon: Truck, title: "Someone drives out to look", body: "A site visit just to see the yard, before anyone knows whether the homeowner is serious." },
  { icon: Receipt, title: "The quote is built by hand", body: "Measurements against the supply yard's price list, typed up in the evening, sent days later." },
  { icon: X, title: "The homeowner has moved on", body: "Whoever answers first usually wins the job. The ad spend that bought the lead is gone." },
];

const PRODUCTS = [
  {
    icon: Workflow, name: "Vercel Workflow", claim: "No lead is ever lost",
    body: "Each lead is one durable run: save it, scope it, draw it, price it, send it, sync it to the CRM, then wait for a callback and nudge the owner if nobody calls. Every step is recorded, so a crash, a slow model or a CRM outage resumes where it stopped.",
    proof: "Switch the CRM off mid-demo. The customer still gets the estimate; the lead lands in the CRM exactly once when it comes back.",
  },
  {
    icon: Sparkles, name: "AI SDK + AI Gateway", claim: "Five minutes, not five days",
    body: "A vision model reads the photos into typed JSON: what it sees, a plan, and which cost-sheet items the job needs. An image model redraws the homeowner's own photo. Gateway gives one key, model fallbacks, and AI spend per business.",
    proof: "The model picks line items. It never sees or writes a price: every dollar is computed in code from the owner's cost sheet.",
  },
  {
    icon: Layers3, name: "Next.js on Vercel, multi-tenant", claim: "One app for every client",
    body: "Each business gets its own site, theme, cost sheet and leads from a single deployment. A new client's site is drafted from five answers while you watch. Publishing refreshes that one business and no other.",
    proof: "Change one business's phone number and publish. The other site's cache timestamp does not move.",
  },
];

const GUARDS = [
  ["The AI never names a price", "It may only choose SKUs that exist on the cost sheet. Unknown items are dropped and quantities are capped, so a bad answer makes an estimate thinner, never invents a charge."],
  ["A range, then a person", "Photos can't show soil or access. The customer sees a range and books a visit; the owner confirms one fixed price on site."],
  ["If the models are down, the lead still gets numbers", "A standard scope for the requested service, priced the same way and labeled as a template."],
  ["Nothing is sent twice", "Notifications and the CRM write carry an idempotency key, so a retried step can't double-send."],
];

export default function Presentation() {
  const sandbox = appUrl("/sign-in");
  const demoSite = `${siteUrl("brazos-valley")}#quote`;
  return (
    <div className="bg-background">
      <header className="dark sticky top-0 z-40 border-b border-white/10 bg-[oklch(0.16_0.012_200)]/90 text-foreground backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <a href="#top" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-md bg-lime text-[11px] font-bold text-[oklch(0.2_0.03_160)]">LS</span> LocalSiteKit
          </a>
          <nav aria-label="Sections" className="ml-auto hidden gap-6 text-sm text-muted-foreground md:flex">
            <a className="hover:text-foreground" href="#today">Today</a>
            <a className="hover:text-foreground" href="#how">How it works</a>
            <a className="hover:text-foreground" href="#try">Try it</a>
            <a className="hover:text-foreground" href="#rollout">Rollout</a>
          </nav>
          <Button asChild variant="lime" size="sm" className="ml-auto md:ml-0"><a href={demoSite}>Request an estimate <ArrowUpRight aria-hidden /></a></Button>
        </div>
      </header>

      <main id="top">
        {/* ---------- Hero ---------- */}
        <section className="dark relative overflow-hidden bg-[oklch(0.16_0.012_200)] text-foreground">
          <div className="pointer-events-none absolute -top-40 right-0 size-[42rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.9_0.19_125/0.16),transparent)]" aria-hidden />
          <div className="relative mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 lg:pt-20 lg:pb-24">
            <p className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.18em] text-lime uppercase"><span className="size-1.5 rounded-full bg-lime" /> A proposal for a landscaper in Godley, Texas · built on Vercel</p>
            <h1 className="mt-6 max-w-4xl text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.035em] text-balance sm:text-6xl lg:text-7xl">
              Photos at 9:00 p.m.<br /><span className="text-lime">Their new yard, priced, by 9:05.</span>
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
              A homeowner sends a few photos of their yard. Minutes later they are looking at a rendering of that same yard with the work done, and an itemized estimate priced from your supplier&apos;s list and your crew rate. You get the lead in your CRM and a nudge if nobody calls them back.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild variant="lime" size="lg"><a href={demoSite}>Try it with sample photos <ArrowUpRight aria-hidden /></a></Button>
              <Button asChild variant="outline" size="lg" className="border-white/20 bg-white/5 hover:bg-white/10"><Link href={sandbox}>Open the agency dashboard <ArrowRight aria-hidden /></Link></Button>
            </div>
            <PhoneQr url={demoSite} />

            <div className="mt-14 grid gap-6 lg:grid-cols-[1.15fr_1fr] lg:items-center">
              <div>
                <Suspense fallback={<HeroCompare featured={null} />}><FeaturedHero /></Suspense>
              </div>
              <ol className="relative rounded-2xl border border-white/10 bg-white/[0.04] p-2">
                {TIMELINE.map((s, i) => (
                  <li key={s.t} className="flex items-center gap-4 rounded-xl px-4 py-3.5">
                    <span className="w-10 font-mono text-sm text-muted-foreground tabular-nums">{s.t}</span>
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", i === TIMELINE.length - 1 ? "bg-lime text-[oklch(0.2_0.03_160)]" : "bg-white/10 text-lime")}><s.icon className="size-4" aria-hidden /></span>
                    <span className="min-w-0"><span className="block font-medium">{s.label}</span><span className="block text-sm text-muted-foreground">{s.note}</span></span>
                  </li>
                ))}
                <li className="mt-1 flex items-center gap-3 rounded-xl border border-dashed border-white/15 px-4 py-3 text-sm text-muted-foreground">
                  <PhoneCall className="size-4 shrink-0 text-lime" aria-hidden /> Then it waits for you to call them, and reminds you if you don&apos;t.
                </li>
              </ol>
            </div>
          </div>
        </section>

        {/* ---------- Today ---------- */}
        <Section id="today" index="01" label="Where leads die today" title="The work is good. The first reply is slow.">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="space-y-4 text-lg leading-relaxed text-muted-foreground">
              <p>I run the website and lead generation for a landscaping business in Godley, Texas. The pattern is the same every week: the ads work, the form gets filled in, and then the lead waits.</p>
              <p>Not because anyone is careless. The owner is on a mower or a skid steer. A real quote needs someone to look at the yard, measure, and price it against the supply yard&apos;s list. That takes days, and the homeowner asked three companies.</p>
              <div className="rounded-xl border bg-card p-5 text-base">
                <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-brand uppercase">Scenario, not a measurement</p>
                <p className="mt-2 text-foreground"><strong className="text-3xl font-semibold tracking-tight">$7,200</strong> a month at risk</p>
                <p className="mt-1.5 text-sm">12 slow-answered leads a month × 20% assumed close rate × $3,000 average install. Replace these with your own numbers in the pilot.</p>
              </div>
            </div>
            <ol className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
              {TODAY.map((s, i) => (
                <li key={s.title} className="bg-card p-6">
                  <div className="flex items-center justify-between"><span className="grid size-10 place-items-center rounded-full bg-secondary text-muted-foreground"><s.icon className="size-5" aria-hidden /></span><span className="font-mono text-xs text-muted-foreground">0{i + 1}</span></div>
                  <h3 className="mt-4 font-semibold tracking-tight">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </Section>

        {/* ---------- Boundary ---------- */}
        <Section id="boundary" index="02" label="What changes, what doesn't" title="Replace the website and the inbox. Keep the CRM and the crew." tone="muted">
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { tag: "Replace", tone: "bg-primary text-primary-foreground", items: ["A separate page builder per client", "Contact forms that email a shared inbox", "Estimates typed up by hand from a price list"] },
              { tag: "Connect", tone: "bg-brand text-brand-foreground", items: ["The agency's CRM stays the system of record", "The supplier's price list becomes the cost sheet", "The owner's phone and inbox for notices"] },
              { tag: "Stays as is", tone: "bg-secondary text-foreground", items: ["The site visit and the fixed final price", "Domains, DNS, Google Business Profile, ads", "The owner's judgment on every job"] },
            ].map((c) => (
              <div key={c.tag} className="overflow-hidden rounded-xl border bg-card">
                <p className={cn("px-5 py-2.5 font-mono text-[11px] font-semibold tracking-[0.16em] uppercase", c.tone)}>{c.tag}</p>
                <ul className="space-y-3 p-5 text-[15px]">{c.items.map((i) => <li key={i} className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {i}</li>)}</ul>
              </div>
            ))}
          </div>
          <div className="mt-6 overflow-x-auto rounded-xl border bg-card p-5">
            <div className="flex min-w-[44rem] items-center gap-3 text-sm">
              {([["Homeowner", Camera, "photos + note"], ["Site on Vercel", Layers3, "one app, every client"], ["Workflow run", Workflow, "durable, step by step"], ["AI Gateway", Sparkles, "vision + image models"], ["Cost sheet", Receipt, "prices in code"], ["Agency CRM", Database, "outside Vercel, via OIDC"]] as const).map(([name, Icon, note], i, arr) => (
                <div key={name} className="flex flex-1 items-center gap-3">
                  <div className="flex-1 rounded-lg border bg-secondary/50 p-3 text-center"><Icon className="mx-auto size-5 text-brand" aria-hidden /><p className="mt-1.5 font-medium">{name}</p><p className="text-xs text-muted-foreground">{note}</p></div>
                  {i < arr.length - 1 && <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                </div>
              ))}
            </div>
          </div>
        </Section>

        {/* ---------- How ---------- */}
        <Section id="how" index="03" label="How it's built" title="Three Vercel products, each doing one job.">
          <div className="grid gap-4 lg:grid-cols-3">
            {PRODUCTS.map((p) => (
              <article key={p.name} className="flex flex-col rounded-xl border bg-card p-6">
                <span className="grid size-11 place-items-center rounded-lg bg-brand-soft text-brand"><p.icon className="size-5" aria-hidden /></span>
                <p className="mt-5 font-mono text-[11px] font-semibold tracking-[0.14em] text-brand uppercase">{p.name}</p>
                <h3 className="mt-1.5 text-2xl font-semibold tracking-tight">{p.claim}</h3>
                <p className="mt-3 flex-1 text-[15px] leading-relaxed text-muted-foreground">{p.body}</p>
                <p className="mt-5 flex gap-2.5 rounded-lg bg-secondary/70 p-3 text-sm leading-snug"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {p.proof}</p>
              </article>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Supporting pieces: Postgres (Neon) for tenants, leads and cost sheets; Blob for photos and renderings; BotID and a Firewall rate limit on the public form; OIDC so the CRM trusts the app without a shared secret.</p>

          <div className="mt-10 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
            {GUARDS.map(([title, body]) => (
              <div key={title} className="bg-card p-6"><h3 className="font-semibold tracking-tight">{title}</h3><p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p></div>
            ))}
          </div>
        </Section>

        {/* ---------- Try ---------- */}
        <Section id="try" index="04" label="See it run" title="Three things to try. About five minutes." tone="dark">
          <ol className="grid gap-4 lg:grid-cols-3">
            {[
              { icon: Camera, title: "Be the homeowner", body: "On the demo landscaper's site, pick a service, tap “Use sample photos” (or add your own yard) and send it. Watch the estimate build, then drag the before and after.", href: demoSite, cta: "Request an estimate" },
              { icon: CloudOff, title: "Break the CRM", body: "Start a sandbox, create a site, and open Leads. Start the outage drill, send another request, and watch the CRM lane retry while the customer still gets their estimate.", href: sandbox, cta: "Open the dashboard" },
              { icon: Sparkles, title: "Add a new client", body: "In the sandbox, load an example brief and watch the site copy stream in. Publish it, then edit the cost sheet and see the next estimate change.", href: sandbox, cta: "Create a site" },
            ].map((s, i) => (
              <li key={s.title} className="flex flex-col rounded-xl border border-white/10 bg-white/[0.04] p-6">
                <div className="flex items-center justify-between"><span className="grid size-11 place-items-center rounded-full bg-lime text-[oklch(0.2_0.03_160)]"><s.icon className="size-5" aria-hidden /></span><span className="font-mono text-xs text-muted-foreground">0{i + 1}</span></div>
                <h3 className="mt-5 text-xl font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-2 flex-1 text-[15px] leading-relaxed text-muted-foreground">{s.body}</p>
                <Button asChild variant="outline" className="mt-5 self-start border-white/20 bg-white/5 hover:bg-white/10"><a href={s.href}>{s.cta} <ArrowUpRight aria-hidden /></a></Button>
              </li>
            ))}
          </ol>
          <div className="mt-6 grid gap-4 rounded-xl border border-white/10 p-6 text-sm md:grid-cols-2">
            <div><p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-lime uppercase">Real in this demo</p><p className="mt-2 leading-relaxed text-muted-foreground">The hosted app, the durable workflow, model calls through AI Gateway (scope and rendering), pricing from an editable cost sheet, and a network hop to a CRM running outside Vercel.</p></div>
            <div><p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-lime uppercase">Sample in this demo</p><p className="mt-2 leading-relaxed text-muted-foreground">Every business, price and person. The form uses a sample contact, so no real details are stored and no email is sent. The CRM is a stand-in for the agency&apos;s real one.</p></div>
          </div>
        </Section>

        {/* ---------- Rollout ---------- */}
        <Section id="rollout" index="05" label="Pilot and proof" title="Start with one landscaper. Measure three numbers.">
          <ol className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["Preview", "Every change gets its own URL. Validate with the two demo businesses."],
              ["Shadow", "Run the new form beside the current site. Estimates go to the owner only, who grades them."],
              ["Canary", "Send estimates to real customers for one service, with a price cap that holds bigger jobs for review."],
              ["Cut over", "Point the domain at Vercel. Add the next clients in batches."],
              ["Roll back", "Repoint DNS. Leads were in the CRM the whole time, so nothing is lost."],
            ].map(([t, d], i) => (
              <li key={t} className="bg-card p-5"><span className="font-mono text-xs text-muted-foreground">0{i + 1}</span><h3 className="mt-2 font-semibold tracking-tight">{t}</h3><p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d}</p></li>
            ))}
          </ol>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[["< 5 min", "Lead to estimate", "Median time from form to estimate sent"], ["100%", "Leads in the CRM", "Every request reconciled to a CRM receipt"], ["< 1 hour", "Lead to a human call", "Callback inside the follow-up window"]].map(([v, n, d]) => (
              <div key={n} className="rounded-xl bg-brand-soft/60 p-6"><p className="text-4xl font-semibold tracking-tight">{v}</p><p className="mt-1 font-medium">{n}</p><p className="text-sm text-muted-foreground">{d}</p></div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Targets for a 30-day pilot, not results. Honest limits today: estimates are first-pass ranges, renderings are concepts rather than plans, an owner-approval hold for large jobs is not built yet, real email is switched off in this public demo, and sign-in is a demo stand-in for a real identity provider.</p>
          <Suspense fallback={null}><LiveCounters /></Suspense>
        </Section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span className="flex items-center gap-2"><GitBranch className="size-4" aria-hidden /> LocalSiteKit · Sergio Gordon · Vercel take-home</span>
          <span className="flex gap-5">
            <a className="hover:text-foreground" href="https://github.com/sergiogordon/site-builder/blob/main/docs/WALKTHROUGH.md" target="_blank" rel="noreferrer">Architecture walkthrough</a>
            <a className="hover:text-foreground" href="https://github.com/sergiogordon/site-builder" target="_blank" rel="noreferrer">Source on GitHub <ArrowUpRight className="inline size-3.5" aria-hidden /></a>
          </span>
        </div>
      </footer>
    </div>
  );
}

function Section({ id, index, label, title, tone, children }: { id: string; index: string; label: string; title: string; tone?: "muted" | "dark"; children: React.ReactNode }) {
  return (
    <section id={id} className={cn("scroll-mt-14 border-b", tone === "muted" && "bg-secondary/50", tone === "dark" && "dark border-white/10 bg-[oklch(0.16_0.012_200)] text-foreground")}>
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <p className={cn("flex items-center gap-2.5 font-mono text-[11px] font-semibold tracking-[0.16em] uppercase", tone === "dark" ? "text-lime" : "text-brand")}><Badge variant="outline" className="rounded-sm font-mono">{index}</Badge> {label}</p>
        <h2 className="mt-4 max-w-3xl text-3xl leading-[1.08] font-semibold tracking-[-0.025em] text-balance sm:text-5xl">{title}</h2>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

async function LiveCounters() {
  await connection();
  const [d] = await query<{ leads: number; sent: number; median_s: number | null; synced: number; sites: number }>(
    `select (select count(*)::int from quote_requests where token is not null) as leads,
            (select count(*)::int from quote_requests where estimate_status = 'sent') as sent,
            (select round(percentile_cont(0.5) within group (order by extract(epoch from (estimate_sent_at - created_at))))::int from quote_requests where estimate_sent_at is not null) as median_s,
            (select count(*)::int from quote_requests where crm_status = 'synced') as synced,
            (select count(*)::int from tenants) as sites`,
  ).catch(() => []);
  if (!d) return null;
  return (
    <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-3 text-sm">
      <span className="flex items-center gap-1.5 font-medium"><CircleDot className="size-4 text-brand" aria-hidden /> This demo so far</span>
      <span className="text-muted-foreground">{d.sites} sites · {d.sent} of {d.leads} sample requests answered with an estimate{d.median_s != null ? ` · median ${d.median_s < 60 ? `${d.median_s}s` : `${Math.floor(d.median_s / 60)}m ${d.median_s % 60}s`} to send` : ""} · {d.synced} leads in the CRM</span>
      <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden /> live from the database</span>
    </p>
  );
}

/** The demo landscaper's featured lead (chosen in the dashboard), or the sample pair. */
async function FeaturedHero() {
  const site = await getPublishedSite("brazos-valley").catch(() => null);
  return <HeroCompare featured={site?.tenant.featured ?? null} />;
}

function HeroCompare({ featured }: { featured: Featured | null }) {
  const pair = featured ?? HERO_SAMPLE;
  return (
    <>
      <Compare before={pair.src} after={pair.after} alt="A front yard" />
      <p className="mt-2.5 text-xs text-muted-foreground">
        {featured
          ? "Drag the handle. A real request sent to the demo site, redrawn by the pipeline in under a minute."
          : "Drag the handle. A real house, scoped, redrawn and priced by the same pipeline in under 30 seconds. Send your own photo and it does the same."}
      </p>
    </>
  );
}

async function qrSvg(url: string) {
  "use cache";
  return QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0d1514", light: "#ffffff" } });
}

/** For a live demo: scan with a phone, photograph any yard, and watch the estimate arrive. Desktop only. */
async function PhoneQr({ url }: { url: string }) {
  // A phone scanning the code has no origin to resolve a relative path against
  // (path-mode setups without ROOT_DOMAIN), so only show it for a full URL.
  if (!/^https?:\/\//.test(url)) return null;
  const svg = await qrSvg(url);
  return (
    <div className="mt-8 hidden max-w-md items-center gap-4 rounded-xl border border-white/10 bg-white/[0.04] p-3 lg:flex">
      <div className="size-24 shrink-0 rounded-lg bg-white p-2 [&_svg]:size-full" role="img" aria-label="QR code for the demo quote form" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-sm text-muted-foreground"><span className="block font-medium text-foreground">Try it with a real yard</span>Scan with your phone, tap <span className="text-foreground">Add photos</span> and photograph any yard or patio. The rendering and estimate arrive in about a minute.</p>
    </div>
  );
}

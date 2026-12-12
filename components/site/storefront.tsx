import Image from "next/image";
import { ArrowDown, ArrowRight, ArrowUpRight, Camera, Check, Clock3, MapPin, PencilRuler, Phone, Receipt, ScanSearch, Timer } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Compare } from "@/components/estimate/compare";
import { QuoteIntake } from "@/components/quote/quote-intake";
import { EvePopup } from "@/components/eve/eve-popup";
import { EVE_POPUP_TENANTS } from "@/lib/concierge/token";
import { ServiceIcon } from "@/components/icon";
import { BRAZOS_DEMO_PAIR, HERO_SAMPLE, SAMPLE_PHOTOS } from "@/lib/estimate/samples";
import type { PublishedSite } from "@/lib/site-data";
import { treatmentFor, tradeProfile, type TradeProfile, type Treatment } from "@/lib/trades";
import { cn } from "@/lib/utils";
import { SiteMark } from "./mark";
import { ScrollToHash } from "./scroll-to-hash";
import { displayBusinessName } from "@/lib/business-name";

/**
 * Every tenant's public site. One component tree for all businesses; the trade
 * picks a theme (fonts, palette, radius via [data-theme] in globals.css) and a
 * hero layout, and the business's own content fills it. The draft supplies the copy
 * in `site.content`; it never writes layout.
 */
type P = { site: PublishedSite; preview: boolean; treatment: Treatment; profile: TradeProfile };

const HERO: Partial<Record<Treatment, string>> = {
  landscaping: "/showcase/brazos-hero.webp",
  plumbing: "/showcase/cedar-hero.webp",
  roofing: "/showcase/roofing-hero.webp",
  electrical: "/showcase/electrical-hero.webp",
};

const nameOf = (t: PublishedSite["tenant"]) => displayBusinessName(t.business_name);
const tel = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, "")}`;
const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) + " CT";

function Kicker({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.16em] text-brand uppercase", className)}><span className="size-1.5 rounded-full bg-current" aria-hidden />{children}</p>;
}

function QuoteCta({ children, size = "lg", className }: { children: React.ReactNode; size?: "lg" | "default"; className?: string }) {
  return <Button asChild variant="brand" size={size} className={className}><a href="#quote">{children} <ArrowUpRight aria-hidden /></a></Button>;
}

function Header({ site, treatment, preview }: P) {
  const t = site.tenant;
  return (
    <>
      <a href="#top" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <a href="#top" className="flex min-w-0 items-center gap-2.5 font-display text-lg font-semibold tracking-tight">
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-primary-foreground">
              {t.logo_url ? <Image src={t.logo_url} alt="" width={36} height={36} unoptimized /> : <SiteMark treatment={treatment} className="size-[18px]" />}
            </span>
            <span className="truncate">{nameOf(t)}</span>
          </a>
          <nav aria-label="Main" className="ml-auto hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a className="transition-colors hover:text-foreground" href="#how">How it works</a>
            <a className="transition-colors hover:text-foreground" href="#services">Services</a>
            {hasLandscapePlanner(site, preview) ? <a className="transition-colors hover:text-foreground" href="#quote">Project planner</a> : <a className="transition-colors hover:text-foreground" href="#about">About</a>}
            <a className="transition-colors hover:text-foreground" href="#faq">FAQ</a>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
            <a href={tel(t.phone)} className="hidden items-center gap-1.5 text-sm font-medium lg:flex"><Phone className="size-4 text-brand" aria-hidden /> {t.phone}</a>
            {hasLandscapePlanner(site, preview) ? (
              <Button asChild variant="brand"><a href="#eve">Design with Eve <ArrowUpRight aria-hidden /></a></Button>
            ) : <QuoteCta size="default"><span className="sm:hidden">Estimate</span><span className="hidden sm:inline">{site.content.cta.button}</span></QuoteCta>}
          </div>
        </div>
      </header>
    </>
  );
}

const TITLES: Record<Treatment, { kicker: string; how: string; caption: string }> = {
  landscaping: { kicker: "Landscape studio", how: "From your yard to a planting plan.", caption: "Landscape design study" },
  plumbing: { kicker: "Residential plumbing", how: "What happens after you report a problem.", caption: "Service desk" },
  roofing: { kicker: "Roof inspection & repair", how: "From the first damage report to a roof visit.", caption: "Roof inspection brief" },
  electrical: { kicker: "Residential electrical", how: "Plan the visit before any work begins.", caption: "Electrical project brief" },
  general: { kicker: "Local services", how: "From your request to a site visit.", caption: "Project brief" },
};
function TradeMast({ treatment, area }: { treatment: Treatment; area: string }) {
  return <p className="trade-kicker flex flex-wrap items-center gap-x-2"><span>{TITLES[treatment].kicker}</span><span aria-hidden>/</span><span className="font-normal normal-case tracking-normal">{area}</span></p>;
}

function LandscapeHero({ site, treatment }: P) {
  const { tenant: t, content: c } = site;
  const featured = t.featured;
  const sample = featured ?? HERO_SAMPLE;
  return (
    <section aria-labelledby="site-headline" className="relative overflow-hidden">
      <div className="grain absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" aria-hidden />
      <div className="trade-enter relative mx-auto grid max-w-6xl gap-10 px-4 pt-12 pb-16 sm:px-6 lg:grid-cols-[1fr_1.08fr] lg:items-center lg:gap-14 lg:pt-20 lg:pb-24">
        <div>
          <TradeMast treatment={treatment} area={t.service_area} />
          <h1 id="site-headline" className="mt-6 font-display text-[2.7rem] leading-[1.02] font-medium tracking-[-0.02em] text-balance sm:text-6xl">{c.headline}</h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">{c.subhead}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <QuoteCta>{c.cta.button}</QuoteCta>
            <Button asChild variant="ghost" size="lg"><a href="#how">See how it works <ArrowDown aria-hidden /></a></Button>
          </div>
          <p className="mt-7 text-sm text-muted-foreground">{t.hours}</p>
        </div>
        <figure className="proof-frame">
          <div className="folio-caption"><span>Landscape study</span><span>Fig. 01</span></div>
          <Compare before={sample.src} after={sample.after} alt="A front yard" />
          <figcaption className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{featured ? "Original photo shared with permission. " : ""}Illustrative rendering, not completed work. Drag the handle or use the arrow keys.</figcaption>
        </figure>
      </div>
    </section>
  );
}

function PhotoHero({ site, profile, treatment }: P) {
  const { tenant: t, content: c } = site;
  return (
    <>
      <section aria-labelledby="site-headline" className="relative isolate overflow-hidden bg-primary text-primary-foreground">
        {HERO[treatment] && <Image src={HERO[treatment]!} alt="" fill preload sizes="100vw" className="-z-20 object-cover object-[70%_center]" />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-primary via-primary/90 to-primary/25" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-16 sm:px-6 lg:pt-24 lg:pb-28">
          <div className="max-w-2xl">
            <TradeMast treatment={treatment} area={t.service_area} />
            <h1 id="site-headline" className="mt-6 font-display text-[2.6rem] leading-[1.03] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">{c.headline}</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed opacity-85">{c.subhead}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <QuoteCta>{c.cta.button}</QuoteCta>
              <Button asChild size="lg" variant="outline" className="border-white/30 bg-white/5 text-white hover:bg-white/15 hover:text-white"><a href={tel(t.phone)}><Phone aria-hidden /> {t.phone}</a></Button>
            </div>
          </div>
        </div>
      </section>
      <div className="border-b bg-secondary/70">
        <dl className="mx-auto grid max-w-6xl divide-y px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-6">
          {[
            [MapPin, "Service area", t.service_area],
            [Clock3, "Hours", t.hours || "Call for hours"],
            [Timer, "Estimates", `In about five minutes from ${profile.visual ? "your photos" : "a photo"}`],
          ].map(([Icon, label, value]) => {
            const I = Icon as typeof MapPin;
            return (
              <div key={label as string} className="flex items-center gap-3 py-4 sm:px-6 sm:first:pl-0">
                <I className="size-5 shrink-0 text-brand" aria-hidden />
                <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">{label as string}</dt><dd className="truncate text-sm font-medium">{value as string}</dd></div>
              </div>
            );
          })}
        </dl>
      </div>
    </>
  );
}

function SplitHero({ site, treatment }: P) {
  const { tenant: t, content: c } = site;
  return (
    <section aria-labelledby="site-headline" className="border-b">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-12 pb-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:pt-20 lg:pb-24">
        <div>
          <TradeMast treatment={treatment} area={t.service_area} />
          <h1 id="site-headline" className="mt-6 font-display text-[2.6rem] leading-[1.03] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">{c.headline}</h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">{c.subhead}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <QuoteCta>{c.cta.button}</QuoteCta>
            <Button asChild variant="outline" size="lg"><a href={tel(t.phone)}><Phone aria-hidden /> {t.phone}</a></Button>
          </div>
          <p className="mt-7 text-sm text-muted-foreground">{t.hours}</p>
        </div>
        <div className="relative">
          <div className="absolute -right-3 -bottom-3 size-full rounded-sm bg-brand/70" aria-hidden />
          <div className="relative aspect-[4/3.4] overflow-hidden rounded-sm bg-primary">
            {HERO[treatment]
              ? <Image src={HERO[treatment]!} alt="" fill preload sizes="(max-width: 1024px) 100vw, 42vw" className="object-cover" />
              : <div className="grid size-full place-items-center text-primary-foreground/80"><SiteMark treatment={treatment} className="size-24" /></div>}
            <div className="absolute inset-x-3 bottom-3 bg-background/95 p-4 text-foreground backdrop-blur"><p className="folio-kicker mb-2">{TITLES[treatment].caption}</p><ul className="grid gap-1.5 text-sm">
              {c.services.slice(0, 3).map((s) => <li key={s.name} className="flex items-center gap-2 font-medium"><ServiceIcon name={s.icon} className="size-4 text-brand" />{s.name}</li>)}
            </ul></div>
          </div>
        </div>
      </div>
    </section>
  );
}

function HowItWorks({ profile, site, treatment }: P) {
  const steps = [
    { icon: Camera, title: profile.photoAsk, body: profile.visual ? "Snap two or three photos from your phone, or a quick walk-around video. No app, no account." : "Snap a photo from your phone. No app, no account, no waiting on hold." },
    profile.visual
      ? { icon: PencilRuler, title: "See it before we show up", body: "Compare an illustrative design with your original photo. Plant sizes and materials are confirmed on site." }
      : { icon: ScanSearch, title: "We read what you sent", body: "You get a plain-language read on what we're looking at and what it will take to put right." },
    { icon: Receipt, title: "Review the cost breakdown", body: `An itemized estimate, priced from today's supplier costs and ${nameOf(site.tenant)}'s crew rate. Usually in under five minutes.` },
  ];
  return (
    <section id="how" className="scroll-mt-20 border-b bg-card">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="max-w-2xl">
          <Kicker>How it works</Kicker>
          <h2 className="mt-3 font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-[2.6rem]">{TITLES[treatment].how}</h2>
        </div>
        <ol className="mt-10 grid gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="bg-card p-6 sm:p-7">
              <div className="flex items-center justify-between">
                <span className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand"><s.icon className="size-5" aria-hidden /></span>
                <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
              </div>
              <h3 className="mt-5 font-display text-xl font-semibold tracking-tight">{s.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Services({ site, treatment }: P) {
  const headline = { landscaping: "Good work, season after season.", plumbing: "Choose what needs fixing.", roofing: "A clear plan for your roof.", electrical: "What needs power?", general: "The right help for your project." }[treatment];
  return (
    <section id="services" className="trade-services scroll-mt-20">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><Kicker>Services</Kicker><h2 className="mt-3 font-display text-3xl leading-tight font-semibold tracking-tight sm:text-[2.6rem]">{headline}</h2></div>
          <p className="max-w-sm text-muted-foreground">Choose a service to begin your request.</p>
        </div>
        <ul className={cn("mt-10 grid gap-4 sm:grid-cols-2", site.tenant.id === "t_demo_brazos" && site.content.services.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          {site.content.services.map((s, i) => (
            <li key={`${s.name}-${i}`}>
              <a href="#quote" data-quote-service={s.name} aria-label={`Start an estimate for ${s.name}`}
                className="group flex h-full flex-col rounded-xl border bg-card p-6 transition-all hover:-translate-y-0.5 hover:border-brand hover:shadow-lg hover:shadow-black/5 focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none">
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-lg bg-secondary text-brand transition-colors group-hover:bg-brand group-hover:text-brand-foreground"><ServiceIcon name={s.icon} className="size-5" /></span>
                  <span className="font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                </div>
                <h3 className="mt-5 font-display text-xl font-semibold tracking-tight">{s.name}</h3>
                <p className="mt-2 flex-1 text-[15px] leading-relaxed text-muted-foreground">{s.description}</p>
                <span className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-brand">Get an estimate <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden /></span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function About({ site, treatment }: P) {
  const { tenant: t, content: c } = site;
  const detail = t.id === "t_demo_brazos" ? "/showcase/brazos-detail.webp" : t.id === "t_demo_cedar" ? "/showcase/cedar-detail.webp" : null;
  return (
    <section id="about" className="scroll-mt-20 border-y bg-secondary/60">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.85fr_1fr] lg:items-center lg:gap-16 lg:py-24">
        <div className="relative aspect-[5/4] overflow-hidden rounded-xl bg-primary text-primary-foreground lg:aspect-square">
          {detail ? <Image src={detail} alt="" fill sizes="(max-width: 1024px) 100vw, 40vw" className="object-cover" /> : <div className="grain absolute inset-0 opacity-30" aria-hidden />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" aria-hidden />
          <div className="absolute inset-x-6 bottom-6 flex items-end justify-between gap-4">
            <p className="font-display text-2xl leading-tight font-medium text-white">{nameOf(t)}</p>
            <SiteMark treatment={treatment} className="size-9 shrink-0 text-white/85" />
          </div>
        </div>
        <div>
          <Kicker>{treatment === "landscaping" ? "Our approach" : "The people behind the work"}</Kicker>
          <h2 className="mt-3 font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-[2.6rem]">{c.about.heading}</h2>
          <p className="mt-4 text-lg leading-relaxed whitespace-pre-line text-muted-foreground">{c.about.body}</p>
          <ul className="mt-7 grid gap-2.5 sm:grid-cols-2">
            {c.differentiators.map((d, i) => (
              <li key={`${d}-${i}`} className="flex items-start gap-3 rounded-lg border bg-card p-3.5 text-[15px] leading-snug font-medium">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground"><Check className="size-3" strokeWidth={3} aria-hidden /></span>
                {d}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Quote({ site, preview, treatment, profile }: P) {
  const { tenant: t, content: c } = site;
  return (
    <section id="quote" aria-labelledby="quote-heading" className="scroll-mt-16 bg-primary text-primary-foreground">
      {hasLandscapePlanner(site, preview) && <><span id="design-studio" className="block scroll-mt-16" /><ScrollToHash id="design-studio" /></>}
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.8fr_1fr] lg:gap-16 lg:py-24">
        <div className="lg:pt-6">
          <p className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.16em] uppercase opacity-70"><span className="size-1.5 rounded-full bg-current" aria-hidden /> Get started</p>
          <h2 id="quote-heading" className="mt-3 font-display text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl">{c.cta.heading}</h2>
          <p className="mt-4 max-w-md text-lg leading-relaxed opacity-80">{profile.promise}</p>
          <ul className="mt-8 space-y-3 text-[15px]">
            {[`${profile.visual ? "An illustrative design based on your yard" : "A first assessment of the job"}`, "Every line priced from current supplier costs", `${nameOf(t)} confirms the final scope with you`].map((line) => (
              <li key={line} className="flex items-start gap-3"><Check className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={2.5} aria-hidden /> <span className="opacity-90">{line}</span></li>
            ))}
          </ul>
          <dl className="mt-10 grid grid-cols-2 gap-6 border-t border-white/15 pt-6 text-sm">
            <div><dt className="flex items-center gap-1.5 opacity-65"><MapPin className="size-4" aria-hidden /> Serving</dt><dd className="mt-1 font-medium">{t.service_area}</dd></div>
            <div><dt className="flex items-center gap-1.5 opacity-65"><Clock3 className="size-4" aria-hidden /> Hours</dt><dd className="mt-1 font-medium">{t.hours || "Call for hours"}</dd></div>
          </dl>
        </div>
        <div className="text-foreground">
          {preview ? (
            <p className="rounded-xl border border-white/20 bg-white/10 p-6 text-primary-foreground">This is a draft preview. Visitors can request an estimate after you publish.</p>
          ) : (
            <QuoteIntake
              tenantId={t.id} businessName={t.business_name} services={c.services.map((s) => s.name)} treatment={treatment}
              photoAsk={profile.photoAsk} photoHint={profile.photoHint} promise={profile.promise} detailPlaceholder={profile.detailPlaceholder}
              samples={SAMPLE_PHOTOS[treatment].map(({ key, src, label }) => ({ key, src, label }))}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function Faq({ site }: P) {
  return (
    <section id="faq" className="scroll-mt-20">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[0.7fr_1fr] lg:gap-16 lg:py-24">
        <div><Kicker>Good to know</Kicker><h2 className="mt-3 font-display text-3xl leading-tight font-semibold tracking-tight sm:text-[2.6rem]">Before you book</h2></div>
        <Accordion type="single" collapsible className="rounded-xl border bg-card px-5">
          {site.content.faq.map((f, i) => (
            <AccordionItem key={`${f.q}-${i}`} value={String(i)}>
              <AccordionTrigger className="font-display text-base">{f.q}</AccordionTrigger>
              <AccordionContent className="text-[15px]">{f.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

function Footer({ site, preview, treatment }: P) {
  const t = site.tenant;
  return (
    <footer className="border-t bg-secondary/60">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-8 text-sm sm:px-6">
        <span className="flex items-center gap-2.5 font-display font-semibold">
          <span className="grid size-8 place-items-center rounded-full bg-primary text-primary-foreground"><SiteMark treatment={treatment} className="size-4" /></span>{nameOf(t)}
        </span>
        <span className="text-muted-foreground">{t.service_area}</span>
        <span className="text-xs text-muted-foreground">Site powered by CrewLanding</span>
        <a href={tel(t.phone)} className="flex items-center gap-1.5 font-medium"><Phone className="size-4 text-brand" aria-hidden /> {t.phone}</a>
        {/* Cache proof for the demo: "rendered" only changes when THIS business publishes. */}
        <small className="ml-auto font-mono text-[11px] text-muted-foreground" title="Published version and cache render time">
          {preview ? "Draft preview" : <details><summary className="cursor-pointer">Site edition</summary><span className="mt-1 block">Published {stamp(site.publishedAt)} · rendered {stamp(site.renderedAt)}</span></details>}
        </small>
      </div>
    </footer>
  );
}

const hasLandscapePlanner = (site: PublishedSite, preview: boolean) => !preview && site.tenant.id === "t_demo_brazos";

export function Storefront({ site, preview = false }: { site: PublishedSite; preview?: boolean }) {
  const treatment = treatmentFor(site.tenant);
  const props: P = { site, preview, treatment, profile: tradeProfile(treatment) };
  return (
    <div data-brazos={site.tenant.id === 't_demo_brazos' || undefined} data-theme={treatment} className="trade-site min-h-dvh bg-background text-foreground">
      <Header {...props} />
      <main id="top" tabIndex={-1} className="outline-none">
        {site.tenant.id === "t_demo_brazos" ? <section className="brazos-cover"><Image src="/showcase/brazos-hero.webp" alt="Oak-shaded Texas garden with a limestone path" fill preload sizes="100vw" className="object-cover"/><div className="brazos-caption"><p className="field-label">LANDSCAPE DESIGN & CARE · {site.tenant.service_area}</p><h1 className="font-serif">{site.content.headline}</h1><p>{site.content.subhead}</p><div className="field-actions">{preview ? <QuoteCta>Get an estimate for my yard</QuoteCta> : <Button asChild variant="brand" size="lg"><a href="#eve">Design with Eve <ArrowUpRight aria-hidden /></a></Button>}<a className="field-link" href={preview ? '#how' : '#quote'}>{preview ? 'Our process' : 'Use the guided planner'} <ArrowRight size={16}/></a></div></div></section> : treatment === "landscaping" ? <LandscapeHero {...props} /> : treatment === "plumbing" ? <PhotoHero {...props} /> : <SplitHero {...props} />}
        {site.tenant.id === 't_demo_brazos' ? <><Services {...props} /><HowItWorks {...props} /></> : <><HowItWorks {...props} /><Services {...props} /></>}
        {site.tenant.id === 't_demo_brazos' && <section className="brazos-comparison"><div><p className="field-label">THE YARD STUDY</p><h2 className="font-serif">Before the first shovel.</h2><p>Explore an original photo beside an illustrative concept. Drag the handle or use the arrow keys to compare.</p></div><Compare before={BRAZOS_DEMO_PAIR.src} after={BRAZOS_DEMO_PAIR.after} alt="The front yard of a modern home"/></section>}
        <About {...props} />
        <Quote {...props} />
        <Faq {...props} />
      </main>
      <Footer {...props} />
      {!preview && EVE_POPUP_TENANTS.includes(site.tenant.id) && <EvePopup tenantId={site.tenant.id} business={nameOf(site.tenant)} />}
    </div>
  );
}

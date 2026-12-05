import Image from "next/image";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowRight, ArrowUpRight, CircleDot, Clock3 } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Compare } from "@/components/estimate/compare";
import { query } from "@/lib/db";
import { HERO_SAMPLE } from "@/lib/estimate/samples";
import type { Featured } from "@/lib/featured";
import { getPublishedSite } from "@/lib/site-data";
import { appUrl, siteUrl } from "@/lib/hosts";

export const metadata = { title: "CrewLanding | From a yard photo to a first estimate", description: "A working proposal for a landscaping business in Godley, Texas: photo estimates, supplier pricing and a callback plan." };
const pilot = [
  ["Shadow", "Keep the current form. Send sample estimates to the owner and compare them to completed site visits."],
  ["Pilot", "Start with one service. The crew confirms the scope and price before accepting any work."],
  ["Expand", "Compare time to estimate, CRM receipts and callbacks before moving the rest of the site. Keep the old form ready to restore."]
];
const design = [
  ["Vercel Workflow", "The request is saved first. The estimate and CRM delivery can then finish independently. A retry uses the same operation key; an outage need not delay the customer’s estimate."],
  ["Vercel AI SDK and AI Gateway", "A model scopes the job from the brief. For landscapes, an image model can illustrate a proposed design. Neither model sets the price: code matches items and quantities to the owner's cost sheet. If the model is unavailable, the estimate labels the standard scope."],
  ["Next.js on Vercel", "Each business has its own content, cost sheet and leads under one deployment. Publishing refreshes only that site. The mock CRM is a separate service. A workspace-local drill simulates a failed delivery and shows the retry without taking that service offline."],
];
export default function Presentation() {
  const sandbox = appUrl("/sign-in");
  const yard = siteUrl("brazos-valley");
  return (
    <div className="proposal">
      <a className="skip-link" href="#proposal">Skip to proposal</a>
      <header className="paper-mast"><div className="folio-shell flex min-h-16 items-center justify-between gap-4">
        <a className="wordmark" href="#proposal"><span aria-hidden className="maker-mark">C</span> CrewLanding</a>
        <nav aria-label="Proposal" className="flex items-center gap-4 text-sm sm:gap-7">
          <a href="#pilot" className="hidden sm:inline">The pilot</a><a href="#examples" className="hidden sm:inline">Landscaping demo</a>
          <a href={sandbox} className="text-link">Workspace <ArrowUpRight size={15} aria-hidden /></a>
        </nav>
      </div></header>
      <main id="proposal" tabIndex={-1}>
        <section className="folio-shell grid gap-10 py-12 sm:py-16 lg:grid-cols-[.83fr_1.17fr] lg:items-center lg:gap-14 lg:py-24">
          <div className="folio-enter">
            <p className="folio-kicker">Field proposal / Godley, Texas</p>
            <h1 className="folio-title mt-5">From a yard photo to a first estimate.</h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">When a homeowner asks about a yard, the crew is usually out working. Give them a picture of the proposed job and an itemized price range before the first site visit.</p>
            <div className="mt-7 flex flex-wrap gap-3"><Button asChild size="lg"><a href={yard + "#quote"}>Try a sample estimate <ArrowRight aria-hidden /></a></Button><Button asChild size="lg" variant="outline"><a href="#examples">Explore the landscaping demo</a></Button></div>
            <PhoneQr url={yard + "#quote"} />
          </div>
          <figure className="proof-frame folio-enter"><figcaption className="folio-caption"><span>Landscape study</span><span>Fig. 01</span></figcaption>
            <Suspense fallback={<HeroCompare featured={null} />}><FeaturedHero /></Suspense>
          </figure>
        </section>
        <section className="paper-band"><div className="folio-shell grid gap-8 py-12 md:grid-cols-[.85fr_1.15fr] md:gap-16 md:py-16">
          <div><p className="folio-kicker">01 / The job</p><h2 className="folio-head">Keep the crew in the field.</h2></div>
          <div className="space-y-4 leading-relaxed text-muted-foreground"><p>I run lead generation for a landscaping business in Godley. A homeowner can fill out the form after dinner, but pricing the request often waits until someone gets back from a job.</p><p>Here the homeowner sends a photo or note. The estimate uses the business’s material costs, markup and crew rate. The owner gets a callback reminder; the existing CRM keeps the lead. The crew still measures the site and confirms the final price.</p></div>
        </div></section>
        <section id="examples" className="folio-shell py-14 sm:py-20"><p className="folio-kicker">02 / Working demo</p><h2 className="folio-head">One yard. Two ways to get started.</h2>
          <div className="mt-8 grid gap-7 md:grid-cols-2">
            {[
              { name:"Brazos Valley Landscaping", description:"Plan a yard with an original photo, an illustrative rendering and a materials list.", href:yard, img:"/showcase/brazos-detail.webp", label:"See the storefront" },
              { name:"Explore design ideas", description:"Compare two landscape concepts, then share your favorite with the designer as part of a brief.", href:yard + "#design-studio", img:"/showcase/brazos-hero.webp", label:"Design studio" },
            ].map(x => <a key={x.name} className="site-specimen group" href={x.href}><div className="relative aspect-[2.25/1] overflow-hidden"><Image fill src={x.img} alt="" sizes="(min-width: 768px) 46vw, 94vw" className="specimen-image object-cover" /></div><div className="p-5 sm:p-6"><p className="folio-kicker">{x.label}</p><h3 className="mt-2 flex items-center justify-between gap-4 text-xl font-semibold tracking-tight">{x.name}<ArrowUpRight aria-hidden size={18}/></h3><p className="mt-2 leading-relaxed text-muted-foreground">{x.description}</p></div></a>)}
          </div>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-y py-5"><div><h3 className="font-semibold">Try the owner’s side</h3><p className="mt-1 text-sm text-muted-foreground">Publish a fictional business, change its prices or pause CRM delivery in an isolated workspace.</p></div><Button asChild variant="outline"><a href={sandbox}>Start a sandbox <ArrowUpRight aria-hidden /></a></Button></div>
        </section>
        <section className="paper-band" id="pilot"><div className="folio-shell py-14 sm:py-20"><p className="folio-kicker">03 / Rollout</p><h2 className="folio-head">One crew. One service. Thirty days.</h2>
          <ol className="folio-steps mt-8 grid gap-6 md:grid-cols-3">{pilot.map(([title,body], i) => <li key={title}><span className="folio-number">0{i+1}</span><h3 className="mt-3 text-xl font-semibold tracking-tight">{title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p></li>)}</ol>
          <p className="mt-7 max-w-3xl text-sm leading-relaxed text-muted-foreground">Pilot targets, not observed results: a first estimate in five minutes, a receipt for every CRM delivery and a human callback within an hour. Sample businesses, prices and contacts are fictional. The demo does not send real email.</p>
          <Suspense fallback={null}><LiveCounters /></Suspense>
        </div></section>
        <section className="folio-shell py-12"><details className="engineering-notes"><summary>Technical notes <span>Architecture &amp; safeguards</span></summary><dl className="space-y-5 py-6">{design.map(([t,d]) => <div key={t}><dt className="font-semibold">{t}</dt><dd className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">{d}</dd></div>)}</dl><a href="https://github.com/sergiogordon/site-builder/blob/main/docs/WALKTHROUGH.md" className="text-link">Architecture walkthrough <ArrowUpRight size={15} aria-hidden /></a></details></section>
      </main>
      <footer className="border-t"><div className="folio-shell flex flex-wrap justify-between gap-3 py-6 text-sm text-muted-foreground"><span>Sergio Gordon · Vercel field engineering assessment</span><a className="text-link" href="https://github.com/sergiogordon/site-builder">Source on GitHub <ArrowUpRight size={15} aria-hidden /></a></div></footer>
    </div>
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
          ? "Drag the handle or use the arrow keys. Original photo and an illustrative rendering shared with permission."
          : "Drag the handle or use the arrow keys. A sample photo alongside an illustrative rendering, not completed work."}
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
    <div className="mt-6 hidden max-w-md items-center gap-4 border-t pt-4 lg:flex">
      <div className="size-16 shrink-0 rounded-md bg-white p-2 [&_svg]:size-full" role="img" aria-label="QR code for the demo quote form" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-sm text-muted-foreground"><span className="block font-medium text-foreground">Open the sample on your phone</span>Scan to open the form. Choose <span className="font-medium">Use sample photos</span> to try it without uploading anything.</p>
    </div>
  );
}

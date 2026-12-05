"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarCheck, Check, CircleCheck, Eye, Info, Loader2, PencilRuler, Phone, Receipt, ScanSearch, Send, Sparkles, Timer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, duration, money } from "@/lib/utils";
import type { EstimateView } from "@/lib/estimate/types";
import { Compare } from "./compare";

function useEstimate(initial: EstimateView) {
  const [view, setView] = useState(initial);
  useEffect(() => {
    if (view.stage === "sent" || view.stage === "failed") return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/estimate/${initial.token}`, { cache: "no-store" });
        if (res.ok && !stop) setView((await res.json()) as EstimateView);
      } catch { /* keep the last good state; the next tick retries */ }
    };
    const t = setInterval(tick, 1500);
    return () => { stop = true; clearInterval(t); };
  }, [initial.token, view.stage]);
  return [view, setView] as const;
}

function useElapsed(since: string, running: boolean) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  return now ? Math.max(0, now - new Date(since).getTime()) : 0;
}

export function EstimateLive({ initial, demo }: { initial: EstimateView; demo: boolean }) {
  const [view, setView] = useEstimate(initial);
  const working = view.stage !== "sent" && view.stage !== "failed";
  const elapsed = useElapsed(view.createdAt, working);
  const first = view.customer.name.split(" ")[0];
  // When the estimate lands while the page is watching, hold the working view
  // a moment so the rendering finishes revealing, then hand over to the result.
  const [hold, setHold] = useState(false);
  const wasWorking = useRef(working);
  useEffect(() => {
    if (wasWorking.current && view.stage === "sent") {
      setHold(true);
      const t = setTimeout(() => setHold(false), view.renders.length ? 1900 : 600);
      wasWorking.current = false;
      return () => clearTimeout(t);
    }
    wasWorking.current = working;
  }, [view.stage, working, view.renders.length]);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-20 sm:px-6">
      {working || hold ? <Working view={view} elapsed={elapsed} first={first} /> : view.stage === "failed" ? <Failed view={view} /> : <div className="animate-rise"><Ready view={view} setView={setView} first={first} demo={demo} /></div>}
    </div>
  );
}

/** Animates a number up to its value once, for the price range as it appears. */
function useCountUp(value: number | null, ms = 900) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (value == null) return;
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      setN(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return n;
}

// Typical timings from preview runs: the photo read takes about 11 s, pricing is
// instant, a rendering about 11 s. The bar follows the real stage and eases
// toward the next one with time, so it never stalls and never claims to be done early.
function progressFor(stage: EstimateView["stage"], visual: boolean, elapsedMs: number) {
  const s = elapsedMs / 1000;
  const ease = (from: number, to: number, t0: number, span: number) => from + (to - from) * (1 - Math.exp(-Math.max(0, s - t0) / span));
  if (stage === "sent") return 100;
  if (stage === "received" || stage === "reading") return ease(4, visual ? 46 : 80, 0, 6);
  if (stage === "pricing") return visual ? 52 : 92;
  return ease(55, 96, 11, 6); // drawing
}

function Working({ view, elapsed, first }: { view: EstimateView; elapsed: number; first: string }) {
  const visual = view.business.visual;
  const preview = view.preview;
  const done = view.stage === "sent";
  const steps = [
    { stage: "reading", icon: ScanSearch, label: view.photos.length ? "Photos read and job scoped" : "Job scoped from your note", doing: view.photos.length ? "Looking closely at your photos" : "Reading your note" },
    { stage: "pricing", icon: Receipt, label: "Every line priced", doing: "Pricing each line from today's cost sheet" },
    ...(visual ? [{ stage: "drawing", icon: PencilRuler, label: "Concept drawn on your photo", doing: `Drawing the concept on your own ${view.business.treatment === "landscaping" ? "yard" : "photo"}` }] : []),
    { stage: "sent", icon: Send, label: "Estimate ready", doing: "Sending it to you" },
  ] as const;
  // The lead is saved before this page loads, so "received" is already done.
  const current = view.stage === "received" ? "reading" : view.stage;
  const at = done ? steps.length : steps.findIndex((s) => s.stage === current);
  const progress = progressFor(view.stage, visual, elapsed);
  const low = useCountUp(preview?.range?.low ?? null);
  const high = useCountUp(preview?.range?.high ?? null);
  const lead = view.photos[0];
  const render = lead ? view.renders.find((r) => r.index === lead.index) : undefined;
  const reading = view.stage === "received" || view.stage === "reading";

  return (
    <div className="pt-8 sm:pt-12">
      <div className="flex items-center gap-3">
        <Badge variant="brand" className="gap-1.5"><Timer aria-hidden /> <span className="font-mono tabular-nums">{duration(elapsed)}</span></Badge>
        <span className="text-sm text-muted-foreground">{done ? "Ready" : "Usually ready in under a minute"}</span>
      </div>
      <h1 className="mt-4 max-w-3xl font-display text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl">
        {done ? `${first}, here it is.` : `Thanks, ${first}. We're working on your ${view.business.treatment === "landscaping" ? "yard" : "estimate"} now.`}
      </h1>
      <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Estimate progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <div className="h-full rounded-full bg-brand transition-[width] duration-1000 ease-out" style={{ width: `${progress}%` }} />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-start">
        {lead ? (
          <figure>
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-muted ring-1 ring-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={lead.url} alt="Your photo" className={cn("absolute inset-0 size-full object-cover transition-[filter] duration-700", !render && !reading && visual && "saturate-[0.85]")} />
              {reading && <span className="absolute inset-x-0 top-0 h-1/3 animate-[scan_2.4s_ease-in-out_infinite] bg-gradient-to-b from-transparent via-white/45 to-transparent" aria-hidden />}
              {!reading && visual && !render && <span className="absolute inset-0 animate-[sheen_2.6s_ease-in-out_infinite] bg-[linear-gradient(105deg,transparent_35%,rgba(255,255,255,0.32)_50%,transparent_65%)] bg-[length:250%_100%]" aria-hidden />}
              {render && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={render.url} alt="Concept drawn on your photo" className="absolute inset-0 size-full animate-[wipe_1.6s_cubic-bezier(0.65,0,0.35,1)_both] object-cover" />
              )}
              <span className="absolute top-3 left-3 flex max-w-[85%] items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                {render ? <><Sparkles className="size-3.5" aria-hidden /> Concept ready</>
                  : reading ? <><ScanSearch className="size-3.5" aria-hidden /> Reading your photo</>
                  : visual ? <><PencilRuler className="size-3.5" aria-hidden /> <span className="truncate">Drawing{preview ? `: ${preview.concept.title}` : " your concept"}</span></>
                  : <><Receipt className="size-3.5" aria-hidden /> Pricing</>}
              </span>
            </div>
            {view.photos.length > 1 && (
              <ul className="mt-2 grid grid-cols-5 gap-2">
                {view.photos.map((p) => (
                  <li key={p.id} className="relative aspect-square overflow-hidden rounded-md ring-1 ring-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={view.renders.find((r) => r.index === p.index)?.url ?? p.url} alt="" className="size-full object-cover" />
                  </li>
                ))}
              </ul>
            )}
          </figure>
        ) : null}

        <div className="space-y-4">
          <Card className="gap-0 py-1.5">
            <CardContent className="px-1.5">
              <ol>
                {steps.map((s, i) => {
                  const ok = i < at;
                  const active = i === at;
                  return (
                    <li key={s.stage} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors", active && "bg-brand-soft/60")}>
                      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full border transition-colors", ok ? "border-brand bg-brand text-brand-foreground" : active ? "animate-pulse-ring border-brand bg-card text-brand" : "bg-muted text-muted-foreground")}>
                        {ok ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden /> : active ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <s.icon className="size-3.5" aria-hidden />}
                      </span>
                      <span className={cn("text-sm", ok ? "font-medium" : active ? "shimmer-text font-medium" : "text-muted-foreground")}>{ok ? s.label : active ? `${s.doing}…` : s.label}</span>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>

          <Card className="gap-0 py-0">
            <CardContent className="p-4" aria-live="polite">
              <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"><Eye className="size-3.5" aria-hidden /> What we noticed</p>
              {preview ? (
                <ul className="mt-2.5 space-y-2 text-sm">
                  {preview.observations.map((o, i) => (
                    <li key={o} className="flex animate-rise gap-2" style={{ animationDelay: `${i * 140}ms` }}><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {o}</li>
                  ))}
                </ul>
              ) : (
                <div className="mt-3 space-y-2.5" aria-hidden>
                  {[92, 78, 85].map((w) => <div key={w} className="h-3.5 animate-pulse rounded bg-muted" style={{ width: `${w}%` }} />)}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className={cn("gap-0 py-0 transition-colors duration-500", preview?.range && "border-brand/40 bg-brand-soft/30")}>
            <CardContent className="p-4" aria-live="polite">
              <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"><Receipt className="size-3.5" aria-hidden /> Your estimate</p>
              {preview?.range ? (
                <div className="animate-rise">
                  <p className="mt-1.5 font-display text-3xl font-semibold tracking-tight tabular-nums">{money(low)} to {money(high)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{preview.range.lines} items priced from today&apos;s cost sheet.{visual && !done ? " The itemized list opens with your concept." : ""}</p>
                </div>
              ) : (
                <div className="mt-2.5 space-y-2" aria-hidden>
                  <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted" />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">You can leave this page open or come back to this link; {view.business.name} gets your request either way.</p>
      <style>{`
        @keyframes scan { 0% { transform: translateY(-100%); } 100% { transform: translateY(300%); } }
        @keyframes sheen { 0% { background-position: 120% 0; } 100% { background-position: -120% 0; } }
        @keyframes wipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
        @media (prefers-reduced-motion: reduce) { [class*="animate-["] { animation: none !important; } }
      `}</style>
    </div>
  );
}

function Failed({ view }: { view: EstimateView }) {
  return (
    <div className="mx-auto max-w-xl pt-16 text-center">
      <h1 className="font-display text-3xl font-semibold tracking-tight">We have your request.</h1>
      <p className="mt-3 text-muted-foreground">We couldn&apos;t build an instant estimate this time, so {view.business.name} will call you with one.</p>
      <Button asChild size="lg" className="mt-6"><a href={`tel:${view.business.phone.replace(/[^0-9+]/g, "")}`}><Phone aria-hidden /> {view.business.phone}</a></Button>
    </div>
  );
}

function Ready({ view, setView, first, demo }: { view: EstimateView; setView: (v: EstimateView) => void; first: string; demo: boolean }) {
  const { draft, pricing } = view;
  const [booking, setBooking] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  if (!draft || !pricing) return null;
  // Pair by source index, not position: if one photo's rendering failed, the others still line up with their own photo.
  const pairs = view.renders.map((r) => ({ render: r, photo: view.photos.find((p) => p.index === r.index) })).filter((p) => p.photo !== undefined) as { render: (typeof view.renders)[number]; photo: (typeof view.photos)[number] }[];
  const tel = `tel:${view.business.phone.replace(/[^0-9+]/g, "")}`;

  async function book() {
    setBooking(true);
    try {
      const res = await fetch(`/api/estimate/${view.token}/accept`, { method: "POST" });
      if (res.ok) setView({ ...view, acceptedAt: new Date().toISOString() });
    } finally {
      setBooking(false);
    }
  }

  return (
    <div ref={top} className="animate-rise pt-8 sm:pt-12">
      <div className="flex flex-wrap items-center gap-2">
        {view.elapsedMs != null && <Badge variant="brand" className="gap-1.5"><CircleCheck aria-hidden /> Ready in {duration(view.elapsedMs)}</Badge>}
        {view.source === "template" && <Badge variant="warn"><Info aria-hidden /> Standard scope, not read from photos</Badge>}
        <Badge variant="outline">First estimate · confirmed on site</Badge>
      </div>
      <h1 className="mt-4 max-w-3xl font-display text-4xl leading-[1.04] font-semibold tracking-tight text-balance sm:text-6xl">
        {pairs.length ? `${first}, here's your ${view.business.treatment === "landscaping" ? "yard" : "project"}, reimagined.` : `${first}, here's what we see and what it costs.`}
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground">{draft.summary}</p>

      {pairs.length > 0 && (
        <section className="mt-8" aria-label="Concept renderings">
          {pairs.length === 1 ? (
            <Compare before={pairs[0].photo.url} after={pairs[0].render.url} alt={draft.concept.title} />
          ) : (
            <Tabs defaultValue="0">
              <TabsList>{pairs.map((_, i) => <TabsTrigger key={i} value={String(i)}><Eye aria-hidden /> View {i + 1}</TabsTrigger>)}</TabsList>
              {pairs.map((p, i) => <TabsContent key={i} value={String(i)}><Compare before={p.photo.url} after={p.render.url} alt={draft.concept.title} /></TabsContent>)}
            </Tabs>
          )}
          <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="size-3.5" aria-hidden /> Drag to compare. An AI concept drawn on your own photo to show the idea, not a construction drawing.
          </p>
        </section>
      )}

      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-8">
          <section>
            <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-brand uppercase">The plan</p>
            <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight sm:text-3xl">{draft.concept.title}</h2>
            <p className="mt-2 leading-relaxed text-muted-foreground">{draft.concept.description}</p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {draft.observations.map((o) => (
                <li key={o} className="flex gap-2.5 rounded-lg border bg-card p-3 text-sm leading-snug"><ScanSearch className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {o}</li>
              ))}
            </ul>
          </section>

          <section>
            <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-brand uppercase">Itemized estimate</p>
            <Card className="mt-2 gap-0 overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-secondary/60 hover:bg-secondary/60">
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Materials</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Labor</TableHead>
                    <TableHead className="text-right">Line total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pricing.lines.map((l) => (
                    <TableRow key={l.sku}>
                      <TableCell className="max-w-[18rem] whitespace-normal">
                        <span className="font-medium">{l.name}</span>
                        {l.why && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{l.why}</span>}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[13px] whitespace-nowrap tabular-nums">{l.qty} <span className="text-muted-foreground">{l.unit}</span></TableCell>
                      <TableCell className="hidden text-right font-mono text-[13px] tabular-nums sm:table-cell">{l.materials ? money(l.materials) : "–"}</TableCell>
                      <TableCell className="hidden text-right font-mono text-[13px] tabular-nums sm:table-cell">{l.labor ? money(l.labor) : "–"}</TableCell>
                      <TableCell className="text-right font-mono text-[13px] font-medium tabular-nums">{money(l.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={2} className="text-muted-foreground">Materials {money(pricing.materials)} · Labor {money(pricing.labor)} <span className="hidden sm:inline">({pricing.laborHours} crew hours)</span></TableCell>
                    <TableCell className="hidden sm:table-cell" /><TableCell className="hidden sm:table-cell" />
                    <TableCell className="text-right font-mono tabular-nums">{money(pricing.subtotal)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </Card>
            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              Priced line by line from {pricing.supplier.replace(/\s*\(.*\)$/, "")}&apos;s current price list and {view.business.name}&apos;s crew rate. Tax not included.
            </p>
          </section>

          <section>
            <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-brand uppercase">What we assumed</p>
            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {draft.assumptions.map((a) => <li key={a} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden /> {a}</li>)}
            </ul>
          </section>
        </div>

        <aside className="lg:sticky lg:top-6 lg:self-start">
          <Card className="gap-0 overflow-hidden py-0 shadow-lg shadow-black/5">
            <div className="bg-primary px-6 py-6 text-primary-foreground">
              <p className="text-sm opacity-75">Estimated total</p>
              <p className="mt-1 font-display text-4xl font-semibold tracking-tight tabular-nums">{money(pricing.low)} <span className="opacity-60">to</span> {money(pricing.high)}</p>
              <p className="mt-2 text-sm leading-snug opacity-75">A range because photos can&apos;t show everything. We confirm one fixed price in person, before any work.</p>
            </div>
            <CardContent className="space-y-3 px-6 py-5">
              {view.acceptedAt ? (
                <div className="flex items-start gap-3 rounded-lg bg-brand-soft/70 p-3 text-sm">
                  <CalendarCheck className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
                  <span><strong className="font-medium">Site visit requested.</strong> {view.business.name} will call you to pick a time.</span>
                </div>
              ) : (
                <Button variant="brand" size="lg" className="w-full" onClick={book} disabled={booking}>
                  {booking ? <Loader2 className="animate-spin" aria-hidden /> : <CalendarCheck aria-hidden />} Book my free site visit
                </Button>
              )}
              <Button asChild variant="outline" size="lg" className="w-full"><a href={tel}><Phone aria-hidden /> Call {view.business.phone}</a></Button>
              <p className="pt-1 text-center text-xs text-muted-foreground">{view.business.name} · {view.business.area}</p>
            </CardContent>
          </Card>
          {demo && (
            <div className="mt-4 rounded-lg border border-dashed p-3.5 text-xs leading-relaxed text-muted-foreground">
              <p className="mb-1 font-mono text-[10px] font-semibold tracking-[0.14em] text-foreground uppercase">Demo · how this was made</p>
              {view.source === "ai"
                ? <>Scoped by <code className="text-foreground">{view.model}</code>{view.renderModel && <> and drawn by <code className="text-foreground">{view.renderModel}</code></>} through Vercel AI Gateway. </>
                : <>The model was unavailable, so this is the labeled template scope. </>}
              Prices were computed in code from the cost sheet; the model never sees or writes a price. A durable Vercel Workflow ran every step.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarCheck, Camera, Check, CircleCheck, Eye, Info, Loader2, PencilRuler, Phone, Receipt, ScanSearch, Send, Sparkles, Timer,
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

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-20 sm:px-6">
      {working ? <Working view={view} elapsed={elapsed} first={first} /> : view.stage === "failed" ? <Failed view={view} /> : <Ready view={view} setView={setView} first={first} demo={demo} />}
    </div>
  );
}

function Working({ view, elapsed, first }: { view: EstimateView; elapsed: number; first: string }) {
  const visual = view.business.visual;
  const steps = [
    { stage: "received", icon: Camera, label: view.photos.length ? `${view.photos.length} photo${view.photos.length === 1 ? "" : "s"} received` : "Request received", doing: "Saving your request" },
    { stage: "reading", icon: ScanSearch, label: view.photos.length ? "Photos read and job scoped" : "Job scoped from your note", doing: view.photos.length ? "Looking closely at your photos" : "Reading your note" },
    ...(visual ? [{ stage: "drawing", icon: PencilRuler, label: "Concept drawn on your photo", doing: `Drawing the concept on your own ${view.business.treatment === "landscaping" ? "yard" : "photo"}` }] : []),
    { stage: "pricing", icon: Receipt, label: "Every line priced", doing: "Pricing each line from today's cost sheet" },
    { stage: "sent", icon: Send, label: "Estimate ready", doing: "Sending it to you" },
  ] as const;
  // The lead is saved before this page loads, so "received" is always done.
  const current = view.stage === "received" ? "reading" : view.stage;
  const at = steps.findIndex((s) => s.stage === current);
  return (
    <div className="mx-auto max-w-2xl pt-10 sm:pt-16">
      <Badge variant="brand" className="mb-4 gap-1.5"><Timer aria-hidden /> <span className="font-mono tabular-nums">{duration(elapsed)}</span></Badge>
      <h1 className="font-display text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl">Thanks, {first}. Your estimate is on its way.</h1>
      <p className="mt-4 max-w-xl text-lg text-muted-foreground">
        {view.business.name} is putting it together now. Most are ready in a couple of minutes. You can leave this page open or come back to this link.
      </p>
      <Card className="mt-8 gap-0 py-2">
        <CardContent className="px-2">
          <ol>
            {steps.map((s, i) => {
              const done = i < at;
              const active = i === at;
              return (
                <li key={s.stage} className={cn("flex items-center gap-4 rounded-lg px-4 py-3.5 transition-colors", active && "bg-brand-soft/60")}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-full border transition-colors", done ? "border-brand bg-brand text-brand-foreground" : active ? "animate-pulse-ring border-brand bg-card text-brand" : "bg-muted text-muted-foreground")}>
                    {done ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : active ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <s.icon className="size-4" aria-hidden />}
                  </span>
                  <span className={cn("text-[15px]", done ? "font-medium" : active ? "shimmer-text font-medium" : "text-muted-foreground")}>{done ? s.label : active ? `${s.doing}…` : s.label}</span>
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>
      {view.photos.length > 0 && (
        <ul className="mt-6 grid grid-cols-4 gap-2">
          {view.photos.map((p) => (
            <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg ring-1 ring-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="Your photo" className="size-full object-cover" />
              {(view.stage === "received" || view.stage === "reading") && <span className="absolute inset-x-0 top-0 h-1/3 animate-[scan_2.4s_ease-in-out_infinite] bg-gradient-to-b from-transparent via-white/45 to-transparent" aria-hidden />}
            </li>
          ))}
        </ul>
      )}
      <style>{`@keyframes scan { 0% { transform: translateY(-100%); } 100% { transform: translateY(300%); } }`}</style>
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
  const [bookError, setBookError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  if (!draft || !pricing) return null;
  // Pair by source index, not position: if one photo's rendering failed, the others still line up with their own photo.
  const pairs = view.renders.map((r) => ({ render: r, photo: view.photos.find((p) => p.index === r.index) })).filter((p) => p.photo !== undefined) as { render: (typeof view.renders)[number]; photo: (typeof view.photos)[number] }[];
  const tel = `tel:${view.business.phone.replace(/[^0-9+]/g, "")}`;

  async function book() {
    setBooking(true);
    setBookError(null);
    try {
      const res = await fetch(`/api/estimate/${view.token}/accept`, { method: "POST" });
      if (res.ok) setView({ ...view, acceptedAt: new Date().toISOString() });
      else setBookError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't go through. Please try again or call us.");
    } catch {
      setBookError("That didn't go through. Please try again or call us.");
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
              {bookError && <p role="alert" className="text-sm text-red-700">{bookError}</p>}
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

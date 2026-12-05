"use client";

import { useEffect, useState, useTransition } from "react";
import {
  AlertTriangle, ArrowUpRight, BellRing, CalendarCheck, Camera, Check, ChevronDown, CircleDashed, CloudOff, Database, Inbox, Loader2,
  PencilRuler, PhoneCall, Receipt, RefreshCw, ScanSearch, Send, ShieldCheck, Images, Timer, UserRound, Workflow, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { featureLead, markContacted, startCrmDrill } from "@/lib/actions";
import { EVENT_LABELS } from "@/lib/lead-labels";
import type { LeadCard, LeadFeed } from "@/lib/lead-feed";
import { cn, duration, money } from "@/lib/utils";

type NodeState = "done" | "active" | "retry" | "warn" | "todo" | "skip";
type Node = { key: string; icon: typeof Check; label: string; state: NodeState; note?: string };

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", second: "2-digit" });

function useFeed(tenantId: string, initial: LeadFeed) {
  const [feed, setFeed] = useState(initial);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/api/dashboard/leads?tenant=${tenantId}`, { cache: "no-store" });
        if (res.ok && !stop) setFeed((await res.json()) as LeadFeed);
      } catch { /* next poll retries */ }
    };
    const poll = setInterval(load, 2000);
    const clock = setInterval(() => setTick((n) => n + 1), 1000);
    return () => { stop = true; clearInterval(poll); clearInterval(clock); };
  }, [tenantId]);
  return { feed, tick, refresh: async () => {
    const res = await fetch(`/api/dashboard/leads?tenant=${tenantId}`, { cache: "no-store" });
    if (res.ok) setFeed((await res.json()) as LeadFeed);
  } };
}

/** Seconds until `at + seconds`, measured against the server clock so a skewed laptop clock can't lie. */
function secondsLeft(at: string, seconds: number, feed: LeadFeed, tick: number, mountedAt: number) {
  void tick;
  const serverNow = new Date(feed.now).getTime() + (Date.now() - mountedAt);
  return Math.max(0, Math.round((new Date(at).getTime() + seconds * 1000 - serverNow) / 1000));
}

function lanes(l: LeadCard, feed: LeadFeed, left: (at: string, s: number) => number) {
  const ev = (type: string) => l.events.filter((e) => e.type === type);
  const has = (type: string) => ev(type).length > 0;
  const last = (type: string) => ev(type).at(-1);

  // Lane 1: what the customer gets.
  const estimating = l.estimateStatus === "working";
  const sent = l.estimateStatus === "sent";
  const rendered = has("render_done");
  const customer: Node[] = [
    { key: "in", icon: Camera, label: l.photos.length ? `${l.photos.length} photo${l.photos.length === 1 ? "" : "s"} in` : "Request in", state: "done", note: time(l.createdAt) },
    { key: "read", icon: ScanSearch, label: "Scoped", state: has("estimate_scoped") ? "done" : estimating ? "active" : "todo", note: l.source === "template" ? "standard scope" : last("estimate_scoped")?.detail?.split(" · ")[0] },
    { key: "price", icon: Receipt, label: "Priced", state: has("estimate_priced") ? "done" : "todo", note: l.range ? `${money(l.range.low)} to ${money(l.range.high)}` : undefined },
    { key: "draw", icon: PencilRuler, label: "Rendering", state: rendered ? "done" : has("render_skipped") ? "skip" : has("estimate_priced") && !sent ? "active" : sent ? "skip" : "todo", note: rendered ? `${ev("render_done").length} view${ev("render_done").length === 1 ? "" : "s"}` : last("render_skipped")?.detail ?? undefined },
    { key: "sent", icon: Send, label: "Estimate sent", state: sent ? "done" : "todo", note: sent && l.sentAt ? `in ${duration(new Date(l.sentAt).getTime() - new Date(l.createdAt).getTime())}` : undefined },
  ];
  if (l.estimateStatus === "none" && !l.token) customer.splice(1, 4);
  if (l.estimateStatus === "failed") {
    // Keep what finished, replace the rest with one clear failure node.
    const keep = customer.filter((n) => n.state === "done" || n.state === "skip");
    customer.splice(0, customer.length, ...keep, { key: "failed", icon: AlertTriangle, label: "Estimate failed", state: "warn", note: "owner calls instead" });
  }

  // Lane 2: the external CRM, where retries show.
  const retries = ev("crm_retry");
  const synced = last("crm_synced");
  const crm: Node[] = retries.map((r, i) => ({ key: `r${i}`, icon: CloudOff, label: `Attempt ${i + 1}`, state: "warn" as NodeState, note: r.detail?.match(/returned (\d+)/)?.[0]?.replace("returned ", "HTTP ") ?? "failed" }));
  if (synced) {
    crm.push({ key: "ok", icon: Database, label: retries.length ? `Attempt ${retries.length + 1}` : "Sent to CRM", state: "done", note: synced.detail?.match(/crm_\w+/)?.[0] ?? "synced" });
  } else if (has("crm_failed")) {
    crm.push({ key: "fail", icon: AlertTriangle, label: "Gave up", state: "warn", note: "lead kept here" });
  } else if (has("crm_skipped")) {
    crm.push({ key: "skip", icon: Database, label: "No CRM configured", state: "skip" });
  } else {
    const lastRetry = retries.at(-1);
    const wait = Number(lastRetry?.detail?.match(/Next try in (\d+)s/)?.[1] ?? 0);
    const s = lastRetry ? left(lastRetry.at, wait) : 0;
    crm.push({ key: "next", icon: RefreshCw, label: lastRetry ? `Attempt ${retries.length + 1}` : "Sending", state: lastRetry ? "retry" : "active", note: lastRetry ? (s > 0 ? `retrying in ${s}s` : "retrying now") : undefined });
  }

  // Lane 3: making sure a person follows up.
  const waiting = last("waiting");
  const contacted = l.status === "contacted";
  const windowLeft = waiting ? left(waiting.at, feed.followUpMinutes * 60) : 0;
  const owner: Node[] = [
    { key: "notify", icon: Inbox, label: "Owner notified", state: has("owner_notified") ? "done" : "active" },
    ...(l.acceptedAt ? [{ key: "accept", icon: CalendarCheck, label: "Customer wants a visit", state: "done" as NodeState }] : []),
    {
      key: "wait", icon: Timer, label: "Callback window",
      state: contacted ? (has("overdue") ? "warn" : "done") : has("overdue") ? "warn" : waiting ? "active" : "todo",
      note: contacted ? undefined : has("overdue") ? "passed" : waiting ? `${duration(windowLeft * 1000)} left` : undefined,
    },
    ...(has("overdue_nudge") ? [{ key: "nudge", icon: BellRing, label: "Owner nudged", state: "warn" as NodeState }] : []),
    { key: "done", icon: PhoneCall, label: contacted ? "Contacted" : l.status === "stale" ? "Closed as stale" : "Awaiting call", state: contacted ? "done" : l.status === "stale" ? "skip" : "todo", note: contacted && last("contacted") ? time(last("contacted")!.at) : undefined },
  ];
  return { customer, crm, owner };
}

const STATE: Record<NodeState, string> = {
  done: "border-emerald-600 bg-emerald-600 text-white",
  active: "border-brand bg-card text-brand animate-pulse-ring",
  retry: "border-amber-500 bg-amber-50 text-amber-700",
  warn: "border-amber-500 bg-amber-500 text-white",
  todo: "border-border bg-muted text-muted-foreground",
  skip: "border-dashed border-border bg-card text-muted-foreground/70",
};

function Lane({ title, icon: Icon, nodes }: { title: string; icon: typeof Check; nodes: Node[] }) {
  return (
    <div className="grid gap-2 py-3 sm:grid-cols-[8.5rem_1fr] sm:items-start sm:gap-4">
      <p className="flex items-center gap-1.5 pt-1.5 text-xs font-medium text-muted-foreground"><Icon className="size-3.5" aria-hidden /> {title}</p>
      <ol className="flex flex-wrap gap-x-1 gap-y-3">
        {nodes.map((n, i) => (
          <li key={n.key} className="flex animate-rise items-start">
            {i > 0 && <span className={cn("mt-[15px] h-px w-4 sm:w-7", n.state === "todo" ? "bg-border" : "bg-foreground/30")} aria-hidden />}
            <div className="flex w-[5.5rem] flex-col items-center text-center sm:w-24">
              <span className={cn("grid size-8 place-items-center rounded-full border transition-colors duration-500", STATE[n.state])}>
                {n.state === "active" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : n.state === "retry" ? <RefreshCw className="size-4 animate-spin [animation-duration:2.5s]" aria-hidden /> : <n.icon className="size-4" aria-hidden />}
              </span>
              <span className={cn("mt-1.5 text-xs leading-tight font-medium", n.state === "todo" || n.state === "skip" ? "text-muted-foreground" : "")}>{n.label}</span>
              {n.note && <span className={cn("mt-0.5 font-mono text-[10.5px] leading-tight break-words tabular-nums", n.state === "warn" || n.state === "retry" ? "text-amber-700" : "text-muted-foreground")}>{n.note}</span>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function FeaturePermission({ id, pair, reload }: { id: string; pair: NonNullable<LeadCard["featurePair"]>; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function toggle(next: boolean) { if (busy) return; setOpen(next); setConfirmed(false); setError(""); }
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild><Button variant="outline" size="sm"><Images aria-hidden /> Feature on site</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Publish this photo pair?</DialogTitle>
          <DialogDescription>Anyone can see both images on the public business site. For the demo landscaper, they also appear on the public proposal. This replaces the current featured pair.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {[[pair.src, "Original photo"], [pair.after, "Illustrative rendering"]].map(([url, label]) => (
            <figure key={label} className="min-w-0"><img src={url} alt={label} className="aspect-[4/3] w-full rounded-md border object-contain bg-muted" /><figcaption className="mt-1.5 text-xs text-muted-foreground">{label}</figcaption></figure>
          ))}
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-md border bg-muted/40 p-3.5 text-sm leading-relaxed">
          <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} className="mt-1 size-4 shrink-0 accent-primary" />
          I have permission from the rights holder to publish both of these images on the public pages described above.
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => toggle(false)} disabled={busy}>Cancel</Button>
          <Button type="button" disabled={!confirmed || busy} onClick={() => start(async () => {
            if (!confirmed) return;
            try {
              const r = await featureLead(id, true, {confirmed: true, photoId: pair.photoId, renderId: pair.renderId});
              if (r?.error) { setError(r.error); return; }
              setOpen(false); setConfirmed(false); toast.success("Photo pair published"); await reload();
            } catch { setError("Could not publish this pair. Please try again."); }
          })}>{busy && <Loader2 className="animate-spin" aria-hidden />} Publish photo pair</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Lead({ l, feed, left, reload }: { reload: () => Promise<void>; l: LeadCard; feed: LeadFeed; left: (at: string, s: number) => number }) {
  const [pending, start] = useTransition();
  const [featuring, startFeature] = useTransition();
  const [open, setOpen] = useState(false);
  const { customer, crm, owner } = lanes(l, feed, left);
  const featured = feed.featuredQuoteId === l.id;
  const tone = { new: "info", contacted: "ok", overdue: "warn", stale: "muted" } as const;
  return (
    <Card id={l.id} className="scroll-mt-24 gap-0 overflow-hidden py-0">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
        {(l.renders[0] ?? l.photos[0]) && (
          <a href={l.token ? `/e/${l.token}` : undefined} target="_blank" rel="noreferrer" aria-label={`Open estimate for ${l.name}`} className="relative block size-20 shrink-0 overflow-hidden rounded-lg ring-1 ring-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={l.renders[0] ?? l.photos[0]} alt="" className="size-full object-cover" />
            {l.renders[0] && <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[9px] font-medium tracking-wide text-white uppercase">Concept</span>}
          </a>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{l.name}</h3>
            <Badge variant={tone[l.status]}>{l.status}</Badge>
            {l.range && <Badge variant="outline" className="font-mono tabular-nums">{money(l.range.low)} to {money(l.range.high)}</Badge>}
            {l.source === "template" && <Tooltip content="No model answered, so the estimate used the labeled standard scope."><Badge variant="warn">template scope</Badge></Tooltip>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{l.service || "General request"} · {time(l.createdAt)} · {l.phone}</p>
          {l.message && <p className="mt-2 line-clamp-2 max-w-prose text-sm">&ldquo;{l.message}&rdquo;</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {l.token && <Button asChild variant="outline" size="sm"><a href={`/e/${l.token}`} target="_blank" rel="noreferrer">Customer view <ArrowUpRight aria-hidden /></a></Button>}
          {(featured || l.featurePair) && (
            featured ? <Button variant="secondary" size="sm" disabled={featuring} onClick={() => startFeature(async () => {
              try { const r = await featureLead(l.id, false); if (r?.error) toast.error(r.error); else { toast.success("Photos removed from public display"); await reload(); } }
              catch { toast.error("Could not remove the photos. Please try again."); }
            })}>{featuring ? <Loader2 className="animate-spin" aria-hidden /> : <Images aria-hidden />} Remove from site</Button>
            : l.featurePair && <FeaturePermission key={l.featurePair.photoId + ":" + l.featurePair.renderId} id={l.id} pair={l.featurePair} reload={reload} />
          )}
          {l.status !== "contacted" && (
            <Button size="sm" disabled={pending} onClick={() => start(() => markContacted(l.id))}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <PhoneCall aria-hidden />} Mark contacted
            </Button>
          )}
        </div>
      </div>
      <div className="divide-y border-t bg-secondary/40 px-5">
        <Lane title="Customer" icon={UserRound} nodes={customer} />
        <Lane title="Agency CRM" icon={Database} nodes={crm} />
        <Lane title="Follow-up" icon={PhoneCall} nodes={owner} />
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between border-t px-5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:bg-secondary/40">
        <span className="flex items-center gap-1.5"><Workflow className="size-3.5" aria-hidden /> Workflow run {l.runId ? <code className="font-mono">{l.runId.slice(0, 22)}</code> : ""} · {l.events.length} recorded steps</span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ol className="space-y-1.5 border-t bg-card px-5 py-4 font-mono text-xs">
          {l.events.map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="shrink-0 text-muted-foreground tabular-nums">{time(e.at)}</span>
              <span><span className={cn("font-medium", /retry|failed|overdue|stale|skipped/.test(e.type) && "text-amber-700")}>{EVENT_LABELS[e.type] ?? e.type}</span>{e.detail && <span className="text-muted-foreground"> · {e.detail}</span>}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function LeadsLive({ tenantId, initial, siteHref }: { tenantId: string; initial: LeadFeed; siteHref: string | null }) {
  const { feed, tick, refresh } = useFeed(tenantId, initial);
  const [mountedAt] = useState(() => Date.now());
  const [fetchedAt, setFetchedAt] = useState(mountedAt);
  const [pending, start] = useTransition();
  useEffect(() => setFetchedAt(Date.now()), [feed]);
  const left = (at: string, s: number) => secondsLeft(at, s, feed, tick, fetchedAt);
  const drill = Math.max(0, feed.drillSecondsLeft - Math.round((Date.now() - fetchedAt) / 1000));

  return (
    <div className="space-y-4">
      <Card className={cn("gap-0 py-0 transition-colors", drill > 0 && "border-amber-400 bg-amber-50")}>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", drill > 0 ? "bg-amber-500 text-white" : "bg-emerald-100 text-emerald-700")}>
            {drill > 0 ? <CloudOff className="size-5" aria-hidden /> : <ShieldCheck className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1 text-sm">
            {drill > 0 ? (
              <>
                <p className="font-semibold text-amber-950">Outage drill: the CRM is rejecting this workspace&apos;s leads for {drill}s</p>
                <p className="text-amber-900/80">Send an estimate request now. The customer still gets their estimate; the CRM sync retries until the drill ends, then lands exactly once.</p>
              </>
            ) : (
              <>
                <p className="font-semibold">Agency CRM {feed.crm ? <span className="font-normal text-muted-foreground">· connected</span> : <span className="font-normal text-muted-foreground">· not configured in this environment</span>}</p>
                <p className="text-muted-foreground">Test delivery during an outage. The CRM pauses for 45 seconds in this workspace only.</p>
              </>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {siteHref && <Button asChild variant="outline" size="sm"><a href={`${siteHref}#quote`} target="_blank" rel="noreferrer">Open site <ArrowUpRight aria-hidden /></a></Button>}
            <Button
              variant={drill > 0 ? "outline" : "default"} size="sm" disabled={pending || !feed.crm}
              onClick={() => start(async () => {
                const r = await startCrmDrill(drill === 0);
                if (r?.error) toast.error(r.error); else toast(drill === 0 ? "Outage drill started for 45 seconds" : "Drill ended");
                await refresh();
              })}
            >
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Zap aria-hidden />} {drill > 0 ? "End drill" : "Start outage drill"}
            </Button>
          </div>
        </div>
      </Card>

      {feed.leads.length === 0 ? (
        <Card className="items-center gap-2 px-6 py-14 text-center">
          <CircleDashed className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">No leads yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">Requests from the published site will appear here with their estimate, delivery status and callback history.</p>
          {siteHref && <Button asChild className="mt-2"><a href={`${siteHref}#quote`} target="_blank" rel="noreferrer">Request an estimate <ArrowUpRight aria-hidden /></a></Button>}
        </Card>
      ) : (
        <ul className="space-y-4">{feed.leads.map((l) => <li key={l.id}><Lead l={l} feed={feed} left={left} reload={refresh} /></li>)}</ul>
      )}
    </div>
  );
}

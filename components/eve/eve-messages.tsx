import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import type { EveMessage, EveToolPart } from "eve/react";
import { Button } from "@/components/ui/button";
import { DesignerReply } from "@/components/quote/designer-reply";
import { saveEveQuoteEdits, type EveQuoteEditPlan } from "@/lib/concierge/eve-quote-edits";
import type { EveConcept } from "@/lib/estimate/eve-concept";
import { cn } from "@/lib/utils";

export type ConceptControls = {
  revisions: Record<string, EveConcept[]>;
  quoteEdits: ReadonlyMap<string, EveQuoteEditPlan>;
  onRetry?: () => void;
  onView: (callId: string, trigger: HTMLButtonElement) => void;
  onChangeDesign?: (photoId?: string) => void;
};
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function waitingOnApproval(messages: readonly EveMessage[]) {
  return messages.some((m) => m.parts.some((p) => p.type === "tool" && p.state === "approval" && p.interaction?.status === "open"));
}

export function completedConcept(part: EveToolPart): (EveConcept & { photoId?: string }) | null {
  if (part.name !== "render_concept" || part.state !== "completed") return null;
  const output = part.output as (Partial<EveConcept> & { status?: string; photoId?: string }) | undefined;
  if (output?.status !== "ready" || !output.url || !output.beforeUrl) return null;
  return { url: output.url, beforeUrl: output.beforeUrl, editToken: output.editToken, photoId: output.photoId };
}

function Bubble({ who, children }: { who: "eve" | "you"; children: React.ReactNode }) {
  return (
    <div className={cn("w-fit max-w-[92%] rounded-2xl px-3.5 py-2.5 leading-relaxed break-words",
      who === "you" ? "ml-auto rounded-br-sm bg-brand text-brand-foreground" : "rounded-bl-sm bg-secondary/70")}>
      <span className="sr-only">{who === "you" ? "You: " : "Eve: "}</span>
      {children}
    </div>
  );
}

export function Message({ message, onAnswer, answering, concepts }: { message: EveMessage; onAnswer: (interactionId: string, optionId: string) => void; answering: boolean; concepts: ConceptControls }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
    return text ? <Bubble who="you"><p className="whitespace-pre-line">{text}</p></Bubble> : null;
  }
  return (
    <>
      {message.parts.map((part, i) => {
        if (part.type === "text") return part.text.trim() ? <Bubble key={part.id ?? i} who="eve"><DesignerReply text={part.text} /></Bubble> : null;
        if (part.type === "tool") return <ToolCard key={part.callId} part={part} onAnswer={onAnswer} answering={answering} concepts={concepts} />;
        return null;
      })}
    </>
  );
}

type Estimate = { low: number; high: number; subtotal?: number; supplier?: string; lines?: { name: string; qty: number; unit: string; total: number }[] };

export function toolStatus(part: EveToolPart) {
  if (part.name === "submit_quote" && part.state === "approval" && part.interaction?.status !== "open") return "Sending your answer…";
  if (part.state !== "streaming" && part.state !== "requested" && part.state !== "running") return null;
  switch (part.name) {
    case "update_design": return "Updating your estimate…";
    case "render_concept": return "Drawing the design on your photo…";
    case "submit_quote": return "Sending your request to the crew…";
    default: return null;
  }
}

function ToolCard({ part, onAnswer, answering, concepts }: { part: EveToolPart; onAnswer: (interactionId: string, optionId: string) => void; answering: boolean; concepts: ConceptControls }) {
  const progress = toolStatus(part);
  if (progress) return <Status>{progress}</Status>;
  if (part.name === "update_design") {
    const out = part.output as { change?: string; description?: string; estimate?: Estimate } | undefined;
    if (part.state !== "completed" || !out?.estimate) return null;
    return <EstimateCard title="Updated estimate" estimate={out.estimate} detail={out.description} onChangeDesign={concepts.onChangeDesign} />;
  }
  if (part.name === "render_concept") {
    const ready = completedConcept(part);
    if (ready) {
      const thumbnail = concepts.revisions[part.callId]?.at(-1)?.url ?? ready.url;
      return (
        <button type="button" onClick={(event) => concepts.onView(part.callId, event.currentTarget)} aria-label="View yard concept"
          className="flex w-full items-center gap-3 rounded-xl border bg-card p-2 text-left transition-colors hover:border-brand/40 focus-visible:ring-2 focus-visible:ring-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={thumbnail} alt="" className="h-13 w-17 shrink-0 rounded-md border object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-foreground">Yard concept</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">View and edit</span>
          </span>
          <ArrowRight className="mr-2 size-4 shrink-0 text-brand" aria-hidden />
        </button>
      );
    }
    const out = part.output as { reason?: string } | undefined;
    if (part.state !== "completed" || !out) return null;
    return (
      <div className="space-y-2">
        <Status tone="muted">{out.reason ?? "The drawing isn't available right now."}</Status>
        <Button type="button" variant="outline" disabled={!concepts.onRetry} onClick={concepts.onRetry}>Retry drawing</Button>
      </div>
    );
  }
  if (part.name === "submit_quote") {
    const open = part.interaction?.status === "open" ? part.interaction : null;
    if (part.state === "approval" && open) {
      const options = open.request.options?.length ? open.request.options : [{ id: "approve", label: "Approve" }, { id: "deny", label: "Deny" }];
      return (
        <div className="mr-2 rounded-lg border-2 border-brand/50 bg-card px-3 py-3">
          <p className="font-medium">{open.request.prompt}</p>
          <p className="mt-1 text-xs text-muted-foreground">This saves your request for the crew and opens your estimate page.</p>
          <div className="mt-3 flex gap-2">
            {options.map((o) => {
              const yes = /approve|yes|allow|accept/i.test(o.id + o.label);
              return <Button key={o.id} type="button" size="sm" variant={yes ? "brand" : "outline"} disabled={answering} onClick={() => onAnswer(open.interactionId, o.id)}>{yes ? "Yes, send it" : "Not yet"}</Button>;
            })}
          </div>
        </div>
      );
    }
    if (part.state === "rejected" || part.state === "cancelled") return <Status tone="muted">Not sent. Keep designing, and ask whenever you want the estimate.</Status>;
    const out = part.output as { ok?: boolean; estimateUrl?: string; error?: string; estimate?: Estimate } | undefined;
    if (part.state !== "completed" || !out) return null;
    if (!out.ok || !out.estimateUrl) return <Status tone="muted">{out.error ?? "The request couldn't be sent."}</Status>;
    return (
      <div className="mr-2 rounded-lg border bg-brand-soft/40 px-3 py-3">
        <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4 text-brand" aria-hidden /> Sent to the crew</p>
        {out.estimate && <p className="mt-1 text-xs text-muted-foreground">First estimate {money(out.estimate.low)} to {money(out.estimate.high)}. The final price is confirmed on a site visit.</p>}
        <QuoteReceiptLink url={out.estimateUrl} plan={concepts.quoteEdits.get(part.callId)} />
      </div>
    );
  }
  return null;
}

function QuoteReceiptLink({ url, plan }: { url: string; plan?: EveQuoteEditPlan }) {
  const key = plan ? JSON.stringify(plan) : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; status: "saved" | "partial" | "failed" } | null>(null);
  const status = key && result?.key === key && result.attempt === attempt ? result.status : null;

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    void saveEveQuoteEdits({
      plan: JSON.parse(key) as EveQuoteEditPlan,
      signal,
      post: (body) => fetch("/api/eve/concept/attach", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
      }),
      backoff: (n) => new Promise<void>((resolve) => {
        const done = () => { window.clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
        const timer = window.setTimeout(done, 1000 * 2 ** n);
        signal.addEventListener("abort", done, { once: true });
      }),
    }).then((status) => { if (!signal.aborted) setResult({ key, attempt, status }); });
    return () => controller.abort();
  }, [key, attempt]);

  if (key && !status) return <p role="status" className="mt-3 text-xs text-muted-foreground">Saving image edits to your estimate…</p>;
  const unsaved = status === "failed" || status === "partial";
  return (
    <>
      {unsaved && <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-destructive">
        <span>{status === "partial" ? "Some image edits couldn’t be saved. Your estimate was still sent." : "Image edits couldn’t be saved. Your estimate was still sent."}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry saving edits</Button>
      </div>}
      <Button asChild size="sm" variant="brand" className="mt-3"><a href={url} target="_blank" rel="noopener">Open my estimate <ExternalLink aria-hidden /></a></Button>
    </>
  );
}

export function Status({ children, tone }: { children: React.ReactNode; tone?: "muted" }) {
  return <p className={cn("flex items-center gap-2 text-xs", tone === "muted" ? "text-muted-foreground" : "text-foreground/80")}>{tone !== "muted" && <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />}{children}</p>;
}

function EstimateCard({ title, estimate, detail, onChangeDesign }: { title: string; estimate: Estimate; detail?: string; onChangeDesign?: () => void }) {
  return (
    <div className="mr-2 rounded-lg border bg-card px-3 py-3">
      <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{title}</p>
      <p className="mt-0.5 font-display text-2xl font-semibold">{money(estimate.low)} – {money(estimate.high)}</p>
      {detail && <p className="mt-1 text-xs text-muted-foreground first-letter:uppercase">{detail}</p>}
      {estimate.lines?.length ? (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer font-medium">{estimate.lines.length} priced lines{estimate.supplier ? ` · ${estimate.supplier}` : ""}</summary>
          <ul className="mt-2 space-y-1">
            {estimate.lines.map((l) => <li key={l.name} className="flex justify-between gap-3"><span>{l.name} <span className="text-muted-foreground">({l.qty} {l.unit})</span></span><span className="tabular-nums">{money(l.total)}</span></li>)}
          </ul>
        </details>
      ) : null}
      {onChangeDesign && <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => onChangeDesign()}>Revise estimate</Button>}
    </div>
  );
}

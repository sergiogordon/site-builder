"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, Camera, Check, CircleAlert, Clock3, ImagePlus, Loader2, Lock, MessageSquare, Images, Trash2, Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { designRequestNote, landscapeIdea } from "@/lib/landscape-ideas";
import { prepareImage, videoFrames } from "@/lib/client/images";
import { quoteProfile, quoteService, type QuoteTreatment } from "./quote-content";

export type IntakeProps = {
  tenantId: string;
  businessName: string;
  services: string[];
  treatment: QuoteTreatment;
  /** Copy that changes by trade: what to photograph and what comes back. */
  photoAsk: string;
  photoHint: string;
  promise: string;
  detailPlaceholder: string;
  samples: readonly { key: string; src: string; label: string }[];
  contact: { name: string; phone: string; email: string; address: string };
  /** false in the public demo: the server uses the sample contact, whatever is sent. */
  realContact: boolean;
};

type Shot = { key: string; preview: string; status: "uploading" | "ready" | "error"; id?: string; label: string };
const MAX_PHOTOS = 4;
const STEPS = ["Service", "Photos", "Details"] as const;

function message(status?: number) {
  if (status === 403) return "We couldn't verify your browser. Refresh the page and try again.";
  if (status === 404) return "This site isn't taking requests yet.";
  if (status === 413 || status === 415) return "That file didn't work. Try a JPEG or PNG photo.";
  if (status === 429) return "Too many requests right now. Give it a minute and try again.";
  return "Something went wrong sending that. Check your connection and try again.";
}

export function QuoteIntake(p: IntakeProps) {
  const router = useRouter();
  const profile = quoteProfile(p.treatment);
  const options = [...new Set(p.services.filter((s) => s.trim()))];
  const [step, setStep] = useState(0);
  const [service, setService] = useState<string | null>(null);
  const [designIdeaId, setDesignIdeaId] = useState<string | null>(null);
  const designIdea = landscapeIdea(designIdeaId);
  const noteLimit = 800 - (designIdea ? designRequestNote(designIdea.id, "").length + 2 : 0);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  // Kept in state, not in the inputs, so going Back to add a photo and
  // returning to Details doesn't wipe what the customer already typed.
  const [details, setDetails] = useState({ message: "", ...p.contact });
  const setDetail = (k: keyof typeof details) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDetails((d) => ({ ...d, [k]: e.target.value }));
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef(false);
  const id = useId();
  const ready = shots.filter((s) => s.status === "ready");
  const uploading = shots.some((s) => s.status === "uploading") || busy;

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  // "Request service" links elsewhere on the page preselect that service.
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-quote-service], a[data-quote-idea]") : null;
      const wanted = link?.dataset.quoteService;
      if (!link) return;
      const idea = p.treatment === "landscaping" ? landscapeIdea(link.dataset.quoteIdea) : undefined;
      if (idea) {
        setDesignIdeaId(idea.id);
        setService((current) => current ?? "");
      } else if (wanted !== undefined && p.services.includes(wanted)) {
        setService(wanted);
        setDesignIdeaId(null);
      } else return;
      focusNext.current = true;
      setStep(1);
      setError("");
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [p.services, p.treatment]);

  function go(next: number) {
    focusNext.current = true;
    setError("");
    setStep(next);
  }

  async function upload(blob: Blob, label: string, sample?: string) {
    const key = crypto.randomUUID();
    const preview = URL.createObjectURL(blob);
    setShots((prev) => [...prev, { key, preview, status: "uploading", label }]);
    try {
      const fd = new FormData();
      fd.set("tenantId", p.tenantId);
      fd.set("file", new File([blob], `${key}.jpg`, { type: blob.type || "image/jpeg" }));
      fd.set("label", label);
      if (sample) fd.set("sample", sample);
      // Plain fetch so BotID can attach its proof to the request.
      const res = await fetch("/api/quote/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error(message(res.status));
      const data = (await res.json()) as { id: string };
      setShots((prev) => prev.map((s) => (s.key === key ? { ...s, status: "ready", id: data.id } : s)));
    } catch (err) {
      setShots((prev) => prev.map((s) => (s.key === key ? { ...s, status: "error" } : s)));
      setError(err instanceof Error ? err.message : message());
    }
  }

  async function addFiles(files: FileList | File[]) {
    setError("");
    setBusy(true);
    try {
      let room = MAX_PHOTOS - shots.filter((s) => s.status !== "error").length;
      for (const file of Array.from(files)) {
        if (room <= 0) { setError(`Up to ${MAX_PHOTOS} photos is plenty.`); break; }
        if (file.type.startsWith("video/")) {
          const frames = await videoFrames(file, Math.min(3, room));
          for (const [i, frame] of frames.entries()) { await upload(frame, `Video frame ${i + 1}`); room--; }
        } else if (file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name)) {
          await upload(await prepareImage(file), file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Photo");
          room--;
        } else {
          setError("Add photos or a short video.");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : message());
    } finally {
      setBusy(false);
    }
  }

  async function addSamples() {
    setError("");
    setBusy(true);
    try {
      const have = new Set(shots.map((s) => s.label));
      // Same cap as hand-picked photos: only fill the slots that are left.
      let room = MAX_PHOTOS - shots.filter((s) => s.status !== "error").length;
      for (const s of p.samples) {
        if (have.has(s.label)) continue;
        if (room <= 0) { setError(`Up to ${MAX_PHOTOS} photos is plenty.`); break; }
        room--;
        const res = await fetch(s.src);
        if (!res.ok) throw new Error("Couldn't load the sample photo.");
        await upload(await res.blob(), s.label, s.key);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : message());
    } finally {
      setBusy(false);
    }
  }

  function remove(key: string) {
    setShots((prev) => {
      const gone = prev.find((s) => s.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return prev.filter((s) => s.key !== key);
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 2) return go(step + 1);
    if (sending) return;
    if (details.message.length > noteLimit) {
      setError(`Shorten your notes to ${noteLimit} characters, or remove the design direction.`);
      return;
    }
    const fd = new FormData(event.currentTarget);
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: p.tenantId,
          service: service ?? "",
          message: designRequestNote(designIdeaId, details.message),
          name: details.name,
          phone: details.phone,
          email: details.email,
          address: details.address,
          mediaIds: ready.map((s) => s.id),
          company: String(fd.get("company") ?? ""),
        }),
      });
      if (!res.ok) throw new Error(message(res.status));
      const data = (await res.json()) as { token?: string };
      if (!data.token) throw new Error(message());
      router.push(`/e/${data.token}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : message());
      setSending(false);
    }
  }

  const canContinue = step === 0 ? service !== null : step === 1 ? !uploading : true;

  return (
    <Card className="quote-sheet gap-0 overflow-hidden py-0 shadow-xl shadow-black/10">
      <CardHeader className="gap-4 border-b bg-secondary/60 px-5 py-4 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            <profile.Icon className="size-4 text-brand" aria-hidden /> {profile.kicker}
          </span>
          <Badge variant="brand" className="gap-1.5"><Clock3 aria-hidden /> First estimate</Badge>
        </div>
        <ol className="grid grid-cols-3 gap-2" aria-label="Request progress">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className="min-w-0">
              <span className={cn("block h-1 rounded-full transition-colors", i <= step ? "bg-brand" : "bg-border")} />
              <span className={cn("mt-1.5 flex items-center gap-1.5 text-xs font-medium", i === step ? "text-foreground" : "text-muted-foreground")}>
                <span className={cn("grid size-4 place-items-center rounded-full text-[10px]", i < step ? "bg-brand text-brand-foreground" : i === step ? "bg-foreground text-background" : "bg-border")}>
                  {i < step ? <Check className="size-2.5" strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                {label}
              </span>
            </li>
          ))}
        </ol>
      </CardHeader>

      <form onSubmit={submit} aria-busy={sending}>
        <CardContent className="px-5 py-5 sm:px-6 sm:py-6">
          {designIdea && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-soft/55 px-3 py-2 text-sm">
              <p><span className="text-muted-foreground">Design brief:</span> <strong>{designIdea.title}</strong></p>
              <Button type="button" size="sm" variant="ghost" onClick={() => { setDesignIdeaId(null); setError(""); }}>Remove design direction</Button>
            </div>
          )}
          {step === 0 && (
            <div className="animate-rise">
              <h3 ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight font-semibold tracking-tight outline-none">{profile.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{profile.intro}</p>
              <fieldset className="mt-4 grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">Choose a service</legend>
                {[...options, ""].map((name) => {
                  const o = quoteService(p.treatment, name);
                  const on = service === name;
                  return (
                    <label key={name || "help"} className={cn(
                      "group flex cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 transition-all has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/40",
                      on ? "border-brand bg-brand-soft/50 shadow-sm" : "hover:border-foreground/25",
                    )}>
                      <input type="radio" className="sr-only" name={`${id}-service`} value={name} checked={on} onChange={() => setService(name)} />
                      <span className={cn("grid size-9 shrink-0 place-items-center rounded-md transition-colors", on ? "bg-brand text-brand-foreground" : "bg-secondary text-foreground/70")}>
                        <o.Icon className="size-[18px]" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-tight font-medium">{o.label}</span>
                        {o.description && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{o.description}</span>}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            </div>
          )}

          {step === 1 && (
            <div className="animate-rise">
              <h3 ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight font-semibold tracking-tight outline-none">{p.photoAsk}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{p.photoHint}</p>
              <div
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); }}
                className={cn("mt-4 rounded-xl border-2 border-dashed p-4 transition-colors", drag ? "border-brand bg-brand-soft/60" : "border-input bg-secondary/40")}
              >
                {shots.length > 0 && (
                  <ul className="mb-3 grid grid-cols-4 gap-2">
                    {shots.map((s) => (
                      <li key={s.key} className="group relative aspect-square overflow-hidden rounded-lg bg-muted ring-1 ring-border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s.preview} alt={s.label} className={cn("size-full object-cover", s.status !== "ready" && "opacity-50")} />
                        {s.status === "uploading" && <span className="absolute inset-0 grid place-items-center"><Loader2 className="size-5 animate-spin" aria-label="Uploading" /></span>}
                        {s.status === "error" && <span className="absolute inset-0 grid place-items-center bg-red-600/20"><CircleAlert className="size-5 text-red-700" aria-label="Failed" /></span>}
                        {s.status === "ready" && <span className="absolute bottom-1 left-1 grid size-4 place-items-center rounded-full bg-brand text-brand-foreground"><Check className="size-2.5" strokeWidth={3} aria-hidden /></span>}
                        <button type="button" onClick={() => remove(s.key)} aria-label={`Remove ${s.label}`} className="absolute top-1 right-1 grid size-8 place-items-center rounded-full bg-black/65 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100">
                          <Trash2 className="size-3" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-col items-center gap-3 py-2 text-center">
                  {shots.length === 0 && <span className="grid size-11 place-items-center rounded-full bg-card shadow-sm ring-1 ring-border"><Camera className="size-5 text-brand" aria-hidden /></span>}
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={uploading || shots.length >= MAX_PHOTOS}>
                      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />} {shots.length ? "Add more" : "Add photos or video"}
                    </Button>
                    {p.samples.length > 0 && (
                      <Button type="button" variant="secondary" size="sm" onClick={addSamples} disabled={uploading || shots.length >= MAX_PHOTOS}>
                        <Images aria-hidden /> Use sample photos
                      </Button>
                    )}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Video className="size-3.5" aria-hidden /> Videos stay on your phone. We only take three still frames.</p>
                </div>
                <input ref={fileInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ""; }} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">No photos handy? Continue without them and we&apos;ll estimate from your description.</p>
            </div>
          )}

          {step === 2 && (
            <div className="animate-rise space-y-4">
              <div>
                <h3 ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight font-semibold tracking-tight outline-none">Tell us a little more.</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{p.promise}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-message`}><MessageSquare className="size-3.5 text-muted-foreground" aria-hidden /> What would you like done?</Label>
                <Textarea id={`${id}-message`} name="message" rows={3} maxLength={noteLimit} placeholder={p.detailPlaceholder} value={details.message} onChange={setDetail("message")} />
              </div>
              <div className="rounded-lg border bg-secondary/40 p-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Where should we send it?</span>
                  {!p.realContact && <Badge variant="muted"><Lock aria-hidden /> Demo: sample contact</Badge>}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {([["name", "Name", "name"], ["phone", "Mobile", "tel"], ["email", "Email", "email"], ["address", "Property address", "street-address"]] as const).map(([field, label, auto]) => (
                    <div key={field} className="space-y-1.5">
                      <Label htmlFor={`${id}-${field}`} className="text-xs text-muted-foreground">{label}</Label>
                      <Input id={`${id}-${field}`} name={field} autoComplete={p.realContact ? auto : "off"} type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
                        value={p.realContact ? details[field] : p.contact[field]} onChange={setDetail(field)} readOnly={!p.realContact} required={p.realContact && field !== "address"} className={cn(!p.realContact && "bg-muted text-muted-foreground")} />
                    </div>
                  ))}
                </div>
                {!p.realContact && <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">Sample contact details are used and email is off. Your estimate opens here. Please don’t include personal details in photos or notes.</p>}
              </div>
              <div className="flex items-center gap-3 rounded-lg bg-brand-soft/60 px-3 py-2.5 text-sm">
                <span className="flex -space-x-2">
                  {ready.slice(0, 3).map((s) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={s.key} src={s.preview} alt="" className="size-8 rounded-md object-cover ring-2 ring-card" />
                  ))}
                </span>
                <span className="min-w-0 leading-snug">
                  <strong className="font-medium">{quoteService(p.treatment, service ?? "").label}</strong>
                  <span className="text-muted-foreground"> · {ready.length ? `${ready.length} photo${ready.length === 1 ? "" : "s"}` : "no photos"}</span>
                </span>
              </div>
            </div>
          )}

          <div aria-hidden="true" className="sr-only">
            <label htmlFor={`${id}-company`}>Company</label>
            <input id={`${id}-company`} name="company" tabIndex={-1} autoComplete="off" />
          </div>
          {error && <p role="alert" className="mt-4 flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}</p>}
        </CardContent>

        <CardFooter className="flex-col items-stretch gap-3 border-t bg-card px-5 py-4 sm:px-6">
          <div className="flex gap-2">
            {step > 0 && <Button type="button" variant="outline" size="lg" onClick={() => go(step - 1)} disabled={sending}><ArrowLeft aria-hidden /> Back</Button>}
            <Button type="submit" variant="brand" size="lg" className="flex-1" disabled={!canContinue || sending}>
              {sending ? <><Loader2 className="animate-spin" aria-hidden /> Sending…</>
                : step === 2 ? <>{designIdea ? "Send design brief" : "Get my estimate"} <ArrowRight aria-hidden /></>
                : step === 1 ? <>{uploading ? "Uploading…" : ready.length ? "Continue" : "Continue without photos"} <ArrowRight aria-hidden /></>
                : <>Continue <ArrowRight aria-hidden /></>}
            </Button>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}

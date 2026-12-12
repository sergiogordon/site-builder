"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Camera, Download, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { useYardSession, MAX_PHOTOS, type Photo } from "./use-yard-session";
import { YardIdeas } from "./yard-ideas";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Message, Status, completedConcept, toolStatus, waitingOnApproval, type ConceptControls } from "./eve-messages";
import { SAMPLE_PHOTOS } from "@/lib/estimate/samples";
import { EveConceptCard, eveDownloadUrl, INITIAL_CONCEPT_EDITOR, type ConceptEditor } from "./eve-concept-card";
import { eveQuoteEdits } from "@/lib/concierge/eve-quote-edits";
import type { EveConcept } from "@/lib/estimate/eve-concept";
import { cn } from "@/lib/utils";

const TURN_MAX = 500;

export function EvePopup({ tenantId, business }: { tenantId: string; business: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [revisions, setRevisions] = useState<Record<string, EveConcept[]>>({});
  const [conceptEditors, setConceptEditors] = useState<Record<string, ConceptEditor>>({});
  const [conceptOpen, setConceptOpen] = useState(false);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [designRevision, setDesignRevision] = useState<{ photoId?: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingExample, setLoadingExample] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const stickToLatest = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLElement | null>(null);
  const conceptBack = useRef<HTMLButtonElement>(null);
  const conceptTrigger = useRef<HTMLButtonElement>(null);
  const conceptPane = useRef<HTMLDivElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);

  const attachLog = useCallback((element: HTMLDivElement | null) => {
    log.current = element;
    if (!element || !stickToLatest.current || !element.querySelector("[data-turn]")) return;
    requestAnimationFrame(() => {
      if (log.current === element) element.scrollTop = element.scrollHeight;
    });
  }, []);

  // Hidden inputs keep iOS Safari's keyboard open, so blur before the chat column is hidden.
  function dismissKeyboard() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && dialog.current?.contains(active)) active.blur();
    input.current?.blur();
    window.scrollTo(0, 0);
  }

  const { agent, getToken, uploadPhoto } = useYardSession(tenantId);
  const busy = agent.status !== "idle";
  const approvalOpen = waitingOnApproval(agent.messages);
  const toolStatusVisible = agent.messages.some((message) => message.parts.some((part) => part.type === "tool" && toolStatus(part)));
  const working = busy || uploading || sending || answering;
  const inputDisabled = busy || uploading || sending || answering || approvalOpen;
  const rendered = agent.messages.flatMap((message) => message.parts.flatMap((part) => {
    const concept = part.type === "tool" ? completedConcept(part) : null;
    return part.type === "tool" && concept ? [{ callId: part.callId, ...concept }] : [];
  }));
  const activeConcept = rendered.find((concept) => concept.callId === selectedConceptId) ?? rendered.at(-1);
  const viewingConcept = Boolean(conceptOpen && activeConcept);
  const concepts: ConceptControls = {
    revisions,
    onRetry: inputDisabled ? undefined : () => void send("Please try drawing my current design again."),
    quoteEdits: eveQuoteEdits(agent.messages, revisions),
    onView(callId, trigger) {
      conceptTrigger.current = trigger;
      dismissKeyboard();
      setSelectedConceptId(callId);
      setConceptOpen(true);
      requestAnimationFrame(() => {
        conceptPane.current?.scrollTo({ top: 0 });
        if (conceptBack.current?.getClientRects().length) conceptBack.current.focus();
        else conceptPane.current?.focus();
      });
    },
    onChangeDesign: inputDisabled ? undefined : (photoId) => {
      setDesignRevision({ photoId });
      setConceptOpen(false);
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    },
  };

  // A disabled textarea can't be tapped away from on iOS, so the keyboard sticks open while Eve works.
  // Drop focus as soon as the composer locks, and again when a new concept lands, then reset any page offset.
  const conceptCount = rendered.length;
  useEffect(() => {
    if (!open || !(inputDisabled || conceptCount)) return;
    if (document.activeElement === input.current) {
      input.current?.blur();
      window.scrollTo(0, 0);
    }
  }, [open, inputDisabled, conceptCount]);

  useEffect(() => {
    if (log.current && stickToLatest.current && (agent.messages.length || notice || busy)) log.current.scrollTop = log.current.scrollHeight;
  }, [agent.messages, busy, uploading, sending, open, notice, viewingConcept]);

  const starting = agent.messages.length === 0;
  const ideaText = starting && ideas.length ? "My yard ideas: " + ideas.join(", ") + "." : "";
  const message = [ideaText, draft.trim()].filter(Boolean).join("\n") ||
    (starting && photos.length ? "Help me design the front bed in my photo." : "");
  const overLimit = message.length > TURN_MAX;

  async function send(raw: string, photoList = photos, fromComposer = false) {
    const text = raw.trim();
    if (!text || text.length > TURN_MAX) return;
    stickToLatest.current = true;
    if (fromComposer) setDraft("");
    setSending(true);
    setNotice(null);
    try {
      await getToken();
      await agent.send(text, {
        clientContext: {
          surface: "eve popup",
          business,
          photos: photoList.map((p) => ({ photoId: p.id, label: p.label })),
          conceptShown: rendered.length > 0,
          ...(fromComposer && designRevision ? { designRevision } : {}),
        },
      });
      if (fromComposer) {
        setIdeas([]);
        setDesignRevision(null);
      }
      setSelectedConceptId(null);
    } catch {
      if (fromComposer) {
        // The agent may already have appended the first turn, hiding the picker.
        setIdeas([]);
        setDraft(raw);
      }
      setNotice("Eve couldn't be reached. Try again in a moment, or use the project planner on this page.");
    } finally {
      setSending(false);
    }
  }

  async function addPhoto(source: File | typeof SAMPLE_PHOTOS.landscaping[number]) {
    if (inputDisabled || photos.length >= MAX_PHOTOS) return;
    setUploading(true);
    setNotice(null);
    if (!(source instanceof File)) setLoadingExample(source.key);
    try {
      const next = [...photos, await uploadPhoto(source)];
      setPhotos(next);
      if (!starting) await send(next.length === 1 ? "I added a photo of my yard." : "I added another photo.", next);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "That photo couldn't be uploaded.");
    } finally {
      setUploading(false);
      setLoadingExample(null);
    }
  }

  async function answer(interactionId: string, optionId: string) {
    if (answering) return;
    setAnswering(true);
    setNotice(null);
    try {
      await getToken();
      await agent.respond([{ interactionId, optionId }]);
    } catch {
      setNotice("That answer didn't go through. Try again.");
    } finally {
      setAnswering(false);
    }
  }

  function restart() {
    agent.newSession();
    setIdeas([]);
    setDraft("");
    setPhotos([]);
    setRevisions({});
    setConceptEditors({});
    setConceptOpen(false);
    setSelectedConceptId(null);
    setDesignRevision(null);
    setNotice(null);
  }

  useEffect(() => {
    function syncLocation() {
      if (location.hash === "#eve") {
        launcher.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setOpen(true);
      } else setOpen(false);
    }
    syncLocation();
    window.addEventListener("hashchange", syncLocation);
    return () => window.removeEventListener("hashchange", syncLocation);
  }, []);

  // Mobile keyboards can shrink the visual viewport without changing CSS dvh.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    const narrow = window.matchMedia("(max-width: 639px)");
    function fit() {
      const panel = dialog.current;
      if (!panel || !viewport) return;
      panel.style.height = narrow.matches ? viewport.height + "px" : "";
      panel.style.top = narrow.matches ? viewport.offsetTop + "px" : "";
      const el = log.current;
      // Keep the latest message visible above the keyboard unless the reader scrolled up on purpose.
      if (narrow.matches && el && stickToLatest.current && document.activeElement === input.current) {
        requestAnimationFrame(() => { if (log.current === el) el.scrollTop = el.scrollHeight; });
      }
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [open]);

  function close() {
    setOpen(false);
    if (location.hash === "#eve") history.replaceState(history.state, "", location.pathname + location.search);
  }

  function backToChat() {
    dismissKeyboard();
    setConceptOpen(false);
    requestAnimationFrame(() => {
      if (conceptTrigger.current?.isConnected) conceptTrigger.current.focus({ preventScroll: true });
      else dialogTitle.current?.focus({ preventScroll: true });
    });
  }

  const workspace = (
    <>
      <header className="flex h-[3.75rem] shrink-0 items-center gap-3 border-b bg-card px-3.5 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground"><Sparkles className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <Dialog.Title ref={dialogTitle} tabIndex={-1} className="font-display text-xl leading-none font-semibold outline-none">Eve</Dialog.Title>
          <p className="truncate text-xs max-[360px]:hidden text-muted-foreground">{business}</p>
        </div>
        <div className="flex items-center gap-0.5 text-muted-foreground">
          <Button type="button" variant="ghost" size="icon" onClick={restart} disabled={busy || uploading || sending || answering} aria-label="Start over" title="Start over"><RotateCcw aria-hidden /></Button>
          <Button type="button" variant="ghost" size="icon" onClick={close} aria-label="Close Eve" title="Close Eve"><X aria-hidden /></Button>
        </div>
      </header>

      <div className={cn("flex min-h-0 flex-1", activeConcept && "lg:grid lg:grid-cols-[minmax(0,38%)_minmax(0,1fr)]")}>
        <section aria-label="Design chat" className={cn("min-h-0 min-w-0 flex-1 flex-col", viewingConcept ? "hidden" : "flex", "lg:flex")}>
          <div ref={attachLog} role="log" aria-label="Conversation with Eve" aria-live="polite"
            onPointerDown={(event) => {
              // Tapping the conversation (not a control) dismisses the keyboard.
              if (document.activeElement === input.current && !(event.target as HTMLElement).closest("button, a, summary, input, textarea")) input.current?.blur();
            }}
            onScroll={(event) => {
              const el = event.currentTarget;
              stickToLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
            }}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto max-w-xl space-y-3 px-3.5 py-4 text-sm sm:px-5">
              {agent.messages.length === 0 && (
                <div className="space-y-3 py-1 sm:py-3">
                  <div>
                    <h3 className="font-display text-2xl min-[370px]:text-3xl font-semibold tracking-tight sm:text-4xl">What would you change about your yard?</h3>
                    <p className="mt-2 leading-relaxed text-muted-foreground">Mix ideas, add a photo or write your own request. Send when you’re ready.</p>
                  </div>
                  <YardIdeas selected={ideas} onChange={setIdeas} disabled={inputDisabled} />
                </div>
              )}
              {agent.messages.map((m) => <div key={m.id} data-turn><Message message={m} onAnswer={answer} answering={answering || busy} concepts={concepts} /></div>)}
              {working && !approvalOpen && !toolStatusVisible && <Status>{agent.messages.length === 0 && (uploading || sending) ? "Opening your yard with Eve…" : "Eve is working…"}</Status>}
              {notice && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{notice}</p>}
              {!notice && agent.error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">Eve couldn&apos;t finish that request. Try again, or use the project planner on this page.</p>}
              {photos.length === 0 && !approvalOpen && (
                <details open={agent.messages.length === 0} className="border-t pt-3">
                  <summary className="cursor-pointer py-1 text-sm font-medium">Try an example yard</summary>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    {SAMPLE_PHOTOS.landscaping.map((sample) => (
                      <button key={sample.key} type="button" disabled={inputDisabled} aria-busy={loadingExample === sample.key} onClick={() => void addPhoto(sample)}
                        className={cn("relative overflow-hidden rounded-xl border text-left hover:border-brand disabled:opacity-60", loadingExample === sample.key && "border-brand disabled:opacity-100")}>
                        <img src={sample.src} alt="" className="aspect-[2/1] w-full object-cover" />
                        {loadingExample === sample.key && <span className="absolute inset-x-0 top-0 grid aspect-[2/1] place-items-center bg-background/60"><Loader2 className="size-6 animate-spin text-brand" aria-hidden /></span>}
                        <span className="block p-2 text-xs font-medium sm:text-sm">{sample.label}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}
              <a href="#quote" className="inline-block py-2 text-sm text-muted-foreground underline underline-offset-4">Use the guided planner instead</a>
            </div>
          </div>

          <footer className="shrink-0 border-t bg-card px-3.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            <div className="mx-auto max-w-xl">
              {photos.length > 0 && (
                <ul aria-label="Your photos" className="mb-2 flex gap-4">
                  {photos.map((p) => <li key={p.id} className="relative">
                    <a href={eveDownloadUrl(p.url)} download aria-label={`Download ${p.label}`} title={`Download ${p.label}`}
                      className="relative block rounded-md outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt={p.label} className="size-10 rounded-md border object-cover" />
                      <span className="absolute right-0 bottom-0 rounded-tl-md rounded-br-md bg-black/75 p-0.5 text-white"><Download className="size-3" aria-hidden /></span>
                    </a>
                    {starting && <button type="button" disabled={inputDisabled} aria-label={`Remove ${p.label}`}
                      onClick={() => setPhotos(photos.filter(photo => photo.id !== p.id))}
                      className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full border bg-card shadow-sm"><X className="size-3" aria-hidden /></button>}
                  </li>)}
                </ul>
              )}
              {overLimit && <p role="alert" className="mb-2 text-sm text-destructive">Shorten your note by {message.length - TURN_MAX} characters or remove an idea.</p>}
              <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addPhoto(f); }} />
              {designRevision && <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-brand-soft/70 px-3 py-1 text-xs font-medium">
                Revising the current design
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => setDesignRevision(null)} aria-label="Cancel design revision"><X aria-hidden /></Button>
              </div>}
              <div className="flex items-end gap-1.5 rounded-xl border bg-background/55 p-1 focus-within:ring-2 focus-within:ring-ring/40">
                <Button type="button" variant="ghost" size="icon" onClick={() => fileInput.current?.click()} disabled={inputDisabled || photos.length >= MAX_PHOTOS} aria-label="Add a yard photo" title="Add a yard photo">
                  {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
                </Button>
                <label htmlFor="eve-popup-input" className="sr-only">Message Eve</label>
                <Textarea ref={input} id="eve-popup-input" rows={1} value={draft} readOnly={sending} maxLength={TURN_MAX} placeholder={designRevision ? "Describe your design change…" : ideaText ? "Add a detail…" : "Message Eve…"}
                  className="max-h-24 min-h-10 text-base resize-none border-0 bg-transparent px-1 py-2.5 shadow-none focus-visible:ring-0"
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={() => {
                    // iOS animates the keyboard in; follow the latest message once the viewport settles.
                    stickToLatest.current = true;
                    for (const delay of [0, 120, 320]) window.setTimeout(() => {
                      const el = log.current;
                      if (el && stickToLatest.current && document.activeElement === input.current) el.scrollTop = el.scrollHeight;
                    }, delay);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    if (!inputDisabled) void send(message, photos, true);
                  }} />
                <Button type="button" variant="brand" size={starting && message ? "default" : "icon"}
                  className={cn("rounded-lg", ideaText && "eve-send-ready")}
                  onClick={() => void send(message, photos, true).finally(() => { if (!window.matchMedia("(max-width: 639px)").matches) input.current?.focus({ preventScroll: true }); })}
                  disabled={inputDisabled || !message || overLimit} aria-label="Send to Eve">{starting && message && "Send"}<ArrowUp aria-hidden /></Button>
              </div>
            </div>
          </footer>
        </section>

        {activeConcept && (
          <div ref={conceptPane} role="region" aria-label="Concept viewer" tabIndex={-1}
            className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-background/80 px-3.5 pt-4 pb-5 outline-none sm:px-6 sm:pt-5",
              viewingConcept ? "flex flex-col" : "hidden", "lg:flex lg:border-l lg:px-7 lg:pt-6")}>
            <Button ref={conceptBack} type="button" variant="ghost" size="sm" className={cn("mb-2 -ml-2 self-start", "lg:hidden")} onClick={backToChat}>
              <ArrowLeft aria-hidden /> Back to chat
            </Button>
            <EveConceptCard key={activeConcept.callId} initial={activeConcept} revisions={revisions[activeConcept.callId] ?? []}
              editor={conceptEditors[activeConcept.callId] ?? INITIAL_CONCEPT_EDITOR}
              onEditorChange={(change) => setConceptEditors((current) => ({
                ...current, [activeConcept.callId]: { ...(current[activeConcept.callId] ?? INITIAL_CONCEPT_EDITOR), ...change },
              }))}
              onRevision={(concept) => setRevisions((current) => {
                const versions = current[activeConcept.callId] ?? [];
                if (versions.some((version) => version.url === concept.url)) return current;
                return { ...current, [activeConcept.callId]: [...versions, concept] };
              })}
              onChangeDesign={concepts.onChangeDesign && (() => concepts.onChangeDesign?.(activeConcept.photoId))} />
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      <div ref={setDialogContainer} />
      <Dialog.Root open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <Dialog.Portal container={dialogContainer}>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/55 backdrop-blur-[3px]" />
          <Dialog.Content ref={dialog} aria-describedby={undefined}
            onOpenAutoFocus={(event) => { event.preventDefault(); dialogTitle.current?.focus(); }}
            onEscapeKeyDown={(event) => {
              // Below lg the concept replaces the chat; Escape steps back to the chat before closing Eve.
              if (!viewingConcept || !conceptBack.current?.getClientRects().length) return;
              event.preventDefault();
              backToChat();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
            }}
            className={cn("fixed inset-0 z-[51] mx-auto flex h-dvh w-full flex-col overflow-hidden bg-card text-card-foreground shadow-2xl outline-none sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[min(760px,calc(100dvh-3rem))] sm:w-[min(700px,calc(100vw-3rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border ", activeConcept && "lg:w-[min(1120px,calc(100vw-4rem))]")}>
            {workspace}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

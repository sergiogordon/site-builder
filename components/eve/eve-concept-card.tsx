"use client";

import { useEffect, useId, useRef } from "react";
import { ArrowUpRight, ChevronDown, Download, Loader2, Pencil } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Compare } from "@/components/estimate/compare";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CONCEPT_EDIT_LENGTH } from "@/lib/estimate/concepts";
import type { EveConcept } from "@/lib/estimate/eve-concept";

/** Vercel Blob and the local media route both serve attachments when download=1. */
export function eveDownloadUrl(src: string): string {
  // Relative paths stay relative, so this works the same during render on any origin.
  if (src.startsWith("/")) return `${src}${src.includes("?") ? "&" : "?"}download=1`;
  try {
    const url = new URL(src);
    url.searchParams.set("download", "1");
    return url.href;
  } catch {
    return src;
  }
}

const MAX_EVE_VERSIONS = 8;

export type ConceptEditor = { selected: number | null; editing: boolean; instructions: string; pending: boolean; error: string | null };
export const INITIAL_CONCEPT_EDITOR: ConceptEditor = { selected: null, editing: false, instructions: "", pending: false, error: null };

export function EveConceptCard({ initial, revisions, editor, onEditorChange, onRevision, onChangeDesign }: {
  initial: EveConcept;
  revisions: readonly EveConcept[];
  editor: ConceptEditor;
  onEditorChange: (change: Partial<ConceptEditor>) => void;
  onRevision: (concept: EveConcept) => void;
  onChangeDesign?: () => void;
}) {
  const versions = [initial, ...revisions];
  const { selected, editing, instructions, pending, error } = editor;
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const index = selected ?? versions.length - 1;
  const concept = versions[index];
  // An estimate keeps up to 8 saved edits; stop before spending on images it can't keep.
  const atLimit = versions.length >= MAX_EVE_VERSIONS;

  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);

  async function editImage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !concept.editToken || instructions.trim().length < 5) return;
    onEditorChange({ pending: true, error: null });
    try {
      const response = await fetch("/api/eve/concept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ editToken: concept.editToken, instructions }),
        signal: AbortSignal.timeout(155_000),
      });
      const result = await response.json().catch(() => ({})) as { concept?: EveConcept; error?: string };
      if (!response.ok || !result.concept?.url) throw new Error(result.error ?? "The image couldn't be edited. Try again.");
      const previous = versions.findIndex((version) => version.url === result.concept?.url);
      onRevision(result.concept);
      onEditorChange({ selected: previous >= 0 ? previous : null, editing: false, instructions: "" });
    } catch (err) {
      onEditorChange({ error: err instanceof Error && err.name !== "TimeoutError" ? err.message : "The edit took too long. Try again." });
    } finally {
      onEditorChange({ pending: false });
    }
  }

  return (
    <article className="mx-auto flex w-full flex-1 max-w-3xl flex-col gap-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:gap-x-5 sm:gap-y-4" aria-label="Yard concept">
      <div className="flex min-w-0 items-center justify-between gap-3 sm:col-start-1 sm:row-start-1 sm:flex-col sm:items-start sm:justify-start sm:gap-2">
        <h2 className="font-display text-xl leading-tight font-semibold tracking-tight sm:text-[clamp(1.5rem,2.5vw,2rem)]">Yard concept</h2>
        {versions.length > 1 && (
          <select aria-label="Concept version" value={index} disabled={pending} onChange={(event) => {
            onEditorChange({ selected: Number(event.target.value), editing: false, instructions: "", error: null });
          }} className="h-8 max-w-[55%] rounded-md border border-input bg-card px-2 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring sm:max-w-full">
            {versions.map((version, i) => <option key={version.url} value={i}>{i === 0 ? "Original concept" : `Revision ${i}`}</option>)}
          </select>
        )}
      </div>
      <Compare key={concept.url} before={concept.beforeUrl} after={concept.url} alt="Your yard with the proposed design" adaptive
        beforeLabel="Your photo" afterLabel={index === 0 ? "Eve's concept" : "Revised concept"}
        className="aspect-[3/2] max-h-[60dvh] border bg-muted-foreground/10 sm:col-span-2 sm:max-h-[48dvh]" />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:col-span-2 sm:-mt-2">
        <p className="text-xs text-muted-foreground">{atLimit ? "Illustrative concept. That's the most revisions for one concept; ask Eve to draw a new one to keep editing." : "Illustrative concept"}</p>
        {onChangeDesign && <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-sm text-xs font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onChangeDesign}>Change design and price <ArrowUpRight className="size-3.5" aria-hidden /></button>}
      </div>
      {editing && (
        <form onSubmit={(event) => void editImage(event)} className="space-y-3 rounded-xl border bg-card p-3 sm:col-span-2 sm:p-4">
          <label htmlFor={fieldId} className="text-sm font-medium">What should change in this image?</label>
          <Textarea ref={field} id={fieldId} value={instructions} onChange={(event) => onEditorChange({ instructions: event.target.value })}
            disabled={pending} maxLength={MAX_CONCEPT_EDIT_LENGTH} rows={2} placeholder="Add a low stone border along the bed" />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => onEditorChange({ editing: false })}>Cancel</Button>
            <Button type="submit" size="sm" variant="brand" disabled={pending || instructions.trim().length < 5}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}{pending ? "Revising image…" : "Create revision"}
            </Button>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </form>
      )}
      <div className="order-last mt-auto grid grid-cols-[repeat(auto-fit,minmax(0,1fr))] gap-2 pt-2 sm:order-none sm:col-start-2 sm:row-start-1 sm:mt-0 sm:flex sm:items-center sm:pt-0">
        {concept.editToken && !atLimit && <Button type="button" size="sm" variant="brand" className="h-11 sm:h-9" aria-expanded={editing} disabled={pending}
          onClick={() => onEditorChange({ editing: !editing, error: null })}><Pencil aria-hidden /> Edit image</Button>}
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <Button type="button" size="sm" variant="outline" className="h-11 sm:h-9"><Download aria-hidden /> Download <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden /></Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className="z-[70] min-w-40 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg">
              <DropdownMenu.Item asChild className="block cursor-pointer rounded-md px-3 py-2 outline-none data-[highlighted]:bg-accent">
                <a href={eveDownloadUrl(concept.url)} download>Concept image</a>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild className="block cursor-pointer rounded-md px-3 py-2 outline-none data-[highlighted]:bg-accent">
                <a href={eveDownloadUrl(concept.beforeUrl)} download>Original photo</a>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </article>
  );
}

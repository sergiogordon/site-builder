"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImageOff, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MAX_CONCEPT_EDIT_LENGTH, type ConceptVersion } from "@/lib/estimate/concepts";
import { originalPhotoForConcept } from "@/lib/estimate/concept-comparison";
import type { EstimateView } from "@/lib/estimate/types";
import { Compare } from "./compare";
import { isImageModel } from "@/lib/estimate/image-models";

function labelFor(version: ConceptVersion, versions: ConceptVersion[]): string {
  const peers = versions.filter((item) => item.kind === version.kind);
  const n = peers.findIndex((item) => item.id === version.id) + 1;
  if (version.kind === "initial") return peers.length > 1 ? `Original concept ${n}` : "Original concept";
  return `${version.kind === "earlier" ? "Earlier concept" : "Revision"} ${n}`;
}

export function EstimateRevisions({ view }: { view: EstimateView }) {
  const [versions, setVersions] = useState<ConceptVersion[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<"source" | "photo">("source");
  const [note, setNote] = useState("");
  const chosenModel = isImageModel(view.requestedImageModel) ? view.requestedImageModel : undefined;
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const endpoint = `/api/estimate/${view.token}/revisions`;
  const refresh = useCallback(async () => {
    const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error("Couldn’t load the saved concepts.");
    const body = (await res.json().catch(() => null)) as { versions?: ConceptVersion[] } | null;
    // A reply without a version list must surface as an error, never as an endless "Loading".
    if (!Array.isArray(body?.versions)) throw new Error("Couldn’t load the saved concepts.");
    setVersions(body.versions);
    setFailure("");
    return body.versions;
  }, [endpoint]);

  useEffect(() => {
    // One quiet retry covers a cold database or a dropped first request.
    void refresh().catch(() => new Promise((resolve) => window.setTimeout(resolve, 1500)).then(() => refresh()))
      .catch(() => setFailure("Couldn’t load the saved concepts."));
  }, [refresh]);

  const items = versions ?? [];
  const anyPending = items.some((item) => item.status === "pending");
  useEffect(() => {
    if (!anyPending) return;
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 5000);
    return () => window.clearInterval(timer);
  }, [anyPending, refresh]);

  const active = items.find((item) => item.id === selected) ?? items[0];
  const source = active?.sourceId ? items.find((item) => item.id === active.sourceId) : undefined;
  const currentLabel = active ? labelFor(active, items) : "";
  const photo = active?.url && active.kind !== "initial" ? originalPhotoForConcept(active, items, view) : undefined;
  const showingPhoto = Boolean(photo && (baseline === "photo" || !source?.url));
  const before = showingPhoto ? photo?.url : source?.url;
  const beforeLabel = showingPhoto ? "Original photo" : source ? labelFor(source, items) : "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy.current || anyPending || !active?.url || note.trim().length < 5) return;
    const sourceId = active.id;
    busy.current = true;
    setWorking(true);
    setFailure("");
    setNotice("Editing the selected rendering. Earlier versions won’t change.");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId, instructions: note.trim(), imageModel: chosenModel }),
        signal: AbortSignal.timeout(165_000),
      });
      const data = await res.json().catch(() => null) as { error?: string; version?: ConceptVersion } | null;
      if (!res.ok || !data?.version) throw new Error(data?.error || "Couldn’t generate the edit.");
      const version = data.version;
      setVersions((existing) => {
        const arr = existing ?? [];
        return arr.some((item) => item.id === version.id) ? arr.map((item) => item.id === version.id ? version : item) : [...arr, version];
      });
      setSelected(version.id);
      if (version.status === "ready") {
        setNote("");
        setNotice("Revision saved. Your other versions and estimate are unchanged.");
      } else setNotice("");
    } catch (err) {
      setFailure(err instanceof DOMException && err.name === "TimeoutError" ? "The image is taking longer than expected. Check the version list before trying again." : err instanceof Error ? err.message : "Couldn’t generate the edit.");
      setNotice("");
      void refresh().catch(() => undefined);
    } finally {
      setWorking(false);
      busy.current = false;
    }
  }

  return (
    <section id="concept-library" className="mt-12 scroll-mt-6 border-t pt-8 sm:mt-16" aria-labelledby="concept-editor-heading">
      <div className="max-w-2xl">
        <p className="font-mono text-xs font-semibold tracking-[.14em] text-brand uppercase">Concept revisions</p>
        <h2 id="concept-editor-heading" className="mt-2 font-display text-3xl font-semibold tracking-tight">Revise this rendering</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Choose a rendering and describe a change. We’ll edit that image and save the result as a new version. Your original concepts and estimate stay unchanged.</p>
      </div>

      {items.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Saved concept versions">
          {items.map((item) => (
            <Button key={item.id} type="button" size="sm" variant={active?.id === item.id ? "brand" : "outline"} aria-pressed={active?.id === item.id} disabled={working}
              onClick={() => { setSelected(item.id); setFailure(""); setNotice(""); }}>
              {labelFor(item, items)}
            </Button>
          ))}
        </div>
      )}

      {!versions && !failure && <p className="mt-5 text-sm text-muted-foreground" role="status">Loading your concepts…</p>}
      {!versions && failure && <Button className="mt-4" type="button" variant="outline" onClick={() => { setFailure(""); void refresh().catch(() => setFailure("Couldn’t load the saved concepts.")); }}>Retry loading concepts</Button>}
      {versions?.length === 0 && (
        <p className="mt-5 flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground"><ImageOff className="size-4" aria-hidden />No concept rendering was saved for this estimate. An existing rendering is needed to make an edit.</p>
      )}

      {active && (
        <div className="mt-4 space-y-5">
          <figure className="min-w-0">
            {active.url && photo && source?.url && (
              <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Compare against">
                <span className="text-xs font-medium text-muted-foreground">Compare against:</span>
                <Button type="button" size="sm" variant={!showingPhoto ? "brand" : "outline"} aria-pressed={!showingPhoto}
                  onClick={() => setBaseline("source")}>Source rendering</Button>
                <Button type="button" size="sm" variant={showingPhoto ? "brand" : "outline"} aria-pressed={showingPhoto}
                  onClick={() => setBaseline("photo")}>Original photo</Button>
              </div>
            )}
            {active.url && before ? (
              <Compare key={active.id} before={before} after={active.url} alt="Landscape rendering" beforeLabel={`Before: ${beforeLabel}`} afterLabel={`After: ${currentLabel}`} />
            ) : active.url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={active.url} alt={currentLabel} className="aspect-[16/10] w-full rounded-xl object-cover sm:aspect-[16/9]" />
            ) : (
              <div className="flex min-h-36 items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                {active.status === "pending" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ImageOff className="size-4" aria-hidden />}
                {active.status === "pending" ? "Rendering in progress…" : active.reason || "This edit could not be rendered."}
              </div>
            )}
            {active.url && <figcaption className="mt-2 text-xs text-muted-foreground">{before ? "Drag the slider or use the arrow keys to compare the images. Your next edit still starts from the selected rendering." : "This is the image your next edit will start from."}</figcaption>}
          </figure>

          <div className="grid max-w-2xl gap-4 rounded-2xl border bg-card p-4 sm:p-6">
            {active.instructions && <p className="text-sm text-muted-foreground"><strong className="text-foreground">Change requested:</strong> {active.instructions}</p>}
            {active.url ? (
              <form onSubmit={save} className="grid gap-3">
                <Label htmlFor="concept-edit-note" className="font-medium">What should change in this image?</Label>
                <Textarea id="concept-edit-note" aria-describedby="concept-edit-help" value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_CONCEPT_EDIT_LENGTH}
                  placeholder="Add a low stone wall around the flower bed and around both trees. Keep everything else the same." rows={4} disabled={working} />
                <p id="concept-edit-help" className="text-xs text-muted-foreground">Editing: {currentLabel}. This changes the picture only, not the estimate or any booking.</p>
                <Button type="submit" variant="brand" disabled={working || anyPending || note.trim().length < 5}>
                  {working ? <Loader2 className="animate-spin" aria-hidden /> : <Pencil aria-hidden />}
                  {working ? "Creating revised rendering…" : "Generate revised rendering"}
                </Button>
              </form>
            ) : source?.url ? (
              <Button type="button" variant="outline" onClick={() => setSelected(source.id)}>Back to the source rendering</Button>
            ) : null}
          </div>
        </div>
      )}

      {notice && <p className="mt-3 text-sm text-muted-foreground" role="status">{notice}</p>}
      {failure && <p className="mt-3 text-sm text-destructive" role="alert">{failure}</p>}
    </section>
  );
}

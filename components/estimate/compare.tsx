"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronsLeftRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Drag to wipe between the customer's own photo and the redrawn concept. */
export function Compare({
  before, after, alt, beforeLabel = "Original photo", afterLabel = "Concept rendering", className, fit = "cover", adaptive = false,
}: { before: string; after: string; alt: string; beforeLabel?: string; afterLabel?: string; className?: string; fit?: "cover" | "contain"; adaptive?: boolean }) {
  const [pos, setPos] = useState(38);
  // With `adaptive`, the frame takes the photo's own shape (within limits) so nothing is letterboxed.
  const [ratio, setRatio] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const imageClass = cn("absolute inset-0 size-full", fit === "contain" ? "object-contain" : "object-cover");

  const move = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  }, []);

  return (
    <div
      data-comparison
      ref={box}
      style={adaptive && ratio ? { aspectRatio: ratio } : undefined}
      className={cn("relative aspect-[16/10] w-full touch-pan-y overflow-hidden rounded-xl bg-muted select-none focus-within:ring-2 focus-within:ring-ring sm:aspect-[16/9]", className)}
      onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e.clientX); }}
      onPointerMove={(e) => dragging.current && move(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={after} alt={`${alt}: ${afterLabel}`} className={imageClass} draggable={false}
        onLoad={adaptive ? (e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w && h) setRatio(Math.min(1.8, Math.max(1, w / h)));
        } : undefined} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={before} alt={`${alt}: ${beforeLabel}`} className={imageClass} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} draggable={false} />
      <span className="absolute top-3 left-3 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-medium tracking-wide text-white backdrop-blur">{beforeLabel}</span>
      <span className="absolute top-3 right-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium tracking-wide text-black backdrop-blur">{afterLabel}</span>
      <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,.15)]" style={{ left: `${pos}%` }} aria-hidden>
        <span className="absolute top-1/2 left-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-black shadow-lg ring-1 ring-black/10">
          <ChevronsLeftRight className="size-4" />
        </span>
      </div>
      <input
        type="range" min={0} max={100} value={Math.round(pos)} onChange={(e) => setPos(Number(e.target.value))}
        aria-label={`Compare ${beforeLabel.toLowerCase()} and ${afterLabel.toLowerCase()}`} aria-valuetext={`${Math.round(pos)} percent ${beforeLabel.toLowerCase()}`} className="absolute inset-x-0 bottom-0 h-8 w-full cursor-ew-resize opacity-0"
      />
    </div>
  );
}

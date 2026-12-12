import { useState } from "react";
import { Check, ChevronDown, Droplets, Flower2, Leaf, Mountain, Palette, Plus, Rose, Shrub, Sparkles, Sun, Trees } from "lucide-react";
import { cn } from "@/lib/utils";

const ideas = [
  { label: "Refresh front bed", icon: Sparkles },
  { label: "Low-water plants", icon: Droplets },
  { label: "Add roses", icon: Rose, group: "planting" },
  { label: "Seasonal color", icon: Flower2 },
  { label: "Black mulch", icon: Leaf, group: "mulch" },
  { label: "River rock", icon: Mountain, group: "stone" },
  { label: "Evergreen hedge", icon: Shrub, group: "planting" },
  { label: "Cedar mulch", icon: Trees, group: "mulch" },
  { label: "Gravel border", icon: Sun, group: "stone" },
  { label: "Garden art", icon: Palette },
];

export function YardIdeas({ selected, onChange, disabled }: {
  selected: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? ideas : ideas.filter((idea, i) => i < 6 || selected.includes(idea.label));
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">Design ideas</legend>
      <div className="mb-2 flex items-center justify-between text-sm font-medium">
        <span aria-live="polite">{selected.length ? `${selected.length} selected · Tap Send` : "Pick as many as you like"}</span>
        {selected.length > 0 && <button type="button" className="text-brand underline underline-offset-4" onClick={() => onChange([])}>Clear all</button>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {visible.map(({ label, icon: Icon, group }) => {
          const active = selected.includes(label);
          return (
            <button key={label} type="button" aria-pressed={active}
              onClick={() => {
                const rest = selected.filter(value => !group || ideas.find(i => i.label === value)?.group !== group);
                onChange(active ? selected.filter(value => value !== label) : [...rest, label]);
              }}
              className={cn("flex min-h-11 items-center gap-1.5 rounded-xl border px-2 text-left text-[13px] leading-tight font-medium transition-colors active:scale-[.98] motion-reduce:transform-none",
                active ? "border-brand bg-brand text-brand-foreground" : "border-brand/20 hover:border-brand")}>
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className="flex-1">{label}</span>
              {active ? <Check aria-hidden className="size-4 shrink-0" /> : <Plus aria-hidden className="size-3.5 shrink-0 opacity-60" />}
            </button>
          );
        })}
      </div>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="mt-1 flex min-h-9 items-center gap-1 text-sm font-medium text-brand">
        {expanded ? "Fewer ideas" : "More ideas"} <ChevronDown aria-hidden className={cn("size-4", expanded && "rotate-180")} />
      </button>
    </fieldset>
  );
}

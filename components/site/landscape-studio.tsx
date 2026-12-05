import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { LANDSCAPE_IDEAS } from "@/lib/landscape-ideas";

export function LandscapeStudio() {
  return (
    <section id="design-studio" aria-labelledby="studio-heading" className="scroll-mt-20 border-y bg-secondary/45">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <div className="grid items-end gap-4 md:grid-cols-[1fr_.8fr] md:gap-10">
          <div>
            <p className="font-mono text-[11px] font-semibold tracking-[.16em] text-brand uppercase">Brazos Valley design studio</p>
            <h2 id="studio-heading" className="mt-3 font-display text-3xl font-semibold tracking-tight text-balance sm:text-5xl">Find the direction that feels like your yard.</h2>
          </div>
          <p className="max-w-md leading-relaxed text-muted-foreground">Pick a direction and add a yard photo or start with the sample. Your choice goes with the brief so the designer knows what caught your eye.</p>
        </div>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {LANDSCAPE_IDEAS.map((idea, i) => (
            <article key={idea.id} className="group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="relative aspect-[2/1] overflow-hidden bg-muted">
                <Image src={idea.image} alt={idea.alt} fill sizes="(min-width: 768px) 540px, 92vw" className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.025]" />
                <span className="absolute top-4 left-4 rounded-full bg-card px-3 py-1 text-xs font-medium">Concept 0{i + 1}</span>
              </div>
              <div className="flex flex-1 flex-col items-start gap-3 p-5 sm:p-6">
                <h3 className="font-display text-2xl font-semibold tracking-tight">{idea.title}</h3>
                <p className="flex-1 text-sm leading-relaxed text-muted-foreground">{idea.description}</p>
                <a href="#quote" data-quote-idea={idea.id} aria-label={`Talk to a designer about ${idea.title.toLowerCase()}`} className="btn-ghost mt-1 min-h-11">
                  Talk to a designer <ArrowUpRight size={16} aria-hidden />
                </a>
              </div>
            </article>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted-foreground">Illustrative references, not finished work or plans for your property. In this demo, a brief opens a sample estimate; it does not book a consultation or send an email.</p>
      </div>
    </section>
  );
}

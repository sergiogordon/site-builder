/**
 * One place that decides how a trade behaves across the platform: which
 * storefront theme it gets, what the intake asks for, and whether photos become
 * concept renderings (yards) or a diagnosis (leaks, roofs, panels).
 */
export type Treatment = "landscaping" | "plumbing" | "roofing" | "electrical" | "general";

export function treatmentFor(t: { id?: string; trade: string; business_name?: string }): Treatment {
  const hay = `${t.trade} ${t.business_name ?? ""}`;
  if (t.id === "t_demo_brazos" || /landscap|lawn|garden|yard/i.test(hay)) return "landscaping";
  if (t.id === "t_demo_cedar" || /plumb/i.test(hay)) return "plumbing";
  if (/roof/i.test(hay)) return "roofing";
  if (/electric/i.test(hay)) return "electrical";
  return "general";
}

export type TradeProfile = {
  treatment: Treatment;
  /** Photos are redrawn as "after" concepts. Only where a picture sells the job. */
  visual: boolean;
  noun: string;
  photoAsk: string;
  photoHint: string;
  promise: string;
  detailPlaceholder: string;
  estimateTitle: string;
  laborRate: number;
  markupPct: number;
  supplier: string;
};

const PROFILES: Record<Treatment, TradeProfile> = {
  landscaping: {
    treatment: "landscaping", visual: true, noun: "yard",
    photoAsk: "Show us the yard",
    photoHint: "Two or three photos from the street and of any beds you want redone. A short walk-around video works too.",
    promise: "Concept renderings of your own yard and an itemized estimate, usually in under five minutes.",
    detailPlaceholder: "Front beds are bare and the lawn is patchy. I'd like native plants, less mowing and a stone path to the door.",
    estimateTitle: "Your landscape concept and estimate",
    laborRate: 55, markupPct: 35, supplier: "Hood County Stone & Soil (sample price list)",
  },
  plumbing: {
    treatment: "plumbing", visual: false, noun: "problem",
    photoAsk: "Show us the problem",
    photoHint: "A photo of the leak, the water heater label or the fixture. A short video helps if it drips or makes noise.",
    promise: "A read on what we're looking at and an itemized estimate, usually in under five minutes.",
    detailPlaceholder: "The 40 gallon water heater in the garage is leaking from the bottom and the pilot keeps going out.",
    estimateTitle: "What we see and your estimate",
    laborRate: 125, markupPct: 30, supplier: "Johnson County Pipe & Supply (sample price list)",
  },
  roofing: {
    treatment: "roofing", visual: false, noun: "roof",
    photoAsk: "Show us the roof",
    photoHint: "Stay on the ground. Photograph visible damage from a safe spot, plus any ceiling stains inside.",
    promise: "A first read on the damage and an itemized estimate, usually in under five minutes.",
    detailPlaceholder: "Hail last week. A few shingles are missing on the back slope and there's a water stain in the hallway.",
    estimateTitle: "What we see and your estimate",
    laborRate: 75, markupPct: 30, supplier: "Parker County Roofing Supply (sample price list)",
  },
  electrical: {
    treatment: "electrical", visual: false, noun: "project",
    photoAsk: "Show us the panel or the spot",
    photoHint: "Photograph the closed panel, its exterior label and the work area. Do not open covers or touch wiring.",
    promise: "A read on your setup and an itemized estimate, usually in under five minutes.",
    detailPlaceholder: "I'd like a Level 2 EV charger in the garage. The panel is on the opposite wall, about 25 feet away.",
    estimateTitle: "What we see and your estimate",
    laborRate: 110, markupPct: 30, supplier: "Trinity Electrical Wholesale (sample price list)",
  },
  general: {
    treatment: "general", visual: false, noun: "project",
    photoAsk: "Show us the job",
    photoHint: "A couple of photos of the area or the problem.",
    promise: "A first read on the job and an itemized estimate, usually in under five minutes.",
    detailPlaceholder: "Tell us what you'd like done and anything we should know before we visit.",
    estimateTitle: "What we see and your estimate",
    laborRate: 70, markupPct: 30, supplier: "House price list (sample)",
  },
};

export function tradeProfile(treatment: Treatment): TradeProfile {
  return PROFILES[treatment];
}

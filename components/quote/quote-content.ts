import {
  ClipboardList, Droplet, Droplets, Flame, House, Leaf, MessageSquare,
  Shovel, Sprout, Trees, Wrench, Zap, type LucideIcon,
} from "lucide-react";

export type QuoteTreatment = "landscaping" | "plumbing" | "roofing" | "electrical" | "general";

const treatments = {
  landscaping: {
    Icon: Leaf,
    kicker: "LANDSCAPE PROJECT PLANNER",
    title: "What would you like to improve?",
    intro: "From a quick yard refresh to ongoing care, pick a starting point.",
    fallbackDescription: "Help me narrow down what my yard needs.",
  },
  plumbing: {
    Icon: Droplets,
    kicker: "PLUMBING SERVICE REQUEST",
    title: "What needs attention?",
    intro: "Choose the closest match so the request reaches the right team.",
    fallbackDescription: "I’m noticing a problem but don’t know its cause.",
  },
  roofing: {
    Icon: House,
    kicker: "ROOFING PROJECT PLANNER",
    title: "What are you seeing?",
    intro: "Start with a repair, a replacement, or a roof you’d like assessed.",
    fallbackDescription: "Help me figure out the right next step.",
  },
  electrical: {
    Icon: Zap,
    kicker: "ELECTRICAL PROJECT REQUEST",
    title: "What can we help power?",
    intro: "Choose a project or tell us which issue you want looked at first.",
    fallbackDescription: "Help me choose the right next step.",
  },
  general: {
    Icon: ClipboardList,
    kicker: "PROJECT REQUEST",
    title: "How can we help?",
    intro: "Pick the service that’s closest to what you have in mind.",
    fallbackDescription: "Help me figure out where to start.",
  },
} satisfies Record<QuoteTreatment, {
  Icon: LucideIcon;
  kicker: string;
  title: string;
  intro: string;
  fallbackDescription: string;
}>;

const serviceDetails: Record<Exclude<QuoteTreatment, "general">, {
  match: RegExp;
  Icon: LucideIcon;
  description: string;
}[]> = {
  landscaping: [
    { match: /mow|lawn|turf/i, Icon: Leaf, description: "Routine lawn care and a tidy finish." },
    { match: /mulch|flower|plant|bed/i, Icon: Sprout, description: "Beds, seasonal color, and fresh mulch." },
    { match: /irrigation|sprinkler/i, Icon: Droplets, description: "Sprinklers, coverage, and watering issues." },
    { match: /tree|shrub|trim/i, Icon: Trees, description: "Shape and maintain trees and shrubs." },
    { match: /stone|patio|hardscape/i, Icon: Shovel, description: "Plan improvements for the outdoor space." },
  ],
  plumbing: [
    { match: /heat|tank/i, Icon: Flame, description: "Tank and tankless water heater work." },
    { match: /repipe/i, Icon: Wrench, description: "Plan a partial or whole-home pipe replacement." },
    { match: /leak|pipe|water line/i, Icon: Droplet, description: "Trace and resolve unwanted water." },
    { match: /drain|clog|sewer/i, Icon: Droplets, description: "Slow drains, backups, and blockages." },
    { match: /fixture|toilet|faucet/i, Icon: Wrench, description: "Repair or replace a plumbing fixture." },
  ],
  roofing: [
    { match: /storm|hail|wind/i, Icon: Zap, description: "Inspect damage after severe weather." },
    { match: /leak|repair/i, Icon: Droplet, description: "Find the source and plan the repair." },
    { match: /replace|install|shingle/i, Icon: House, description: "Scope a new roof or full replacement." },
  ],
  electrical: [
    { match: /panel|breaker/i, Icon: Zap, description: "Review the electrical panel and the scope of an upgrade." },
    { match: /charger|\bev\b/i, Icon: Zap, description: "Plan a home EV charging installation." },
    { match: /light|fan|fixture/i, Icon: Flame, description: "Plan lighting, fan, or fixture work." },
    { match: /outage|troubleshoot/i, Icon: Wrench, description: "Request help diagnosing an electrical issue." },
  ],
};

export function quoteTreatment(businessName: string, provided?: QuoteTreatment) {
  if (provided) return provided;
  if (/landscap|lawn|garden/i.test(businessName)) return "landscaping";
  if (/plumb/i.test(businessName)) return "plumbing";
  if (/roof/i.test(businessName)) return "roofing";
  if (/electric/i.test(businessName)) return "electrical";
  return "general";
}

export function quoteProfile(treatment: QuoteTreatment) {
  return treatments[treatment];
}

export function quoteService(treatment: QuoteTreatment, name: string) {
  if (!name) return {
    label: "Help me choose",
    Icon: MessageSquare,
    description: treatments[treatment].fallbackDescription,
  };
  const match = treatment === "general" ? undefined : serviceDetails[treatment].find((service) => service.match.test(name));
  return { label: name, Icon: match?.Icon ?? treatments[treatment].Icon, description: match?.description };
}

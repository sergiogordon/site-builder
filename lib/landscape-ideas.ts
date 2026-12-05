export const LANDSCAPE_IDEAS = [
  {
    id: "native-planting",
    title: "Low-water planting",
    image: "/showcase/brazos-detail.webp",
    alt: "Flowering plants and clusters of grasses beside a stone garden path",
    description: "Layer flowering perennials and grasses around stone borders. A good starting point if you want seasonal color with less lawn to maintain.",
  },
  {
    id: "inviting-entry",
    title: "An inviting entry",
    image: "/showcase/brazos-hero.webp",
    alt: "A gently curved stone walk surrounded by planting leading to a front porch",
    description: "Lead visitors to the front door with a defined walk, softer planting and a clear transition from the street to the porch.",
  },
] as const;

export function landscapeIdea(id: string | null | undefined) {
  return LANDSCAPE_IDEAS.find((idea) => idea.id === id);
}

export function designRequestNote(ideaId: string | null, details: string) {
  const idea = landscapeIdea(ideaId);
  return idea ? [
    `Designer follow-up requested. Landscape inspiration: ${idea.title}.`,
    details.trim(),
  ].filter(Boolean).join("\n\n") : details;
}

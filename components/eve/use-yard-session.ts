import { useCallback, useRef } from "react";
import { useEveAgent } from "eve/react";
import { EVE_POPUP_SURFACE } from "@/lib/concierge/token";
import { prepareImage } from "@/lib/client/images";
import type { SAMPLE_PHOTOS } from "@/lib/estimate/samples";

export type Photo = { id: string; url: string; label: string };
export const MAX_PHOTOS = 4;

type Example = typeof SAMPLE_PHOTOS.landscaping[number];

async function loadExample(sample: Example) {
  const response = await fetch(sample.src);
  if (!response.ok) throw new Error("Couldn’t load this yard. Try another photo.");
  return new File([await response.blob()], sample.label + ".jpg", { type: "image/jpeg" });
}

// Establish the visitor cookie before uploading so Eve can use the photo in this session.
export function useYardSession(tenantId: string) {
  const token = useRef<{ value: string; at: number } | null>(null);
  const getToken = useCallback(async () => {
    const cached = token.current;
    if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
    const res = await fetch("/api/concierge/token", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ surface: EVE_POPUP_SURFACE, tenantId }), signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json().catch(() => ({}))) as { token?: string };
    if (!res.ok || !body.token) throw new Error("Eve is unavailable");
    token.current = { value: body.token, at: Date.now() };
    return body.token;
  }, [tenantId]);

  const agent = useEveAgent({ auth: { bearer: getToken } });

  async function uploadPhoto(source: File | Example): Promise<Photo> {
    await getToken();
    const sample = source instanceof File ? null : source;
    const file = source instanceof File ? source : await loadExample(source);
    const fd = new FormData();
    if (sample) fd.set("sample", sample.key);
    fd.set("file", await prepareImage(file));
    fd.set("tenantId", tenantId);
    fd.set("surface", EVE_POPUP_SURFACE);
    fd.set("label", file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "My yard");
    const res = await fetch("/api/quote/upload", { method: "POST", body: fd });
    const body = (await res.json().catch(() => ({}))) as { id?: string; url?: string; error?: string };
    if (!res.ok || !body.id || !body.url) throw new Error(body.error ?? "Upload failed");
    return { id: body.id, url: body.url, label: sample?.label ?? (file.name.slice(0, 40) || "My yard") };
  }

  return { agent, getToken, uploadPhoto };
}

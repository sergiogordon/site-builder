import { one, query, newId } from "@/lib/db";

/**
 * Photo and rendering storage. On Vercel the bytes go to Blob and the row keeps
 * the URL. Without a Blob token (local dev) the bytes live in Postgres and are
 * served by /api/media/<id>, so the whole pipeline runs offline.
 */
export type SavedMedia = { id: string; url: string };

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function saveMedia(input: {
  tenantId: string;
  quoteId?: string | null;
  kind: "photo" | "render";
  bytes: Uint8Array;
  contentType: string;
  label?: string | null;
  sort?: number;
  /** Stable id so a retried workflow step reuses the original immutable result. */
  id?: string;
}): Promise<SavedMedia> {
  const id = input.id ?? newId("m");
  const ext = EXT[input.contentType] ?? "bin";
  if (input.id) {
    const existing = await one<SavedMedia>("select id, url from media where id = $1 and tenant_id = $2 and quote_id is not distinct from $3 and kind = $4", [id, input.tenantId, input.quoteId ?? null, input.kind]);
    if (existing) return existing;
  }
  let url: string | null = null;
  let data: string | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    const blob = await put(`leads/${input.tenantId}/${id}.${ext}`, Buffer.from(input.bytes), {
      access: "public", contentType: input.contentType, addRandomSuffix: true, allowOverwrite: false,
    });
    url = blob.url;
  } else {
    data = Buffer.from(input.bytes).toString("base64");
    url = `/api/media/${id}`;
  }
  const inserted = await query<SavedMedia>(
    `insert into media (id, tenant_id, quote_id, kind, url, content_type, data, label, bytes, sort)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict (id) do nothing returning id, url`,
    [id, input.tenantId, input.quoteId ?? null, input.kind, url, input.contentType, data, input.label ?? null, input.bytes.byteLength, input.sort ?? 0],
  );
  if (inserted[0]) return inserted[0];
  // Two retries can race. Only the winning row is ever referenced/shown.
  const winner = await one<SavedMedia>("select id, url from media where id = $1 and tenant_id = $2 and quote_id is not distinct from $3 and kind = $4", [id, input.tenantId, input.quoteId ?? null, input.kind]);
  if (!winner) throw new Error("Media identity conflict.");
  return winner;
}

/** Bytes for a stored photo, wherever it lives. Used to hand photos to the models. */
export async function loadMediaBytes(id: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const row = await one<{ url: string | null; data: string | null; content_type: string }>("select url, data, content_type from media where id = $1", [id]);
  if (!row) return null;
  if (row.data) return { bytes: new Uint8Array(Buffer.from(row.data, "base64")), contentType: row.content_type };
  if (row.url?.startsWith("https://")) {
    const res = await fetch(row.url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: row.content_type };
  }
  return null;
}

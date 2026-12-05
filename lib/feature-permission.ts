// Confirm the operator has the rights holder's permission to publish both images.
// A submitted quote or an estimate acceptance is never publication permission.
export type FeaturePermission = { confirmed: true; photoId: string; renderId: string };
export type FeaturePair = { photoId: string; renderId: string; src: string; after: string };
type Media = { id: string; kind: string; url: string; sort: number };

export function previewFeaturePair(media: Media[]): FeaturePair | null {
  const photos = media.filter((m) => m.kind === "photo");
  for (const render of media) {
    if (render.kind !== "render" || !render.url) continue;
    // The renderer stores the ordinal in its ordered photo list. If an upload
    // was skipped or ordering is ambiguous, never claim a different original.
    const sameSlot = photos.filter((m) => m.sort === render.sort);
    const photo = sameSlot.length === 1 && photos.filter((m) => m.sort < render.sort).length === render.sort ? sameSlot[0] : null;
    if (photo?.url) return { photoId: photo.id, renderId: render.id, src: photo.url, after: render.url };
  }
  return null;
}

type Query = (sql: string, params: unknown[]) => Promise<{ tenant_id: string }[]>;
type Result = { tenantId: string } | { error: string };
type Actor = { orgId: string; auditSessionId?: string };

// Each statement scopes the lead AND both media rows on the server. The audit
// event and public change commit together. The browser supplies no URLs or actor.
export async function changeLeadFeature(
  query: Query, actor: Actor, quoteId: string, on: boolean, permission?: FeaturePermission,
): Promise<Result> {
  if (on === true) {
    if (!actor.auditSessionId) return { error: "Sign in again to record who confirmed permission." };
    if (permission?.confirmed !== true || typeof permission.photoId !== "string" || !permission.photoId ||
        typeof permission.renderId !== "string" || !permission.renderId) {
      return { error: "Confirm you have permission to publish both the original photo and the proposed design." };
    }
    const [row] = await query(
      `with published as (
        update tenants t set featured = jsonb_build_object('quoteId', q.id, 'photoId', p.id,
          'renderId', r.id, 'src', p.url, 'after', r.url, 'at', now(), 'permissionVersion', 1)
        from quote_requests q join media p on p.quote_id = q.id and p.tenant_id = q.tenant_id
          join media r on r.quote_id = q.id and r.tenant_id = q.tenant_id and r.sort = p.sort
        where q.id = $1 and t.id = q.tenant_id and t.org_id = $2
          and p.id = $3 and p.kind = 'photo' and nullif(p.url,'') is not null
          and r.id = $4 and r.kind = 'render' and nullif(r.url,'') is not null
          and (select count(*) from media m where m.quote_id = q.id and m.kind = 'photo' and m.sort < p.sort) = r.sort
          and not exists (select 1 from media m where m.quote_id = q.id and m.kind = 'photo' and m.sort = p.sort and m.id <> p.id)
        returning t.id as tenant_id, q.id as quote_id, p.id as photo_id, r.id as render_id
      ), recorded as (
        insert into lead_events(quote_id, type, detail, feature_audit)
        select quote_id, 'featured', 'Permission confirmed for both images.',
          jsonb_build_object('statement', 'operator-confirms-rights-holder-permission-for-public-pair/v1', 'tenantId', tenant_id,
            'orgId', $2::text, 'sessionId', $5::text, 'photoId', photo_id, 'renderId', render_id)
        from published
      ) select tenant_id from published`,
      [quoteId, actor.orgId, permission.photoId, permission.renderId, actor.auditSessionId ?? null],
    );
    return row ? { tenantId: row.tenant_id } : { error: "This photo and design are no longer available together. Refresh the lead." };
  }
  if (on !== false) return { error: "Choose whether to publish or remove these images." };
  // No attestation is ever needed to stop sharing. An old lead cannot clear a different lead's feature.
  const [row] = await query(
    `with owned as (
      select q.id, q.tenant_id from quote_requests q join tenants t on t.id = q.tenant_id
      where q.id = $1 and t.org_id = $2
    ), removed as (
      update tenants t set featured = null from owned
      where t.id = owned.tenant_id and t.org_id = $2 and t.featured->>'quoteId' = owned.id
      returning owned.id as quote_id
    ), recorded as (
      insert into lead_events(quote_id, type, detail, feature_audit)
      select quote_id, 'unfeatured', 'Removed from the public site.',
        jsonb_build_object('orgId', $2::text, 'sessionId', $3::text) from removed
    ) select tenant_id from owned`, [quoteId, actor.orgId, actor.auditSessionId ?? null],
  );
  return row ? { tenantId: row.tenant_id } : { error: "Lead not found." };
}

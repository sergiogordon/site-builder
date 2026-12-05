import { query, newId } from "./db";

/**
 * Site version writes. Each is ONE statement, so it commits atomically: readers
 * (the live site, the dashboard) never see the live version archived without its
 * replacement already published.
 */

/**
 * Replaces the tenant's draft (one draft per tenant, enforced by a partial unique
 * index, so concurrent writers upsert the same row instead of piling up).
 * `expectedRev` is the content revision the caller loaded. If someone else saved,
 * published or regenerated since, nothing is written and this returns false.
 * Pass undefined for system writers (AI drafts) that intentionally replace.
 */
export async function replaceDraft(tenantId: string, contentJson: string, source: string, expectedRev?: number): Promise<boolean> {
  const rows = await query(
    `with bumped as (
       update tenants set content_rev = content_rev + 1
        where id = $1 and ($5::int is null or content_rev = $5::int) returning id
     )
     insert into site_versions (id, tenant_id, content_json, status, source)
     select $2, $1, $3, 'draft', $4 from bumped
     on conflict (tenant_id) where status = 'draft'
     do update set content_json = excluded.content_json, source = excluded.source, created_at = now()
     returning id`,
    [tenantId, newId("v"), contentJson, source, expectedRev ?? null],
  );
  return rows.length > 0;
}

/**
 * Publishes exactly the content passed in (what this request validated), not
 * whatever draft happens to exist. The tenant row lock serializes concurrent
 * publishes; the previous live version is archived in the same statement that
 * inserts its replacement, and the consumed draft goes with it.
 * With `expectedRev`, a publish based on a stale editor (the draft or live site
 * changed meanwhile) is refused. Returns false if refused or the tenant is gone.
 */
export async function publishContent(tenantId: string, contentJson: string, expectedRev?: number): Promise<boolean> {
  const rows = await query(
    `with lock as (select id from tenants where id = $1 and ($4::int is null or content_rev = $4::int) for update),
          archived as (
            update site_versions set status = 'archived'
             where tenant_id = $1 and status = 'published' and exists (select 1 from lock)
          ),
          drafts as (delete from site_versions where tenant_id = $1 and status = 'draft' and exists (select 1 from lock)),
          launched as (update tenants set launched_at = coalesce(launched_at, now()), content_rev = content_rev + 1 where id = $1 and exists (select 1 from lock))
     insert into site_versions (id, tenant_id, content_json, status, source, published_at)
     select $2, $1, $3, 'published', 'manual', now() from lock
     returning id`,
    [tenantId, newId("v"), contentJson, expectedRev ?? null],
  );
  return rows.length > 0;
}

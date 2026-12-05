import { query, newId } from "../db";

/**
 * Replaces a tenant's price list and rates in ONE statement, so it commits
 * atomically: an estimate being priced at the same moment sees the whole old
 * sheet or the whole new one, never a partial or empty one (which would drop
 * lines, or re-seed the starter list next to custom rates). Kept SKUs are
 * upserted and removed ones deleted, so no key is deleted and re-inserted
 * within the statement. `rates: null` restores the trade's starter rates.
 * With `expectedRev` (the sheet revision the form was loaded from) a stale save
 * changes nothing and returns false, so two tabs can't silently overwrite each other.
 */
export async function replaceCostSheet(
  tenantId: string,
  rows: { sku: string; name: string; category: string; unit: string; unitCost: number; laborMin: number }[],
  rates: { laborRate: number; markupPct: number; supplier: string } | null,
  expectedRev?: number,
): Promise<boolean> {
  const items = rows.map((r, i) => ({ id: newId("ci"), sku: r.sku, name: r.name, category: r.category, unit: r.unit, unit_cost: r.unitCost, labor_min: r.laborMin, sort: i }));
  const done = await query(
    `with incoming as (
       select * from jsonb_to_recordset($5::jsonb)
         as x(id text, sku text, name text, category text, unit text, unit_cost numeric, labor_min numeric, sort integer)
     ),
     rates as (
       update tenants set labor_rate = $2, markup_pct = $3, supplier_name = $4,
              pricing_saved_at = case when $6 then now() else null end,
              cost_rev = cost_rev + 1
        where id = $1 and ($7::int is null or cost_rev = $7::int)
        returning id
     ),
     removed as (
       delete from cost_items where tenant_id = $1 and sku not in (select sku from incoming) and exists (select 1 from rates)
     )
     insert into cost_items (id, tenant_id, sku, name, category, unit, unit_cost, labor_min, sort, updated_at)
     select id, $1, sku, name, category, unit, unit_cost, labor_min, sort, now() from incoming
      where exists (select 1 from rates)
     on conflict (tenant_id, sku) do update set
       name = excluded.name, category = excluded.category, unit = excluded.unit,
       unit_cost = excluded.unit_cost, labor_min = excluded.labor_min, sort = excluded.sort, updated_at = now()
     returning sku`,
    [tenantId, rates?.laborRate ?? 0, rates?.markupPct ?? 0, rates?.supplier ?? null, JSON.stringify(items), rates !== null, expectedRev ?? null],
  );
  return done.length > 0;
}

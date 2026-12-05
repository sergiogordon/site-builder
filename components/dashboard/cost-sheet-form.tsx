"use client";

import { useActionState, useMemo, useState } from "react";
import { Calculator, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage, SubmitButton } from "@/components/forms";
import { resetCostSheet, saveCostSheet } from "@/lib/actions";
import { COST_SHEET_MAX, priceScope, type CostItem } from "@/lib/estimate/pricing";
import { money } from "@/lib/utils";

type Row = CostItem & { key: string };

export function CostSheetForm({ tenantId, items, laborRate, markupPct, supplier, rev }: { tenantId: string; items: CostItem[]; laborRate: number; markupPct: number; supplier: string; rev: number }) {
  const [state, action] = useActionState(saveCostSheet.bind(null, tenantId), undefined);
  const [rows, setRows] = useState<Row[]>(() => items.map((i) => ({ ...i, key: i.sku })));
  const [rate, setRate] = useState(laborRate);
  const [markup, setMarkup] = useState(markupPct);
  const set = (key: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // The same pure function the workflow uses, running in the browser: change a
  // number and see what the customer would be charged for one unit.
  const sample = useMemo(() => {
    const first = rows.filter((r) => r.sku).slice(0, 3);
    return priceScope(first.map((r) => ({ sku: r.sku, qty: 1 })), rows, { laborRate: rate || 0, markupPct: markup || 0, supplier });
  }, [rows, rate, markup, supplier]);

  const cell = "h-8 rounded-sm border-transparent bg-transparent px-2 shadow-none hover:border-input focus-visible:bg-card md:text-[13px]";
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="rows" value={rows.length} />
      {/* The sheet revision this form was loaded from; a save based on an older one is refused. */}
      <input type="hidden" name="rev" value={rev} />
      <Card>
        <CardHeader>
          <CardTitle>Rates</CardTitle>
          <CardDescription>Every estimate is computed from these numbers and the price list below. The AI picks line items and quantities from the photos. It never sees or writes a price.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[1fr_1fr_2fr]">
          <div className="space-y-1.5"><Label htmlFor="laborRate">Crew rate, $ per hour</Label><Input id="laborRate" name="laborRate" type="number" step="1" min={15} value={rate} onChange={(e) => setRate(Number(e.target.value))} /></div>
          <div className="space-y-1.5"><Label htmlFor="markupPct">Materials markup, %</Label><Input id="markupPct" name="markupPct" type="number" step="1" min={0} value={markup} onChange={(e) => setMarkup(Number(e.target.value))} /></div>
          <div className="space-y-1.5"><Label htmlFor="supplier">Supplier price list</Label><Input id="supplier" name="supplier" defaultValue={supplier} /></div>
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <p className="font-semibold tracking-tight">Price list <span className="font-normal text-muted-foreground">· {rows.length} of {COST_SHEET_MAX} items</span></p>
            <p className="text-sm text-muted-foreground">Cost is what you pay the supplier. Labor is your crew&apos;s minutes per unit.</p>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={rows.length >= COST_SHEET_MAX} title={rows.length >= COST_SHEET_MAX ? `Up to ${COST_SHEET_MAX} items` : undefined} onClick={() => setRows((p) => [...p, { key: crypto.randomUUID(), sku: "", name: "", category: "Materials", unit: "each", unitCost: 0, laborMin: 0 }])}><Plus aria-hidden /> Add item</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b bg-secondary/60 text-left text-xs text-muted-foreground">
                <th className="px-4 py-2 font-medium">SKU</th><th className="px-2 py-2 font-medium">Item</th><th className="px-2 py-2 font-medium">Category</th><th className="px-2 py-2 font-medium">Unit</th>
                <th className="px-2 py-2 text-right font-medium">Cost $</th><th className="px-2 py-2 text-right font-medium">Labor min</th><th className="px-2 py-2 text-right font-medium">Customer pays / unit</th><th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const price = r.unitCost * (1 + markup / 100) + (r.laborMin / 60) * rate;
                return (
                  <tr key={r.key} className="border-b last:border-0 hover:bg-secondary/30">
                    <td className="py-1 pl-2"><Input aria-label="SKU" name={`r.${i}.sku`} value={r.sku} onChange={(e) => set(r.key, { sku: e.target.value.toUpperCase() })} className={`${cell} w-32 font-mono`} placeholder="SKU" /></td>
                    <td className="py-1"><Input aria-label="Item" name={`r.${i}.name`} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} className={`${cell} min-w-52`} /></td>
                    <td className="py-1"><Input aria-label="Category" name={`r.${i}.category`} value={r.category} onChange={(e) => set(r.key, { category: e.target.value })} className={`${cell} w-28`} /></td>
                    <td className="py-1"><Input aria-label="Unit" name={`r.${i}.unit`} value={r.unit} onChange={(e) => set(r.key, { unit: e.target.value })} className={`${cell} w-24`} /></td>
                    <td className="py-1"><Input aria-label="Cost" name={`r.${i}.unitCost`} type="number" step="0.01" min={0} value={r.unitCost} onChange={(e) => set(r.key, { unitCost: Number(e.target.value) })} className={`${cell} w-24 text-right font-mono tabular-nums`} /></td>
                    <td className="py-1"><Input aria-label="Labor minutes" name={`r.${i}.laborMin`} type="number" step="1" min={0} value={r.laborMin} onChange={(e) => set(r.key, { laborMin: Number(e.target.value) })} className={`${cell} w-20 text-right font-mono tabular-nums`} /></td>
                    <td className="px-2 py-1 text-right font-mono text-[13px] font-medium tabular-nums">{money(price, 2)}</td>
                    <td className="pr-2"><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${r.name || "row"}`} onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))}><Trash2 className="text-muted-foreground" aria-hidden /></Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton className="btn-primary" pending="Saving…">Save cost sheet</SubmitButton>
        <Button type="button" variant="ghost" onClick={() => { if (confirm("Replace this sheet with the starter list for this trade?")) void resetCostSheet(tenantId); }}><RotateCcw aria-hidden /> Reset to starter list</Button>
        <p className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><Calculator className="size-3.5" aria-hidden /> One of each of the first three items: <strong className="font-mono text-foreground">{money(sample.subtotal, 2)}</strong></p>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

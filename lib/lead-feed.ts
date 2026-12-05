import { query } from "./db";
import { crmConfigured, drillActive } from "./crm";
import type { LeadEvent, QuoteRow } from "./leads";
import type { Session, TenantRow } from "./auth";
import { previewFeaturePair, type FeaturePair } from "./feature-permission";
import { parseFeatured } from "./featured";

export type LeadCard = {
  id: string;
  name: string;
  phone: string;
  service: string | null;
  message: string | null;
  status: QuoteRow["status"];
  crmStatus: QuoteRow["crm_status"];
  estimateStatus: QuoteRow["estimate_status"];
  createdAt: string;
  sentAt: string | null;
  acceptedAt: string | null;
  token: string | null;
  runId: string | null;
  featurePair: FeaturePair | null;
  photos: string[];
  renders: string[];
  range: { low: number; high: number } | null;
  source: string | null;
  events: { id: number; type: string; detail: string | null; at: string }[];
};

export type LeadFeed = { leads: LeadCard[]; followUpMinutes: number; drillSecondsLeft: number; crm: boolean; now: string; featuredQuoteId: string | null };

/** Everything the live Leads view polls for. Scoped to the signed-in org's tenant by the caller. */
export async function leadFeed(t: TenantRow, session: Session): Promise<LeadFeed> {
  const quotes = await query<QuoteRow>("select * from quote_requests where tenant_id = $1 order by created_at desc limit 25", [t.id]);
  const ids = quotes.map((q) => q.id);
  const [events, media, ests, drill] = await Promise.all([
    ids.length ? query<LeadEvent>("select * from lead_events where quote_id = any($1::text[]) order by at, id", [ids]) : [],
    ids.length ? query<{ id: string; quote_id: string; kind: string; url: string; sort: number }>("select id, quote_id, kind, url, sort from media where tenant_id = $2 and quote_id = any($1::text[]) and url is not null order by sort, created_at, id", [ids, t.id]) : [],
    ids.length ? query<{ quote_id: string; pricing: { low: number; high: number } | string | null; source: string | null }>("select quote_id, pricing, source from estimates where quote_id = any($1::text[])", [ids]) : [],
    drillActive(session.orgId),
  ]);
  const iso = (d: string | null) => (d ? new Date(d).toISOString() : null);
  return {
    followUpMinutes: t.follow_up_minutes,
    drillSecondsLeft: drill,
    crm: crmConfigured(),
    now: new Date().toISOString(),
    featuredQuoteId: parseFeatured(t.featured)?.quoteId ?? null,
    leads: quotes.map((q) => {
      const est = ests.find((e) => e.quote_id === q.id);
      const pricing = typeof est?.pricing === "string" ? JSON.parse(est.pricing) : est?.pricing;
      return {
        id: q.id, name: q.name, phone: q.phone, service: q.service, message: q.message,
        status: q.status, crmStatus: q.crm_status, estimateStatus: q.estimate_status ?? "none",
        createdAt: iso(q.created_at)!, sentAt: iso(q.estimate_sent_at), acceptedAt: iso(q.accepted_at),
        token: q.token, runId: q.workflow_run_id,
        featurePair: previewFeaturePair(media.filter((m) => m.quote_id === q.id)),
        photos: media.filter((m) => m.quote_id === q.id && m.kind === "photo").map((m) => m.url),
        renders: media.filter((m) => m.quote_id === q.id && m.kind === "render").map((m) => m.url),
        range: pricing?.lines ? { low: pricing.low, high: pricing.high } : null,
        source: est?.source ?? null,
        events: events.filter((e) => e.quote_id === q.id).map((e) => ({ id: e.id, type: e.type, detail: e.detail, at: iso(e.at)! })),
      };
    }),
  };
}

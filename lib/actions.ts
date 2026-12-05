"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { updateTag, refresh } from "next/cache";
import { createHash, timingSafeEqual } from "node:crypto";
import { resumeHook } from "workflow/api";
import { z } from "zod";
import { createSession, destroySession, getSession, newSandboxSession, requireSession, tenantForSession, DEMO_ORG_ID, DEMO_ORG_NAME } from "./auth";
import { query, one, newId } from "./db";
import { ACCENTS, OnboardingSchema, SiteContentSchema, ICONS, templateContent, type SiteContent } from "./content";
import { aiBudgetLeft, draftSite, saveDraft } from "./ai";
import { reserveSandboxSignup } from "./quota";
import { readSecret, isLocalDev } from "./secrets";
import { slugify, RESERVED_SLUGS, isPlatformHost } from "./hosts";
import { syncRouting } from "./routing";
import { replaceDraft, publishContent } from "./versions";
import { logEvent } from "./leads";
import { contactedToken } from "./tokens";
import { siteKeyTag, tenantTag } from "./site-data";
import { attachDomain, detachDomain, normalizeHost, projectHasDomain } from "./domains";
import { newClaimToken } from "./domain-claims";
import { crmConfigured, setDrill } from "./crm";
import { COST_SHEET_MAX } from "./estimate/pricing";
import { defaultSheet } from "./estimate/cost-sheet";
import { replaceCostSheet } from "./estimate/cost-write";
import { treatmentFor } from "./trades";

export type FormState = { error?: string; ok?: string } | undefined;
/** Draft saves also hand back the new revision, so the open editor can keep saving. */
export type SaveState = { error?: string; ok?: string; rev?: number } | undefined;

const STALE = "This page changed since you opened it (another tab, a regenerate, or a teammate saved). Reload to see the latest version, then re-apply your edits.";
const revOf = (fd: FormData) => {
  const n = Number(fd.get("rev"));
  return Number.isInteger(n) && n >= 0 ? n : null;
};

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------- sign-in ----------

export async function signInDemo(_: FormState, fd: FormData): Promise<FormState> {
  const passcode = String(fd.get("passcode") || "").trim();
  const expected = readSecret("DEMO_PASSCODE", { minLength: 8 }) ?? (isLocalDev() && !process.env.DEMO_PASSCODE?.trim() ? "demo" : "");
  if (!expected || !same(passcode, expected)) return { error: "That passcode isn't right." };
  await createSession({ orgId: DEMO_ORG_ID, orgName: DEMO_ORG_NAME, kind: "demo" });
  redirect("/dashboard");
}

export async function signInSandbox(_?: FormState, __?: FormData): Promise<FormState> {
  const existing = await getSession();
  if (!existing) {
    // Anonymous workspaces come with AI allowances, so creating them is capped per caller and per day.
    const h = await headers();
    const ip = (h.get("x-forwarded-for") || h.get("x-real-ip") || "unknown").split(",")[0].trim();
    const caller = createHash("sha256").update(ip).digest("hex").slice(0, 24);
    if (!(await reserveSandboxSignup(caller))) return { error: "Too many sandboxes were started from here today. Try again tomorrow, or use the demo agency." };
    await createSession(newSandboxSession());
  }
  redirect("/dashboard/new");
}

export async function signOut() {
  await destroySession();
  redirect("/sign-in");
}

// ---------- onboarding ----------

async function uniqueSlug(base: string) {
  let slug = base || "business";
  if (RESERVED_SLUGS.has(slug)) slug = `${slug}-site`;
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? slug : `${slug}-${i + 1}`;
    const taken = await one("select 1 from tenants where slug = $1", [candidate]);
    if (!taken) return candidate;
  }
  return `${slug}-${Date.now().toString(36)}`;
}

/**
 * Step 1 of onboarding: validate the owner's answers and create the business.
 * The copy is then streamed by /api/draft so the owner watches it being written.
 */
export async function beginSite(input: Record<string, string>): Promise<{ error: string } | { tenantId: string }> {
  const session = await requireSession();
  const parsed = OnboardingSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const a = parsed.data;

  const count = await one<{ n: number }>("select count(*)::int as n from tenants where org_id = $1", [session.orgId]);
  if (session.kind === "sandbox" && (count?.n ?? 0) >= 3) return { error: "Sandbox accounts can create up to 3 sites." };
  if ((await aiBudgetLeft(session.orgId)) <= 0) return { error: "Daily AI limit reached for this account. Try again tomorrow." };

  const id = newId("t");
  const slug = await uniqueSlug(slugify(a.businessName));
  const accent = String(input.accent || "forest") in ACCENTS ? String(input.accent) : "forest";
  const followUp = session.kind === "sandbox" ? 2 : 1440;
  await query(
    `insert into tenants (id, slug, business_name, trade, service_area, phone, email, hours, accent, org_id, follow_up_minutes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, slug, a.businessName, a.trade, a.serviceArea, a.phone, a.email || null, a.hours || null, accent, session.orgId, followUp],
  );
  return { tenantId: id };
}

/**
 * Step 3: make sure a draft exists. If the stream was cut off or the model's
 * JSON didn't pass the schema, the owner still lands on an editable draft
 * (the labeled template), never on an empty page.
 */
export async function finishSite(tenantId: string, answers: Record<string, string>): Promise<{ source: "ai" | "template" } | { error: string }> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  const existing = await one<{ source: string }>("select source from site_versions where tenant_id = $1 and status = 'draft' order by created_at desc limit 1", [t.id]);
  if (existing) return { source: existing.source.startsWith("ai") ? "ai" : "template" };
  const parsed = OnboardingSchema.safeParse(answers);
  if (!parsed.success) return { error: "Please check the form." };
  await saveDraft({ orgId: session.orgId, tenantId: t.id }, { content: templateContent(parsed.data), source: "template", ms: 0, reason: "stream did not complete" });
  return { source: "template" };
}

// ---------- editing & publishing ----------

function contentFromForm(fd: FormData): SiteContent {
  const list = (prefix: string) => {
    const out: string[] = [];
    for (let i = 0; i < 8; i++) {
      const v = fd.get(`${prefix}.${i}`);
      if (v != null && String(v).trim()) out.push(String(v).trim());
    }
    return out;
  };
  const services: SiteContent["services"] = [];
  for (let i = 0; i < 8; i++) {
    const name = String(fd.get(`services.${i}.name`) || "").trim();
    const description = String(fd.get(`services.${i}.description`) || "").trim();
    const icon = String(fd.get(`services.${i}.icon`) || "wrench");
    if (name) services.push({ name, description, icon: (ICONS as readonly string[]).includes(icon) ? (icon as SiteContent["services"][number]["icon"]) : "wrench" });
  }
  const faq: SiteContent["faq"] = [];
  for (let i = 0; i < 8; i++) {
    const q = String(fd.get(`faq.${i}.q`) || "").trim();
    const a = String(fd.get(`faq.${i}.a`) || "").trim();
    if (q) faq.push({ q, a });
  }
  const s = (k: string) => String(fd.get(k) || "").trim();
  return {
    headline: s("headline"),
    subhead: s("subhead"),
    services,
    differentiators: list("differentiators"),
    about: { heading: s("about.heading"), body: s("about.body") },
    faq,
    cta: { heading: s("cta.heading"), body: s("cta.body"), button: s("cta.button") },
    seo: { title: s("seo.title"), description: s("seo.description") },
  };
}

function friendlyZod(err: z.ZodError) {
  const i = err.issues[0];
  if (!i) return "Please check the content.";
  const path = i.path.join(" › ").replace(/\b(\d+)\b/g, (n) => `#${Number(n) + 1}`);
  return `${path}: ${i.message}`;
}

async function invalidateTenant(t: { id: string; slug: string }) {
  updateTag(tenantTag(t.id));
  updateTag(siteKeyTag(t.id));
  updateTag(siteKeyTag(t.slug));
}

export async function saveContent(tenantId: string, _: SaveState, fd: FormData): Promise<SaveState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  const parsed = SiteContentSchema.safeParse(contentFromForm(fd));
  if (!parsed.success) return { error: friendlyZod(parsed.error) };
  // The revision the editor was opened on. A save or publish based on an older one is refused, never merged blindly.
  const rev = revOf(fd);
  if (rev === null) return { error: STALE };

  if (fd.get("intent") !== "publish") {
    if (!(await replaceDraft(t.id, JSON.stringify(parsed.data), "manual", rev))) return { error: STALE };
    return { ok: "Draft saved. Publish when you're ready.", rev: rev + 1 };
  }

  if (!(await publishContent(t.id, JSON.stringify(parsed.data), rev))) return { error: STALE };
  const hosts = (await query<{ hostname: string }>("select hostname from domains where tenant_id = $1 and verified", [t.id])).map((r) => r.hostname);
  const routing = await syncRouting(t.id, t.slug, hosts);
  await invalidateTenant(t);
  // Post/redirect/get: a plain 303 returns immediately, even for no-JS form posts,
  // instead of holding the response open for an in-response re-render after updateTag.
  redirect(`/dashboard/sites/${t.id}?saved=published${routing === "synced" ? "&routing=synced" : ""}`);
}

export async function regenerateDraft(tenantId: string): Promise<FormState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  if ((await aiBudgetLeft(session.orgId)) <= 0) return { error: "Daily AI limit reached for this account." };
  const last = await one<{ content_json: SiteContent }>(
    "select content_json from site_versions where tenant_id = $1 order by created_at desc limit 1",
    [t.id],
  );
  const services = last?.content_json?.services?.map((s) => s.name).join(", ") || t.trade;
  const difference = last?.content_json?.differentiators?.join(". ") || "Locally owned";
  const draft = await draftSite(
    { businessName: t.business_name, trade: t.trade, serviceArea: t.service_area, services, difference, phone: t.phone, hours: t.hours ?? "", email: t.email ?? "" },
    { orgId: session.orgId, tenantId: t.id },
  );
  await replaceDraft(t.id, JSON.stringify(draft.content), draft.source === "ai" ? `ai:${draft.model ?? ""}` : "template");
  redirect(`/dashboard/sites/${t.id}?drafted=${draft.source}`);
}

// ---------- business details (facts the AI never writes) ----------

const SettingsSchema = z.object({
  businessName: z.string().trim().min(2).max(60),
  phone: z.string().trim().regex(/^[0-9()+.\-\s]{7,20}$/, "Enter a phone number"),
  hours: z.string().trim().max(60),
  serviceArea: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120).optional().or(z.literal("")),
  accent: z.enum(Object.keys(ACCENTS) as [keyof typeof ACCENTS, ...(keyof typeof ACCENTS)[]]),
  followUpMinutes: z.coerce.number().int().min(1).max(60 * 24 * 7),
});

export async function saveSettings(tenantId: string, _: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  const p = SettingsSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Please check the form." };
  const s = p.data;
  await query(
    `update tenants set business_name=$2, phone=$3, hours=$4, service_area=$5, email=$6, accent=$7, follow_up_minutes=$8 where id=$1 and org_id=$9`,
    [t.id, s.businessName, s.phone, s.hours || null, s.serviceArea, s.email || null, s.accent, s.followUpMinutes, session.orgId],
  );
  // Phone, hours and colors live on the tenant record, so they go live right away.
  await invalidateTenant(t);
  redirect(`/dashboard/sites/${t.id}/settings?saved=1`);
}

export async function saveLogo(tenantId: string, url: string): Promise<FormState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  if (!/^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//.test(url)) return { error: "Upload failed." };
  await query("update tenants set logo_url = $2 where id = $1", [t.id, url]);
  await query("insert into assets (id, tenant_id, blob_url, kind) values ($1,$2,$3,'logo')", [newId("a"), t.id, url]);
  await invalidateTenant(t);
  return { ok: "Logo updated." };
}

// ---------- leads ----------

export async function markContacted(quoteId: string) {
  const session = await requireSession();
  const q = await one<{ id: string; tenant_id: string; status: string }>(
    "select q.id, q.tenant_id, q.status from quote_requests q join tenants t on t.id = q.tenant_id where q.id = $1 and t.org_id = $2",
    [quoteId, session.orgId],
  );
  if (!q || q.status === "contacted") return;
  try {
    // Resume the waiting workflow; it records the event and ends its timer.
    await resumeHook(contactedToken(q.id), { by: session.orgName });
  } catch {
    // Workflow already finished (e.g. closed as stale) or never started: update directly.
    const rows = await query("update quote_requests set status = 'contacted', contacted_at = now() where id = $1 and status <> 'contacted' returning id", [q.id]);
    if (rows.length) await logEvent(q.id, "contacted", "Recorded directly");
  }
  // Give the workflow a moment to write its step so the UI shows it.
  for (let i = 0; i < 10; i++) {
    const r = await one<{ status: string }>("select status from quote_requests where id = $1", [q.id]);
    if (r?.status === "contacted") break;
    await new Promise((res) => setTimeout(res, 300));
  }
  refresh();
}

// ---------- custom domains ----------

export async function addDomain(tenantId: string, _: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  const host = normalizeHost(String(fd.get("hostname") || ""));
  if (!host) return { error: "Enter a domain like joeslandscaping.com or www.joeslandscaping.com" };
  // The platform's own namespace (root domain, its subdomains, deployment URLs) is never claimable.
  if (isPlatformHost(host)) return { error: "That address belongs to the platform and can't be used as a custom domain." };
  const claims = await query<{ tenant_id: string; verified: boolean }>("select tenant_id, verified from domains where hostname = $1", [host]);
  if (claims.some((c) => c.verified && c.tenant_id !== t.id)) return { error: "That domain is already connected to another site." };
  // A hostname already on the Vercel project with no tenant claim is project-level or platform-managed.
  if (!claims.length && (await projectHasDomain(host)) === true) return { error: "That domain is managed by the platform and can't be claimed." };
  // Claiming only records intent: no routing key, and unverified claims never block other claimants.
  await query(
    "insert into domains (id, tenant_id, hostname, kind, verified, verify_token) values ($1,$2,$3,'custom',false,$4) on conflict (tenant_id, hostname) do nothing",
    [newId("d"), t.id, host, newClaimToken()],
  );
  const res = await attachDomain(host);
  updateTag(siteKeyTag(t.id));
  const proof = `Publish the TXT record shown below to prove you own it; it goes live only after that check passes.`;
  return res.attached ? { ok: `${host} added. Add the DNS records below, then check again. ${proof}` } : { ok: `${host} saved. ${res.note ?? ""} ${proof}` };
}

export async function removeDomain(tenantId: string, hostname: string) {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return;
  // Only this tenant's own custom claims can be removed, never platform-managed rows.
  const rows = await query<{ verified: boolean }>("delete from domains where tenant_id = $1 and hostname = $2 and kind = 'custom' returning verified", [t.id, hostname]);
  if (rows.length) {
    if (rows[0].verified) await syncRouting(t.id, t.slug, [], [hostname]);
    // Detach from the Vercel project only when nobody else still claims it and it isn't platform-owned.
    const left = await one("select 1 from domains where hostname = $1", [hostname]);
    if (!left && !isPlatformHost(hostname)) await detachDomain(hostname);
  }
  refresh();
}

// ---------- CRM (external system on Cloudflare) ----------

/**
 * Outage drill, safe to run in front of an audience: it only affects the
 * signed-in workspace's own leads, and it switches itself off after 45 seconds.
 * See lib/crm.ts for how the failure is produced by the external CRM itself.
 */
export async function startCrmDrill(on: boolean): Promise<FormState> {
  const session = await requireSession();
  if (!crmConfigured()) return { error: "No CRM is configured in this environment." };
  await setDrill(session.orgId, on);
  return { ok: on ? "Drill started." : "Drill ended." };
}

// ---------- cost sheet ----------

const CostRow = z.object({
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,23}$/, "SKUs use letters, digits and dashes"),
  name: z.string().trim().min(2).max(80),
  category: z.string().trim().min(2).max(30),
  unit: z.string().trim().min(1).max(16),
  unitCost: z.coerce.number().min(0).max(50000),
  laborMin: z.coerce.number().min(0).max(2000),
});

export async function saveCostSheet(tenantId: string, _: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return { error: "Site not found." };
  const rev = revOf(fd);
  if (rev === null) return { error: STALE };
  const rates = z.object({
    laborRate: z.coerce.number().min(15).max(400),
    markupPct: z.coerce.number().min(0).max(200),
    supplier: z.string().trim().min(2).max(80),
  }).safeParse({ laborRate: fd.get("laborRate"), markupPct: fd.get("markupPct"), supplier: fd.get("supplier") });
  if (!rates.success) return { error: `Rates: ${rates.error.issues[0]?.message}` };

  const rows: z.infer<typeof CostRow>[] = [];
  // Refuse rather than truncate: the save deletes SKUs that aren't submitted,
  // so silently dropping rows would delete saved prices too.
  const n = Number(fd.get("rows") || 0);
  if (!Number.isInteger(n) || n < 0 || n > COST_SHEET_MAX) return { error: `A cost sheet can hold up to ${COST_SHEET_MAX} items. Remove some before saving.` };
  for (let i = 0; i < n; i++) {
    if (fd.get(`r.${i}.remove`) === "1" || !String(fd.get(`r.${i}.sku`) || "").trim()) continue;
    const p = CostRow.safeParse({
      sku: fd.get(`r.${i}.sku`), name: fd.get(`r.${i}.name`), category: fd.get(`r.${i}.category`), unit: fd.get(`r.${i}.unit`),
      unitCost: fd.get(`r.${i}.unitCost`), laborMin: fd.get(`r.${i}.laborMin`),
    });
    if (!p.success) return { error: `Row ${i + 1}: ${p.error.issues[0]?.message}` };
    rows.push(p.data);
  }
  if (rows.length === 0) return { error: "Keep at least one line on the cost sheet." };
  if (new Set(rows.map((r) => r.sku)).size !== rows.length) return { error: "Each SKU can appear once." };

  if (!(await replaceCostSheet(t.id, rows, { laborRate: rates.data.laborRate, markupPct: rates.data.markupPct, supplier: rates.data.supplier }, rev))) return { error: STALE };
  redirect(`/dashboard/sites/${t.id}/costs?saved=1&rev=${Date.now()}`);
}

export async function resetCostSheet(tenantId: string) {
  const session = await requireSession();
  const t = await tenantForSession(tenantId, session);
  if (!t) return;
  // Same single statement as a save: the starter list and the starter rates go
  // in together, so a concurrent estimate never sees an empty or half-reset sheet.
  await replaceCostSheet(t.id, defaultSheet(treatmentFor(t)), null);
  redirect(`/dashboard/sites/${t.id}/costs?saved=reset&rev=${Date.now()}`);
}

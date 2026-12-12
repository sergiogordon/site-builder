/** Demo organization that owns the seeded showcase tenants. */
export const DEMO_ORG_ID = "org_demo_agency";
export const DEMO_ORG_NAME = "Lone Star Local Marketing (demo agency)";

export type TenantRow = {
  id: string;
  slug: string;
  business_name: string;
  trade: string;
  service_area: string;
  phone: string;
  email: string | null;
  hours: string | null;
  accent: string;
  org_id: string;
  logo_url: string | null;
  follow_up_minutes: number;
  created_at: string;
  launched_at: string | null;
  labor_rate: number | string;
  markup_pct: number | string;
  supplier_name: string | null;
  instant_estimates: boolean;
  pricing_saved_at: string | null;
  featured: unknown;
};

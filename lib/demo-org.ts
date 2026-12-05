/** The seeded demo agency. Every other organization is an anonymous sandbox. */
export const DEMO_ORG_ID = "org_demo_agency";
export const isSandboxOrg = (orgId: string) => orgId !== DEMO_ORG_ID;

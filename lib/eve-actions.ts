import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { EVE_VISITOR_PATTERN } from "./concierge/popup-visitor";

/**
 * The Eve agent runs as its own service, not inside the Next.js server, so its popup tools can't
 * touch the database, Blob or the quote workflow directly. They ask the app instead:
 *
 *   agent/tools/render_concept.ts | submit_quote.ts
 *     -> POST /api/eve/actions with a 2-minute HS256 token (AUTH_SECRET) naming the business
 *     -> app/api/eve/actions/route.ts re-validates everything and does the work.
 *
 * The token is minted only by a tool running in a popup session (agent/lib/popup.ts), and its
 * `tenant` claim comes from the visitor's signed popup token, never from the model.
 */
export const EVE_ACTIONS_PATH = "/api/eve/actions";
export const EVE_ACTIONS_ISSUER = "crewlanding-eve-agent";
export const EVE_ACTIONS_AUDIENCE = "crewlanding-eve-actions";
const TTL_SECONDS = 120;

export type EveActionClaims = { tenant: string; session: string; visitor: string };

const key = (secret: string) => new TextEncoder().encode(secret);

export function signEveActionToken(claims: EveActionClaims, secret: string) {
  return new SignJWT({ tenant: claims.tenant, visitor: claims.visitor })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(EVE_ACTIONS_ISSUER)
    .setAudience(EVE_ACTIONS_AUDIENCE)
    .setSubject(claims.session)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(key(secret));
}

export async function verifyEveActionToken(token: string, secret: string): Promise<EveActionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ["HS256"], issuer: EVE_ACTIONS_ISSUER, audience: EVE_ACTIONS_AUDIENCE });
    if (typeof payload.tenant !== "string" || typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.visitor !== "string" || !EVE_VISITOR_PATTERN.test(payload.visitor)) return null;
    return { tenant: payload.tenant, session: payload.sub, visitor: payload.visitor };
  } catch {
    return null;
  }
}

/**
 * Where the agent reaches the app. EVE_APP_ORIGIN wins (set it if the defaults don't fit);
 * production uses the project's production domain, a preview its own deployment URL, local dev
 * the Next.js dev server.
 */
export function eveAppOrigin(env: NodeJS.ProcessEnv = process.env) {
  if (env.EVE_APP_ORIGIN) return env.EVE_APP_ORIGIN.replace(/\/$/, "");
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return `http://localhost:${env.PORT ?? 3000}`;
}

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("base64url").replace(/[^A-Za-z0-9]/g, "");

/** Every quote one Eve chat sends shares this key prefix, so the app can tell which quotes came from it. */
export const eveSessionKeyPrefix = (session: string) => `eve_${hash(["session", session]).slice(0, 16)}_`;

/**
 * One chat + the same design, photos and note = the same quote (a repeat returns it).
 * Change any of them and it is a new estimate. Fits parseIdempotencyKey (16-64 URL-safe chars).
 */
export function eveQuoteKey(session: string, submission: { design: unknown; photoIds: readonly string[]; note?: string; contact?: Record<string, string | undefined> }) {
  const note = (submission.note ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  // Contact details only change the key when given, so a repeat with the same details still returns the same quote.
  const contact = Object.entries(submission.contact ?? {}).filter(([, v]) => v).sort(([a], [b]) => a.localeCompare(b));
  return eveSessionKeyPrefix(session) + hash(contact.length ? [submission.design, submission.photoIds, note, contact] : [submission.design, submission.photoIds, note]).slice(0, 32);
}

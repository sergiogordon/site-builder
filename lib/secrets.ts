/**
 * Runtime secret checks. No source-controlled fallback exists for any secret:
 * a missing or placeholder value fails closed everywhere except local dev, and
 * local dev gets a random per-process key instead of a known string.
 */

/** Values that ship in .env.example or older samples. Never valid outside local dev. */
const SAMPLE_VALUES = new Set([
  "dev-secret-change-me-dev-secret-change-me",
  "dev-admin",
  "demo",
]);

/** Placeholder shape used by .env.example, plus common "fill me in" values. */
const PLACEHOLDER = /^(replace[-_ ]?me|change[-_ ]?me|changeme|your[-_ ]|example|placeholder|todo|xxx+|<.*>)/i;

/** Local dev only: NODE_ENV is explicitly "development" and this is not any Vercel deployment (preview included). */
export function isLocalDev(env: NodeJS.ProcessEnv = process.env) {
  return env.NODE_ENV === "development" && !env.VERCEL_ENV && !env.VERCEL;
}

export function isPlaceholderSecret(value: string) {
  const v = value.trim();
  return SAMPLE_VALUES.has(v) || PLACEHOLDER.test(v) || /change-me|replace-me/i.test(v);
}

/**
 * Returns the configured secret, or null when it is missing or unsafe.
 * Outside local dev a placeholder or a value shorter than `minLength` is refused.
 */
export function readSecret(name: string, opts: { minLength?: number; env?: NodeJS.ProcessEnv } = {}): string | null {
  const env = opts.env ?? process.env;
  const value = (env[name] ?? "").trim();
  if (!value) return null;
  if (isLocalDev(env)) return value;
  if (isPlaceholderSecret(value)) return null;
  if (value.length < (opts.minLength ?? 1)) return null;
  return value;
}

let devKey: string | undefined;
/** Random per-process key for local dev when AUTH_SECRET is unset (sessions end on restart). */
function ephemeralDevKey() {
  devKey ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  return devKey;
}

/** The session signing key. Throws (fails closed) when missing or a placeholder outside local dev. */
export function authSecret(env: NodeJS.ProcessEnv = process.env): string {
  const s = readSecret("AUTH_SECRET", { minLength: 32, env });
  if (s) return s;
  if (isLocalDev(env) && !(env.AUTH_SECRET ?? "").trim()) return ephemeralDevKey();
  throw new Error("AUTH_SECRET is missing, too short, or a placeholder. Set a random value of at least 32 characters.");
}

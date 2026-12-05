/**
 * CRM mock for the LocalSiteKit demo. Runs on Cloudflare Workers, outside Vercel,
 * so quote requests cross a real network and trust boundary.
 *
 * Every API call must carry the site-builder project's Vercel OIDC token.
 * Production tokens get everything. Preview/development tokens (environment claim other
 * than "production") are confined to their own preview-lead: namespace with a 1-day TTL,
 * can't read production leads, and can't switch the outage flag.
 *   POST /leads            Idempotency-Key required. 201 new, 200 duplicate.
 *                          503 + Retry-After while an outage is switched on, or for any
 *                          single request that carries X-Simulate-Outage: 1 (the drill).
 *   GET  /leads            Latest leads as JSON.
 *   GET  /status           { outage: boolean }
 *   POST /admin/outage     body { on: boolean }. Auto-clears after 10 minutes.
 *   GET  /                 Public read-only view, names and phones masked (all demo data).
 *
 * Bindings: LEADS (KV); plain vars OIDC_ISSUER, OIDC_AUDIENCE, OIDC_PROJECT_ID.
 */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

// --- Caller auth: Vercel OIDC, no shared secret ------------------------------
// The Vercel app sends its short-lived OIDC token (signed by Vercel, RS256).
// We verify signature, issuer, audience, expiry and that it came from the
// site-builder project. Nothing to rotate, nothing to leak.
let jwksCache = { at: 0, keys: [] };
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

async function jwks(env) {
  if (Date.now() - jwksCache.at < 10 * 60 * 1000 && jwksCache.keys.length) return jwksCache.keys;
  const res = await fetch(`${env.OIDC_ISSUER}/.well-known/jwks`);
  const { keys } = await res.json();
  jwksCache = { at: Date.now(), keys };
  return keys;
}

// Returns { prod } for a valid token, or null. Only a token whose `environment`
// claim is exactly "production" gets production privileges. Preview and development
// deployments of the same project (and any token without the claim) get a sandbox:
// their own key prefix and short TTL, no production reads, no outage switch.
async function authorize(req, env) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
    if (header.alg !== "RS256") return null;
    const jwk = (await jwks(env)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const valid = claims.iss === env.OIDC_ISSUER && aud.includes(env.OIDC_AUDIENCE) && claims.exp > now - 30 && claims.project_id === env.OIDC_PROJECT_ID;
    return valid ? { prod: claims.environment === "production" } : null;
  } catch {
    return null;
  }
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const maskName = (n) => String(n || "").split(/\s+/).map((w, i) => (i === 0 ? w : `${w[0] || ""}.`)).join(" ");
const maskPhone = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 4 ? `•••-${d.slice(-4)}` : "•••"; };

async function listLeads(env, limit = 50, prefix = "lead:") {
  const { keys } = await env.LEADS.list({ prefix, limit: 1000 });
  const items = await Promise.all(keys.map((k) => env.LEADS.get(k.name, "json")));
  return items.filter(Boolean).sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : -1)).slice(0, limit);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const auth = url.pathname === "/" ? null : await authorize(req, env);
    const prod = Boolean(auth?.prod);
    const prefix = prod ? "lead:" : "preview-lead:";
    const ttl = prod ? 60 * 60 * 24 * 30 : 60 * 60 * 24;

    if (url.pathname === "/leads" && req.method === "POST") {
      if (!auth) return json({ error: "unauthorized" }, 401);
      const key = (req.headers.get("idempotency-key") || "").slice(0, 80);
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(key)) return json({ error: "Idempotency-Key header required" }, 400);
      // The outage switch is a production control; preview traffic neither sees nor trips it.
      if (prod && (await env.LEADS.get("flag:outage"))) return json({ error: "CRM temporarily unavailable" }, 503, { "retry-after": "20" });
      // Outage drill: the caller marks one workspace's requests so a reviewer can
      // watch retries without interrupting anyone else's leads. Checked after
      // auth, so only the verified Vercel project can ask for it.
      if (req.headers.get("x-simulate-outage") === "1") return json({ error: "CRM temporarily unavailable (drill)" }, 503, { "retry-after": "10" });
      const existing = await env.LEADS.get(`${prefix}${key}`, "json");
      if (existing) return json({ id: existing.id, duplicate: true }, 200);
      let body;
      try { body = await req.json(); } catch { return json({ error: "invalid JSON" }, 400); }
      const lead = {
        id: `crm_${crypto.randomUUID().slice(0, 8)}`,
        idempotencyKey: key,
        business: String(body.business || "").slice(0, 80),
        tenantSlug: String(body.tenantSlug || "").slice(0, 60),
        name: String(body.name || "").slice(0, 80),
        phone: String(body.phone || "").slice(0, 24),
        email: body.email ? String(body.email).slice(0, 120) : null,
        service: body.service ? String(body.service).slice(0, 80) : null,
        message: body.message ? String(body.message).slice(0, 1000) : null,
        createdAt: String(body.createdAt || ""),
        receivedAt: new Date().toISOString(),
      };
      await env.LEADS.put(`${prefix}${key}`, JSON.stringify(lead), { expirationTtl: ttl });
      return json({ id: lead.id, duplicate: false }, 201);
    }

    if (url.pathname === "/leads" && req.method === "GET") {
      if (!auth) return json({ error: "unauthorized" }, 401);
      return json({ leads: await listLeads(env, 50, prefix) });
    }

    if (url.pathname === "/status" && req.method === "GET") {
      if (!auth) return json({ error: "unauthorized" }, 401);
      return json({ outage: prod && Boolean(await env.LEADS.get("flag:outage")), drill: true });
    }

    if (url.pathname === "/admin/outage" && req.method === "POST") {
      if (!auth) return json({ error: "unauthorized" }, 401);
      if (!prod) return json({ error: "forbidden: production only" }, 403);
      const { on } = await req.json().catch(() => ({}));
      if (on) await env.LEADS.put("flag:outage", "1", { expirationTtl: 600 });
      else await env.LEADS.delete("flag:outage");
      return json({ outage: Boolean(on) });
    }

    if (url.pathname === "/" && req.method === "GET") {
      const [leads, outage] = await Promise.all([listLeads(env), env.LEADS.get("flag:outage")]);
      const rows = leads
        .map((l) => `<tr><td>${esc(new Date(l.receivedAt).toLocaleString("en-US", { timeZone: "America/Chicago" }))}</td><td>${esc(l.business)}</td><td>${esc(maskName(l.name))}</td><td>${esc(maskPhone(l.phone))}</td><td>${esc(l.service)}</td><td><code>${esc(l.id)}</code></td></tr>`)
        .join("");
      return new Response(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="5"><title>CRM mock</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e5e5e5;padding:8px;text-align:left}th{font-weight:600;color:#555}.pill{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;background:${outage ? "#fef3c7;color:#92400e" : "#dcfce7;color:#166534"}}</style>
<h1 style="font-size:20px;margin:0">Agency CRM <span style="color:#888;font-weight:400">(mock on Cloudflare Workers)</span></h1>
<p><span class="pill">${outage ? "Simulated outage: returning 503" : "Accepting leads"}</span> · ${leads.length} lead(s) · refreshes every 5s</p>
<div style="overflow-x:auto"><table><thead><tr><th>Received (CT)</th><th>Business</th><th>Name</th><th>Phone</th><th>Service</th><th>CRM id</th></tr></thead><tbody>${rows || '<tr><td colspan="6" style="color:#888">No leads yet</td></tr>'}</tbody></table></div>`,
        { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } },
      );
    }

    return json({ error: "not found" }, 404);
  },
};

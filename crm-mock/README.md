# CRM mock (Cloudflare Worker)

Stands in for the agency's real CRM so every lead crosses a real network boundary outside Vercel.
Deployed as `site-builder-crm-mock` on Cloudflare Workers (free plan) with one KV namespace bound as `LEADS`
and three plain variables. There is no shared secret: every call carries the Vercel app's OIDC token, and the
Worker verifies its signature against Vercel's JWKS, plus issuer, audience, expiry and `project_id`.

| Variable | Value |
| --- | --- |
| `OIDC_ISSUER` | `https://oidc.vercel.com/<team-slug>` |
| `OIDC_AUDIENCE` | `https://vercel.com/<team-slug>` |
| `OIDC_PROJECT_ID` | the Vercel project id of the site builder |

See the header of `worker.js` for the endpoints.

**Outage drill.** A `POST /leads` that carries `X-Simulate-Outage: 1` gets `503` with `Retry-After: 10`. The app
sends that header only for the workspace that started a drill (`lib/crm.ts`), so one reviewer can watch the
workflow retry without interrupting anyone else. The header is checked after auth, so only the verified Vercel
project can ask for it.

After changing `worker.js`, redeploy it with the same KV binding and variables (pasting the file into the
Worker's editor in the Cloudflare dashboard keeps them). Until then the app notices that `/status` doesn't
report `drill: true` and fails the drilled attempts itself, labeling them "simulated in the app" in the timeline.

The older `POST /admin/outage {"on":true}` switch still exists and affects every caller; the app no longer uses it.

**Preview vs production.** Only a token whose `environment` claim is `production` gets production privileges.
Preview and development deployments of the same project (and tokens without the claim) are confined to a
`preview-lead:` namespace with a one-day TTL: they can post and read their own leads, can't read production
leads, don't see or trip the production outage flag, and get `403` on `POST /admin/outage`. Redeploy the Worker
for this to take effect.

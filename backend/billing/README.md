# FEAT-20 — optional billing service

This Next.js service stores only billing orders and placements in a separate PostgreSQL database. JobHot's ASP.NET Core API and MariaDB remain authoritative for employer identity, role, active status and job ownership. The PHP API is not supported. The Vite app is unchanged unless `VITE_BILLING=true` is present at build time.

## Run from this directory (Node 22)

1. `npm ci`. Create a dedicated PostgreSQL database and put `DATABASE_URL` in a local `.env`. Run `npx drizzle-kit push` against that new database. Keep the database private and back it up before schema changes.
2. `npm run build && npm run start` on port 3000. With **no JOBHOT_API_BASE**, `/billing` is an isolated browser demo with fixture jobs and simulated purchases only. `node --test smoke.mjs` exercises that mode against localhost. Never use the demo as a public service.
3. For integration, set **all** the following server variables and restart. With an API but no Stripe settings, real purchases are disabled, never simulated.
   - `JOBHOT_API_BASE`: absolute trusted .NET base including `/api/v1`, no trailing slash, e.g. `http://127.0.0.1:8082/api/v1`. Do not point this at an untrusted host: the employer's bearer is forwarded for `/me` and `/employer/jobs`. Use TLS outside loopback.
   - `BILLING_ORIGIN`: public JobHot origin including scheme, no trailing slash (local Vite example `http://localhost:5173`).
   - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`: Stripe server credentials for the same mode. Start with test credentials. Enable card payments in VND. Forward `checkout.session.completed` and `checkout.session.async_payment_succeeded` to `/api/webhook` with unmodified request body and Stripe-Signature header. For local testing use `stripe listen --forward-to localhost:3000/api/webhook` and its signing secret. No redirect grants credits.
4. In the repository root, set `VITE_BILLING=true` and optionally `BILLING_SERVER=http://127.0.0.1:3000` for the Vite proxy, then `npm run dev`. Use the **same origin** as the logged-in employer. In production route `/billing`, `/_next/*`, `/plan0.webp`, `/plan1.webp`, `/plan2.webp`, `/api/billing`, `/api/featured` and `/api/webhook` to this service ahead of the SPA fallback. Keep `/api/v1` on ASP.NET. Forward Authorization and never cache private responses. Rate-limit checkout and auth at the ingress.

## Behavior and rollout checks

- Prices in `src/catalog.ts` are proposed VND amounts. Plans are prepaid, non-renewing, either 30 days or 12 × 30 days with 20% off. No overlapping purchase or mid-term changes. Free retains existing employer features. Pro grants 3 seven-day placements per period; Business grants 12 fourteen-day placements. Annual credits are available upfront. Placements end at plan expiry or when the job is no longer public. Closing a job doesn't restore the credit. Search ranks matching promoted jobs first, preserving existing order per group. The homepage newest jobs and API pagination remain unchanged.
- Before enabling: verify an employer can cancel and retry Stripe Checkout, pay, return to the dashboard, spend a credit and view a receipt. Replay the same event and check expiry does not change. Check seeker denial, a second employer's isolation, the sponsored label in matching search, and disappearance on expiry. Use separate test and live databases. Reconcile refunds and disputes manually; no automatic revocation or tax invoicing. Only Stripe is integrated.

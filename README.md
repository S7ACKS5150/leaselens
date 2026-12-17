# LeaseLens

**Neutral, mobile-only move-in & move-out rental condition verification** for renters **and** landlords / property management companies (PMCs).

LeaseLens guides a room-by-room photo walk-through on a phone, stamps every photo with a UTC timestamp, optional GPS fix, condition tag and notes, computes a real **SHA-256** hash of each original image on the device, collects **dual touch signatures** (tenant + landlord/PMC), locks the report with a combined SHA-256 **report seal**, and produces a downloadable **PDF Condition Report**.

> **Billing model:** flat per-turnover or per-unit portfolio fees, billed **outside** the security deposit. LeaseLens never holds, deducts, or touches security deposit funds.
>
> **Disclaimer:** The 50-state deposit directory is a general informational reference, **not legal advice**.

## Features (MVP)

| Feature | Where |
| --- | --- |
| Turnover setup (Move-In / Move-Out, address, unit, state, lease dates, both parties) + role switcher (Renter / Landlord) | `src/pages/SetupPage.tsx`, `src/components/Layout.tsx` |
| Shareable invite link (carries turnover details, unicode-safe base64url) + invite code + JSON export/import between devices | `src/lib/invite.ts`, `src/pages/JoinPage.tsx` |
| Guided room-by-room capture: 6 default rooms + custom rooms, rear camera capture, optional GPS, UTC time, condition tag (Good / Pre-existing Wear / Damage Noted), notes | `src/pages/RoomPage.tsx`, `src/lib/image.ts` |
| On-device SHA-256 of every original image file and of signatures (Web Crypto) | `src/lib/hash.ts` |
| Move-out side-by-side move-in vs move-out comparison per room | `src/pages/ComparePage.tsx` |
| Dual signature pads (pointer/touch canvas), lock & seal with combined SHA-256 + timestamp, seal verification | `src/components/SignaturePad.tsx`, `src/pages/SignPage.tsx`, `src/lib/seal.ts` |
| Client-side PDF report (jsPDF, lazy-loaded): details, findings, thumbnails, UTC/GPS, hashes, signatures, seal, footer "Verified by LeaseLens — Manage your first 10 unit turnovers free" | `src/lib/pdf.ts` |
| 50 states + DC security deposit return-deadline quick reference (searchable, per-state pages) | `src/data/stateDepositRules.ts`, `src/pages/StatesPage.tsx` |
| Offline-capable installable PWA | `public/manifest.webmanifest`, `public/sw.js` |
| On-device persistence (IndexedDB via `idb-keyval`) — works with $0 setup | `src/lib/storage.ts` |
| Offline-first Supabase cloud sync between landlord & tenant phones (status badge + "Sync now"), cloud pull by invite code (`/join?invite=CODE`) | `src/lib/supabaseSync.ts`, `src/components/SyncBadge.tsx` |
| Supabase schema + invite-code RPCs + RLS + Storage policies | `supabase/schema.sql` |
| Cloudflare Worker: 30-day move-out reminders + Stripe webhook | `workers/moveout-reminders/` |

## Local development

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc -b
npm test           # vitest run
npm run build      # typecheck + production build to dist/
npm run preview
```

Camera capture and geolocation require HTTPS (or localhost). On iPhone/Android, open the deployed URL and use **Add to Home Screen** to install.

## 5-minute $0 deployment guide

### 1. Cloudflare Pages (frontend, free)
1. Push this repo to GitHub (already at `S7ACKS5150/leaselens`).
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick `leaselens`.
3. Build settings: **Framework preset:** Vite · **Build command:** `npm run build` · **Output directory:** `dist`.
4. **Environment variables for cloud sync** (optional — without them the app stays fully local/offline):
   In the Pages project → **Settings → Variables and Secrets** (or **Environment variables**), add for **Production** (and Preview if wanted):

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://<your-project-ref>.supabase.co` (Supabase → Project Settings → API / Data API → Project URL) |
   | `VITE_SUPABASE_ANON_KEY` | the project's **anon / public** key (never the `service_role` key) |

   Vite inlines `VITE_*` variables **at build time**, so redeploy (Deployments → Retry deployment) after adding or changing them.
   For local dev, copy `.env.example` to `.env.local` and fill in the same two values.
5. Deploy. `public/_redirects` routes all SPA paths to `index.html`; `public/_headers` sets security headers.
   CLI alternative: `npx wrangler pages deploy dist --project-name leaselens`.

### 2. Supabase Free (database, auth, storage)
1. Create a free project at supabase.com.
2. SQL Editor → paste the whole `supabase/schema.sql` and click **Run**. It is self-contained and safe to re-run: tables + indexes, sealed-report immutability triggers, invite-code RPCs (`ll_push_turnover`, `ll_pull_turnover`, `ll_pull_by_invite`), RLS enabled on all public tables, and the private `leaselens-evidence` Storage bucket with SELECT/INSERT policies gated by the `x-ll-invite` header (UPDATE policy denies overwrites; no DELETE policy).
3. Copy the Project URL and **anon/public** key for the frontend (see step 1.4); keep the **service role key** only in the Worker secrets.
4. No auth setup is needed: access is capability-based — the random 8-character invite code unlocks exactly one turnover. Anonymous users have no direct table access.

### Cloud sync behavior
- Every local save is written to IndexedDB first, then pushed to Supabase in the background (debounced). Failures never block local work.
- The turnover page shows **Synced to cloud**, **Syncing…**, **Offline / Local only**, or **Sync error** with a **Sync now** retry button.
- The other party opens the invite link (or `/join?invite=CODE`, or types the code on the Join screen) and receives the full turnover including rooms, hashed photos, signatures and seal.
- Merge rules: rooms/photos are unioned, the first signature per party wins, and sealed reports are never modified. Pulled photos/signatures are checked against their stored SHA-256 and pulled sealed reports must pass seal verification.

### 3. Cloudflare R2 / Workers Free (photos + automation)
1. Optional: create an R2 bucket `leaselens-evidence` (free tier: 10 GB storage, no egress fees) instead of Supabase Storage.
2. Reminders worker:
   ```bash
   cd workers/moveout-reminders
   npm install
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put RESEND_API_KEY        # optional email provider (free tier)
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   npx wrangler deploy
   ```
   The cron trigger runs daily at 14:00 UTC and emails tenants/landlords ~30 days before `lease_end`.

### 4. Stripe (flat fees, outside the deposit)
1. Create Products/Prices: **Per-turnover report** (e.g. $25–$49) and **Portfolio** (e.g. $2.50/unit/month).
2. Use Payment Links or Checkout; add metadata `organization_id`, `turnover_id`, `kind` (`per_turnover` | `portfolio_unit`).
3. Add webhook endpoint `https://<worker>.workers.dev/stripe/webhook` for `checkout.session.completed` and `invoice.paid`. The Worker verifies the Stripe signature and records the event in `billing_events`.
4. Never route security deposit money through LeaseLens.

## Tests

`npm test` covers: SHA-256 utility against NIST test vectors, report seal determinism/tamper-evidence, 50-state + DC dataset completeness, IndexedDB persistence + invite encoding, PDF generation including the viral-loop footer, and Supabase sync (payload mapping, local-only fallback when env vars are missing, invite-code cloud pull with a mocked client).

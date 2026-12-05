# Design: moving from Supabase to an all-Cloudflare stack ("Option B")

Status: **proposal, not approved**. Nothing in the PRD or build plans changes until the owner approves this.
Date: 2026-12-05. Prices checked on this date (sources at the end). Prices are in **USD**.

## 1. Decisions already made (by the owner)

| Topic | Decision |
|---|---|
| Deliverable | This design and cost document first. PR #2 (Phase 0) stays open and unchanged until the switch is approved. |
| Sign-in | **Cloudflare Access with email one-time PIN**, replacing Supabase magic link. |
| Email sender | Not needed. Access sends the PIN emails itself. |
| Workers plan | **Free plan.** |

## 2. What replaces what

| Today (Supabase) | Cloudflare replacement | Notes |
|---|---|---|
| Auth: magic link | **Cloudflare Access**, one-time PIN (Zero Trust free plan, ≤ 50 users) | No sign-in code of our own. The app reads the verified email from the Access JWT (`Cf-Access-Jwt-Assertion`) and checks its signature. |
| Postgres + Row-Level Security | **D1** (SQLite) plus an **authorization module in the API Worker** | RLS has no D1 equivalent. Every permission rule becomes tested TypeScript that every query must go through. |
| RPCs (`join_household`, `leave_household`, `move_item`) | Worker endpoints using **`db.batch()`** | D1 batches run atomically. There are no interactive transactions, so each multi-step change becomes one batch of conditional statements. |
| Storage: private covers bucket | **R2** `covers` bucket, private | Uploads and downloads both go through the Worker, which checks permission first. Covers are ~300 KB, so there's no need for presigned URLs. |
| Edge Function `musicbrainz-lookup` | Route `/api/lookup` in the same Worker | `handler.ts` (already runtime-neutral) is reused as-is. Only `index.ts` changes. |
| Throttle (per isolate; Phase 1 planned a database throttle) | One D1 row claimed with a conditional `UPDATE` | Same idea as Phase 1's database throttle. |
| pg_cron trash purge | **Cron Trigger** on the Worker | Daily. |
| Keep-alive worker (Phase 0 Task 7) | **Removed** | D1 doesn't pause. The cron becomes the purge and backup job. |
| Weekly backup to R2 | Cron: D1 export → private R2 `backups` bucket | D1 also has built-in point-in-time restore (Time Travel). |
| Search (trigram + unaccent) | Client-side search over the local copy | Under 500 items, and Phase 4 already keeps a full local copy in Dexie. If needed, use SQLite FTS5 instead. |
| Static hosting | Cloudflare Pages (unchanged), or Workers static assets | See open question Q2. |

### Architecture

```
Browser (React + Vite PWA: unchanged UI, barcode, photo prep, Dexie)
   │  same-origin fetch('/api/...'), with the Access session cookie
   ▼
Cloudflare Access (one-time PIN) ── blocks anyone who isn't on the allow-list
   ▼
API Worker (+ static assets)
   • verifies the Access JWT → email → users row
   • authz module (the old RLS rules) → D1 queries / db.batch()
   • /api/photos/:id  → R2 covers (permission-checked, cache headers)
   • /api/lookup      → MusicBrainz (User-Agent, 1.1 s throttle, 10 s timeout)
   • cron: trash purge (daily), backup (weekly)
   ▼                 ▼                 ▼
  D1 (data)     R2 covers + backups   MusicBrainz / Cover Art Archive
```

## 3. Sign-in and invites with Access

- **Access application:** covers the app's hostname. The policy is: *Allow, emails in list "music-tracker-users"*. Session length is to be decided (Q4).
- **First sign-in:** Access shows its PIN page, emails a code, then sets a cookie. On its first request with a new email, the Worker creates a `users` row.
- **Invites:** this changes from the PRD.
  - Before, invites were **links**. Now the household owner types the invitee's **email**.
  - The Worker then adds that email to the Access list through the Cloudflare API, using a scoped API token stored as a Worker secret. It also creates a `household_invites` row that is single-use and expires after 48 hours.
  - The invitee opens the link, signs in with a PIN, and the join completes.
  - Revoking or letting an invite expire removes the email from the list, but only if the person never joined.
- **Leaving:** the email stays on the list, because they still have a personal collection. Removing a user entirely is an owner/admin action.
- **Limit:** 50 users on the free plan. Unknown people can't sign in, so they can't use up seats.

**PRD changes this forces:**
- Open sign-up is not possible. Everyone is invited by email.
- "Google/Apple sign-in later" moves into Access settings. Access supports Google and Apple as identity providers on the same free plan, but this needs checking.

## 4. Impact on work already done (Phase 0, PR #2)

| Phase 0 task | Impact |
|---|---|
| 1 Scaffold, CI | Small. Drop the Supabase env vars. The `edge-functions` CI job becomes a Worker test job (`@cloudflare/vitest-pool-workers`, which runs local D1 and R2 with no Docker). |
| 2 Theme, shell, routes | None. |
| 3 Supabase config, env, client, ping migration | **Replace.** `wrangler.jsonc` with D1/R2 bindings, a first D1 migration, and a `fetch`-based API client instead of supabase-js. |
| 4 Barcode | None. `_shared/barcode.ts` is runtime-neutral. |
| 5 Photo prep | None. Only the upload target changes, in Phase 1. |
| 6 MusicBrainz lookup | Small. Keep `handler.ts`, write a Worker `index.ts`, and move `_shared` to `worker/shared` (or similar). |
| 7 Keep-alive worker | **Remove.** Replaced by the cron in the API Worker. |
| 8 Cloud setup and device tests | **Rewrite** the owner steps. The device tests stay. |

Roughly 3 of the 8 tasks need rework, and 4 are untouched.

## 5. Impact on the plans

- **PRD:** rewrite sections 4 (architecture), 4.1 (data model, from Postgres to SQLite types), the RLS summary (from database policies to the authz module), 4.3 (cost), 6 (final settings) and the sign-in and invite rows in the decisions and edge-case tables.
- **Phase 1 plan:** largely rewritten. The UI tasks (grid/list, sort/filter, add flow screens, condition picker, trash UI) carry over with small changes. All tasks that touch auth, schema, RLS, pgTAP, storage, Edge Functions and the purge job get rewritten.
- **Phases 2–4** (not written yet): planned for Cloudflare from the start. Phase 2 (households) gets the most extra work, because every permission rule is now application code with its own tests.

## 6. Risks to test with a short spike before committing

1. **Installed PWA on iPhone:** when the Access session expires, the PIN page must work inside the installed app. Offline browsing from Dexie should still work, with sync waiting until sign-in.
2. **Access on the production `*.pages.dev` hostname:** check it can be protected the same way as a custom domain. If not, use Workers static assets on `*.workers.dev`, or buy a domain (~US$10.46 a year).
3. **Free-plan 10 ms CPU per request:** JWT verification and D1 queries should fit easily, but measure them. Image work stays in the browser.
4. **Atomicity of `leave_household`, ownership transfer and `move_item`** as single `db.batch()` calls: prove it with tests.
5. **Email security scanners using up PINs:** a known Access issue. Usually fine for personal mailboxes.

## 7. Monetary cost

### Your expected usage
Under 500 items, a handful of users, ~500 covers × ~300 KB ≈ 150 MB, a database of a few MB, and maybe a few thousand requests a day at most.

| Service | Free allowance | Your usage | Monthly cost |
|---|---|---|---|
| Workers (API + cron), Free plan | 100,000 requests/day, 10 ms CPU each | Far below | **$0** |
| D1, Free plan | 5 GB storage (500 MB per database), 5 M rows read/day, 100 k rows written/day | A few MB, far below | **$0** |
| R2, Standard | 10 GB-month, 1 M Class A ops, 10 M Class B ops per month; egress free | ~150 MB of covers + ~150 MB of photo backup + small DB dumps ≈ 0.3–0.5 GB | **$0** |
| Access (Zero Trust Free) | Up to 50 users | A household or two | **$0** |
| Pages / static assets | Free | – | **$0** |
| Email for sign-in | Sent by Access | – | **$0** |
| Domain | Not required (`*.pages.dev` / `*.workers.dev`) | – | **$0** (optional ~US$10.46 a year for a .com) |
| **Total** | | | **$0 a month** |

### Compared with staying on Supabase (corrected)

The owner's Supabase account **already has 2 active free projects**, which is the free-plan limit. A third project, for this app, can't be another free project. The realistic Supabase options:

| Supabase option | Monthly cost | Notes |
|---|---|---|
| Upgrade the existing organization to **Pro** | **≈ $45** | $25 plan + 3 projects × ~$10 Micro compute − $10 compute credit. Assumes the 2 existing projects are in the same organization. |
| New organization on **Pro**, with only this app | **≈ $25** | $25 plan + ~$10 Micro compute − $10 credit. |
| Pause one existing free project | $0 | Frees a slot, but that other project goes offline. |

**All-Cloudflare: $0 a month.** So at this app's size, the switch **saves about $25–45 a month (≈ $300–540 a year)**. It also removes project pausing and the keep-alive job, gives about 10× more free photo storage, and puts everything with one vendor.

**One-off requirement:** R2 must be enabled on the Cloudflare account, which requires a payment method on file, even when usage stays within the free tier. Nothing is charged while you stay under the allowances above.

### When costs would start

| Trigger | What happens | Cost |
|---|---|---|
| More than 50 people signing in | Access free plan limit | A paid Zero Trust plan, charged per user (price to be confirmed when it becomes relevant) |
| Over 100,000 API requests in a day, or over the D1 daily caps | On the free plan, requests **fail until 00:00 UTC**. No charge. | Optional Workers Paid, **$5 a month** (10 M requests and 25 B D1 row reads included) |
| Photos past 10 GB (~30,000 covers) | R2 storage | **$0.015 per GB-month** above 10 GB (e.g. 20 GB of photos ≈ $0.15 a month) |
| D1 database past 500 MB | Free-plan per-database cap | Workers Paid, $5 a month (5 GB included, then $0.75 per GB-month) |

None of these is realistic for a private collection of under 500 items.

## 8. Open questions for the owner (to answer before any plan rewrite)

- **Q1.** Approve the switch, stay on Supabase (Pro at ~$25–45 a month, or pause another project), or run the spike in section 6 first?
- **Q2.** Hosting: keep Cloudflare Pages plus a separate API Worker, or one Worker serving both the static app and the API (simpler: same origin and one deploy)?
- **Q3.** What happens to PR #2: merge it as-is and rework in a follow-up, or rework Tasks 3, 6, 7 and 8 on the branch before merging?
- **Q4.** How long an Access session lasts before asking for a new PIN (for example 1 week, 1 month)?
- **Q5.** Invites by email instead of open links: OK?
- **Q6.** Should photo backups to the `backups` bucket continue, or rely on R2's own durability plus the weekly D1 export?

## Sources (checked 2026-12-05)

- Cloudflare D1 pricing and limits: [Cloudflare pricing](https://www.cloudflare.com/pricing.md), [DEV: what counts as a row written](https://dev.to/signops/cloudflare-d1-free-tier-limits-what-counts-as-a-row-written-d6e), [flarelog D1 pricing](https://flarelog.dev/cloudflare-d1-pricing)
- Cloudflare R2 pricing: [R2 pricing docs](https://developers.cloudflare.com/r2/pricing), [Nubbo R2 free tier](https://nubbo.app/articles/cloudflare-r2-free-tier/)
- Cloudflare Workers pricing: [mecanik.dev Workers pricing](https://mecanik.dev/en/posts/cloudflare-workers-pricing/), [cloudhim free plan limits](https://www.cloudhim.com/cloudflare/cloudflare-workers-free-plan-limits)
- Cloudflare Access free plan and one-time PIN: [Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md), [One-time PIN docs](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/)
- Domain price: [Cloudflare Registrar](https://www.cloudflare.com/products/registrar/), [domaindetails cheapest registrars](https://domaindetails.com/registrars/cheapest)
- Supabase plans, for comparison: [Supabase pricing](https://supabase.com/docs/pricing), [Supabase pricing (markdown)](https://supabase.com/pricing.md), [Your monthly invoice](https://supabase.com/docs/guides/platform/your-monthly-invoice)

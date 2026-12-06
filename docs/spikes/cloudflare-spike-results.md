# Cloudflare spike – results

Answers the risks in section 6 of `docs/cloudflare-migration.md` (branch `docs/cloudflare-migration-design`).
Plan: `docs/superpowers/plans/2026-12-05-cloudflare-spike.md`.

Test URL: https://music-collection-tracker-spike.<your-subdomain>.workers.dev/spike/cloudflare
Access session duration used for the test: 15 minutes
Global session timeout used for the test: 15 minutes

Expiry test setup (do both, or the test proves nothing):
- Set the Access application's **Session Duration** to 15 minutes.
- Also set Zero Trust → Settings → Authentication → **Global session timeout** to 15 minutes. The default (24 h) silently re-issues app tokens through `<team>.cloudflareaccess.com` without asking for a PIN.
- An iOS standalone (home-screen) app has its own cookie jar, separate from Safari: sign in inside the installed app.

Team domain format: `ACCESS_TEAM_DOMAIN` must be `https://<team>.cloudflareaccess.com`, with `https://` and no trailing slash. Otherwise the API fails closed with `access_not_configured`.

Troubleshooting: a "rejected your sign-in" message right after the PIN means the Worker rejected the token. Check Workers Logs for `access_auth_failed` (the reason/claim tells you whether AUD or team domain is wrong).

## Setup checks
| Check | Result |
|---|---|
| `npm run cf:migrate:remote` applied `0001_spike_schema.sql` | OK (needed `npm ci` first, so the project-local wrangler is installed) |
| R2 bucket `covers` exists, public access **off**, no r2.dev URL, no custom domain | OK. `wrangler r2 bucket dev-url get covers`: "Public access via the r2.dev URL is disabled". `domain list`: no custom domains |
| `npm run cf:deploy` printed the workers.dev URL | OK |
| Before Access: `/api/health` → `{"ok":true}`, `/api/me` → `{"error":"access_not_configured"}` | |
| Access enabled on the workers.dev route; policy = your email only; login method = One-time PIN | Policy verified: reusable `spike-owner-only`, Allow, Include Emails = owner only, 15 min, global session 15 min. Login method: One-time PIN only, verified |
| After setting the vars and redeploying: a private window shows the Access PIN page, not the app | OK |
| `/api/me` without Access (e.g. `curl https://…workers.dev/api/me`) is blocked by Access (redirect/403), never reaches the app | OK |
| Right after enabling Access: `curl -sI https://<url>/api/me` gives an Access redirect (302) or a 403 | OK |
| Real D1 guard text: `npx wrangler d1 execute music-collection-tracker-spike --remote --config workers/api/wrangler.jsonc --command "INSERT INTO batch_guard (ok) SELECT 0"` fails. Record the error and confirm it contains `CHECK constraint failed: ok = 1` (`isGuardFailure` in `workers/api/src/batchGuard.ts` depends on that text) | OK. Remote error: `CHECK constraint failed: ok = 1: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_CHECK) [code: 7500]`. Contains the text `isGuardFailure` matches. The command also needs `--config workers/api/wrangler.jsonc` when run from the repo root |
| Any dashboard label that differed from the plan | Yes. Worker pages now use tabs (Observability, Issues, Domains, Access, Settings), with no "Domains & Routes". Access is enabled from the Worker's **Access** tab → "Protect this Worker behind Access" → Scope **All traffic** (the default, "Previews only", leaves production public). Pre-configured policies are only "Cloudflare account" and "Email domain", so a reusable policy `spike-owner-only` (Allow, Include Emails = owner, 15 min) was created under Zero Trust → Access controls → Policies and selected. Team domain and AUD were taken from Zero Trust. Runtime variables appear in Settings but must not be edited there (`wrangler deploy` overwrites them from `wrangler.jsonc`) |

## 1. Access sign-in and the installed iPhone PWA
| Case | Device / iOS version | What happened | OK? |
|---|---|---|---|
| Safari tab: open URL → PIN page → enter PIN → `/spike/cloudflare` shows "Signed in as …" | | | |
| Add to Home Screen: icon is the record icon, title "Records" | iPhone, installed app | Icon and title look right | OK |
| Installed app opens **standalone** (page shows "Display mode: standalone (installed app)", no Safari bars) | iPhone, installed app | Page shows "Display mode: standalone (installed app)" | OK |
| First open of the installed app: is the PIN page shown inside the app window, or does it bounce to Safari? Does the PIN flow end back inside the app? | iPhone, installed app | PIN page opened inside the app window | OK |
| Manifest loads under Access (`crossorigin="use-credentials"`): Safari Web Inspector → Network shows `manifest.webmanifest` 200, not a redirect; standalone + icon both work | iPhone, installed app | Not checked in Web Inspector. Indirect evidence: standalone mode and the icon both work | Partly |
| Session expiry, app **open**: wait > 15 min, tap "Create test item" → "Your sign-in has expired" alert appears? (Note whether it came from an opaqueredirect, the "server rejected your sign-in" message, or something else, e.g. a plain `401: http_error`: Web Inspector → Network) | iPhone, installed app | "Your sign-in has expired" box with a "Sign in again" button appeared | OK |
| Session expiry: tap "Sign in again" → PIN page → back on `/spike/cloudflare` inside the app? | iPhone, installed app | A new PIN was requested, and it ended back on `/spike/cloudflare` inside the app | OK |
| Session expiry, app **closed**: reopen the installed app after > 15 min → what is shown? Can you sign in without leaving the app? | iPhone, installed app | A new sign-in page is shown | OK |
| Session expiry: the already-uploaded cover still shows (browser cache, `private, max-age=86400`)? | iPhone, installed app | Not checked separately | Not tested |
| **Offline** (airplane mode), installed app, session valid: what is shown? (No service worker yet: expect an offline error; record it) | iPhone, installed app | Page does not load (Safari's "cannot open the page"). Expected: no service worker yet | Expected |
| **Offline**, session expired: what is shown? | iPhone, installed app | Not tested | Not tested |
| Session expiry with a cover already showing: reload the image (pull to refresh, or open it in a new tab). Does it show a broken image or the "Sign in again" state? The page has no image error handler yet. | iPhone, installed app | Pull to refresh shows the "Sign in again" box | OK |
| Back online after expiry: does the app recover with one sign-in? | iPhone, installed app | Not tested | Not tested |
| After the app session expired: was a PIN requested, or was it a silent re-auth through `<team>.cloudflareaccess.com`? | iPhone, installed app | A PIN was requested (no silent re-auth) | OK |
| Rejected-sign-in message right after the PIN? (Means the Worker rejected the token: see Workers Logs `access_auth_failed`.) | iPhone, installed app | Never seen | OK |
| Android Chrome (optional): install + expiry behave the same? | iPhone, installed app | Not tested (optional) | Not tested |

## PIN emails
| Check | Result |
|---|---|
| Time from "Send me a code" to the email arriving (3 tries) | About 1–2 minutes |
| Sender address and spam folder? | Sender is Cloudflare. Landed in the inbox, not spam |
| Does any mailbox scanner use up the code (code "already used" on first try)? Mailbox provider: | No. No code was "already used" on the first try. Mailbox provider: Gmail |
| Code works when typed on the phone while the email was opened on another device? | Yes |

## 2. All-or-nothing household changes (D1)
Evidence is the local test suite (`npm run test:worker`, `workers/api/test/households.test.ts`), run against D1 in workerd:
| Check | Result |
|---|---|
| Member leave / owner leave with auto-transfer / last-member delete: success paths pass | Pass. `households.test.ts`: 15/15 on local D1 in workerd (2026-12-05) |
| A failure injected at **every** position of each batch leaves every row unchanged | Pass. `households.test.ts`: 15/15 on local D1 in workerd (2026-12-05) |
| Stale plan (someone joined after planning) is refused by the guard, nothing changes | Pass. `households.test.ts`: 15/15 on local D1 in workerd (2026-12-05) |
| Owner deleting themselves without a transfer is refused by the invariant guard | Pass. `households.test.ts`: 15/15 on local D1 in workerd (2026-12-05) |
| CI `worker` job green on the PR | |

## 3. CPU time per request (Workers Free plan, limit 10 ms)
How to read it:
1. Load `/spike/cloudflare` 10 times, upload 3 covers and view each one. Wait about 2 minutes for logs to arrive.
2. Go to Cloudflare dashboard → **Workers & Pages** → `music-collection-tracker-spike` → **Observability** (Workers Logs). Open the **Invocations** view (or the Events/Query builder).
3. Filter on the request URL, once for each endpoint below. Open each invocation and read **CPU Time**. In the query builder the field is `$workers.cpuTimeMs`, next to `$workers.wallTimeMs`. Note the first request after a deploy separately, as the cold start.
4. Cross-check the worker's **Metrics** tab, "CPU time" chart (P50/P99). Check that the invocation outcome is never `exceededCpu`.

| Endpoint | Cold CPU ms | Warm CPU ms (median / max of ≥ 5) | Wall ms (median) | Outcome errors? |
|---|---|---|---|---|
| `GET /api/me` | range 0–5 (cold/warm not split) | | | |
| `POST /api/spike/items` | range 2–3 (cold/warm not split) | | | |
| `PUT /api/items/:id/photo` (~300 KB JPEG) | 11 ms was the cold first request after deploy (includes the Access JWKS fetch and key import), outcome `ok`. Other uploads 2–11, ~100 KB prepared cover. Watch item: the cold upload sits at the 10 ms limit | | | |
| `GET /api/items/:id/photo` | range 2–3 (cold/warm not split) | | | |
| Static asset (e.g. `/`): Worker not invoked? (`run_worker_first` only for `/api/*`) | Not invoked: no Observability invocations for `/` or static files | | | |
| (Optional) `PUT` of a near-10 MB JPEG (see below) | | | | |

Optional near-10 MB upload: `curl -X PUT -H 'Content-Type: image/jpeg' --cookie 'CF_Authorization=<cookie from the browser>' --data-binary @big.jpg https://<url>/api/items/<id>/photo`. Copy the `CF_Authorization` cookie from a desktop browser (DevTools → Application/Storage → Cookies) or from Safari's Web Inspector (Storage → Cookies) while signed in. Treat it like a password: don't paste it anywhere or commit it. `<id>` is the "Test item" id shown on the page. Use a real JPEG close to 10 MB.

## 4. Photo upload and view via R2
| Case | Result |
|---|---|
| iPhone camera photo (HEIC) → prepared → uploaded → shown back from `/api/items/:id/photo` | |
| iPhone library photo → same | |
| Prepared size (KB) and upload time shown on the page | Desktop browser: prepared 100 KB in 902 ms, uploaded in 1015 ms |
| R2 dashboard: object under `covers/<itemId>/<uuid>.jpg`, bucket **not** public | |
| Response headers on the image (Web Inspector): `Cache-Control: private, max-age=86400`, `Content-Type: image/jpeg` | |
| Replacing the photo leaves one object for the item in R2 | |
| Opening `/api/items/<id>/photo` while signed in as a second allowed email (if you add one) → 404 | |

## Decision
- Access + installed PWA acceptable? **Yes, with one change to consider.** Sign-in, expiry and re-sign-in all stay inside the installed app. But every expiry costs a 1–2 minute wait for the PIN email, so the real app should use a longer Access session than the 15 minutes used for testing (for example 1–7 days).
- D1 batches give the atomicity we need? **Yes.** A failure injected at every position leaves every row unchanged (local D1), and the real D1 returns the `CHECK constraint failed: ok = 1` text that `isGuardFailure` relies on.
- Free-plan CPU headroom: **Enough.** Warm requests take 0–5 ms. A photo PUT peaked at 11 ms once, as the cold first request after a deploy, and still ended `ok`. Keep an eye on it. If it becomes a problem, stream the upload straight to R2 or move to Workers Paid ($5/month).
- R2 covers through the Worker OK? **Yes**, on desktop. The iPhone camera (HEIC) and library uploads are not yet recorded.
- **Go / no-go: Go**, provided the iPhone camera upload works. The stack costs $0/month, against about $25–45/month for Supabase Pro. What follows from it:
  - PR #2 (Phase 0) needs Tasks 3, 7 and 8 reworked for Cloudflare.
  - The PRD and the Phase 1 plan must be rewritten for Workers, D1, R2 and Access.
  - Choose a production Access session length.
  - Deploying from GitHub is deferred until after this decision.
Notes for the decision, so the go/no-go doesn't overclaim:
- `move_item` (design §6.4) was not spiked. It is a single-statement update, or is planned for Phase 1/2.
- §6.2 (Access on `*.pages.dev`) is answered by choosing Workers static assets on workers.dev. pages.dev was not tested.
- §6.1's offline browsing from Dexie with sync waiting is not testable yet: there is no service worker or Dexie in the spike.
- Logged, not fixed: revoked users can still see cached covers for up to 24 h (`private, max-age=86400`). Treat this as a Phase 2 permission-design item.

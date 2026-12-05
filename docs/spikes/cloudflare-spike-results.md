# Cloudflare spike – results

Answers the risks in section 6 of `docs/cloudflare-migration.md` (branch `docs/cloudflare-migration-design`).
Plan: `docs/superpowers/plans/2026-12-05-cloudflare-spike.md`.

Test URL: https://music-collection-tracker-spike.<your-subdomain>.workers.dev/spike/cloudflare
Access session duration used for the test: 15 minutes

## Setup checks
| Check | Result |
|---|---|
| `npm run cf:migrate:remote` applied `0001_spike_schema.sql` | |
| R2 bucket `covers` exists, public access **off**, no r2.dev URL, no custom domain | |
| `npm run cf:deploy` printed the workers.dev URL | |
| Before Access: `/api/health` → `{"ok":true}`, `/api/me` → `{"error":"access_not_configured"}` | |
| Access enabled on the workers.dev route; policy = your email only; login method = One-time PIN | |
| After setting the vars and redeploying: a private window shows the Access PIN page, not the app | |
| `/api/me` without Access (e.g. `curl https://…workers.dev/api/me`) is blocked by Access (redirect/403), never reaches the app | |
| Any dashboard label that differed from the plan | |

## 1. Access sign-in and the installed iPhone PWA
| Case | Device / iOS version | What happened | OK? |
|---|---|---|---|
| Safari tab: open URL → PIN page → enter PIN → `/spike/cloudflare` shows "Signed in as …" | | | |
| Add to Home Screen: icon is the record icon, title "Records" | | | |
| Installed app opens **standalone** (page shows "Display mode: standalone (installed app)", no Safari bars) | | | |
| First open of the installed app: is the PIN page shown inside the app window, or does it bounce to Safari? Does the PIN flow end back inside the app? | | | |
| Manifest loads under Access (`crossorigin="use-credentials"`): Safari Web Inspector → Network shows `manifest.webmanifest` 200, not a redirect; standalone + icon both work | | | |
| Session expiry, app **open**: wait > 15 min, tap "Create test item" → "Your sign-in has expired" alert appears? (Note whether it came from an opaqueredirect, a 401, or something else: Web Inspector → Network) | | | |
| Session expiry: tap "Sign in again" → PIN page → back on `/spike/cloudflare` inside the app? | | | |
| Session expiry, app **closed**: reopen the installed app after > 15 min → what is shown? Can you sign in without leaving the app? | | | |
| Session expiry: the already-uploaded cover still shows (browser cache, `private, max-age=86400`)? | | | |
| **Offline** (airplane mode), installed app, session valid: what is shown? (No service worker yet: expect an offline error; record it) | | | |
| **Offline**, session expired: what is shown? | | | |
| Session expiry with a cover already showing: reload the image (pull to refresh, or open it in a new tab). Does it show a broken image or the "Sign in again" state? The page has no image error handler yet. | | | |
| Back online after expiry: does the app recover with one sign-in? | | | |
| Android Chrome (optional): install + expiry behave the same? | | | |

## PIN emails
| Check | Result |
|---|---|
| Time from "Send me a code" to the email arriving (3 tries) | |
| Sender address and spam folder? | |
| Does any mailbox scanner use up the code (code "already used" on first try)? Mailbox provider: | |
| Code works when typed on the phone while the email was opened on another device? | |

## 2. All-or-nothing household changes (D1)
Evidence is the local test suite (`npm run test:worker`, `workers/api/test/households.test.ts`), run against D1 in workerd:
| Check | Result |
|---|---|
| Member leave / owner leave with auto-transfer / last-member delete: success paths pass | |
| A failure injected at **every** position of each batch leaves every row unchanged | |
| Stale plan (someone joined after planning) is refused by the guard, nothing changes | |
| Owner deleting themselves without a transfer is refused by the invariant guard | |
| CI `worker` job green on the PR | |

## 3. CPU time per request (Workers Free plan, limit 10 ms)
How to read it:
1. Load `/spike/cloudflare` 10 times, upload 3 covers and view each one. Wait about 2 minutes for logs to arrive.
2. Go to Cloudflare dashboard → **Workers & Pages** → `music-collection-tracker-spike` → **Observability** (Workers Logs). Open the **Invocations** view (or the Events/Query builder).
3. Filter on the request URL, once for each endpoint below. Open each invocation and read **CPU Time**. In the query builder the field is `$workers.cpuTimeMs`, next to `$workers.wallTimeMs`. Note the first request after a deploy separately, as the cold start.
4. Cross-check the worker's **Metrics** tab, "CPU time" chart (P50/P99). Check that the invocation outcome is never `exceededCpu`.

| Endpoint | Cold CPU ms | Warm CPU ms (median / max of ≥ 5) | Wall ms (median) | Outcome errors? |
|---|---|---|---|---|
| `GET /api/me` | | | | |
| `PUT /api/items/:id/photo` (~300 KB JPEG) | | | | |
| `GET /api/items/:id/photo` | | | | |
| Static asset (e.g. `/`): Worker not invoked? (`run_worker_first` only for `/api/*`) | | | | |

## 4. Photo upload and view via R2
| Case | Result |
|---|---|
| iPhone camera photo (HEIC) → prepared → uploaded → shown back from `/api/items/:id/photo` | |
| iPhone library photo → same | |
| Prepared size (KB) and upload time shown on the page | |
| R2 dashboard: object under `covers/<itemId>/<uuid>.jpg`, bucket **not** public | |
| Response headers on the image (Web Inspector): `Cache-Control: private, max-age=86400`, `Content-Type: image/jpeg` | |
| Replacing the photo leaves one object for the item in R2 | |
| Opening `/api/items/<id>/photo` while signed in as a second allowed email (if you add one) → 404 | |

## Decision
- Access + installed PWA acceptable? (yes / no / with changes):
- D1 batches give the atomicity we need? (yes / no):
- Free-plan CPU headroom (worst warm ms vs 10 ms):
- R2 covers through the Worker OK? (yes / no):
- **Go / no-go for the Cloudflare switch**, and anything the PRD/plan rewrite must change:

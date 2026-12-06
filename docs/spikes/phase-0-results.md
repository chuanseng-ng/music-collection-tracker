# Phase 0 – real-device results

Test URL: https://music-collection-tracker.<your-subdomain>.workers.dev
Runbook: `docs/superpowers/plans/2026-12-06-phase-0-cloudflare-rework.md`, Task 4.
Access application session: 1 week. Global session timeout: 1 week.

Required for Phase 0: the setup checks, the MusicBrainz lookup and the cover upload sections. Barcode scanning
and photo preparation need no backend; they were never run, so run them in the same session (Q3).

## Production setup checks
| Check | Result |
|---|---|
| `npx wrangler d1 create music-collection-tracker` printed a `database_id` (committed in `workers/api/wrangler.jsonc`) | OK. `database_id` committed in 1992322 |
| `npm run cf:migrate:remote` applied `0001_initial_schema.sql` | OK |
| R2 `mct-covers` exists. `npx wrangler r2 bucket dev-url get mct-covers`: public access via r2.dev disabled. `npx wrangler r2 bucket domain list mct-covers`: no custom domains | OK, private |
| R2 `mct-backups` exists, same checks, and is not bound to the Worker | OK, private, not bound |
| `npm run cf:deploy` printed `https://music-collection-tracker.<subdomain>.workers.dev` | OK |
| Before Access: `/api/health` → `{"ok":true}`, `/api/me` → `{"error":"access_not_configured"}` | OK |
| Worker → **Access** tab → "Protect this Worker behind Access", Scope **All traffic** | |
| Reusable policy `mct-users`: Allow, Include → Emails = owner's email only. No "Email domain" or "Cloudflare account" policy attached | |
| Login methods on the application: One-time PIN only | |
| Application session duration 1 week; Zero Trust global session timeout 1 week | |
| Right after enabling Access: `curl -sI <url>/api/me` → 302 to `<team>.cloudflareaccess.com`, or 403; never an app response | OK |
| After the vars commit and redeploy: a private window shows the PIN page; `/spike/cloudflare` shows "Signed in as …" | |
| Worker Settings: no preview URLs; no Cron Triggers | |
| Any dashboard label that differed from the runbook | |

## Barcode scanning (/spike/scan)
| Device / browser | Decoder used (native/zxing) | CD barcode read? | Vinyl barcode read? | Time to detect | Notes |
|---|---|---|---|---|---|
| iPhone (model, iOS version) / Safari | | | | | |
| Android (model, version) / Chrome | | | | | |
| Desktop / Chrome + webcam | | | | | |
| Camera permission denied → manual entry works? | | | | | |
| Photo-of-barcode fallback works? | | | | | |
| UPC-E (short 8-digit barcode): text returned by native and by zxing, and is it expanded to the right 12-digit UPC-A? | | | | | |
| Leaving the page mid-scan turns the camera light off | | | | | |

## Cover photo preparation (/spike/photo)
| Device | Input (type, size) | Output size (px, KB) | Output EXIF = no? | Orientation correct? | Time |
|---|---|---|---|---|---|
| iPhone – camera HEIC | | | | | |
| iPhone – library photo | | | | | |
| Android – camera JPEG | | | | | |
| Desktop – large JPEG/PNG | | | | | |

Network tab during compression: every request goes to this site's own origin (the compression worker script is `/assets/browser-image-compression-*.js`, never `cdn.jsdelivr.net`): 

## MusicBrainz lookup (/spike/lookup), now `GET /api/lookup` on the Worker
| Case | Result |
|---|---|
| Common CD barcode | |
| Vinyl barcode (UPC-A, 12 digits) | |
| Old record, text search only | |
| Cassette text search | |
| Two quick searches → second throttled ~1 s | |
| Empty / invalid input shows the server's message (not "check your connection") | |
| Workers Logs: CPU time of a `/api/lookup` request (waiting on MusicBrainz doesn't count); any `exceededCpu`? | |

## Cover upload via R2 (/spike/cloudflare)
| Case | Device | Result |
|---|---|---|
| "Create test item", then **iPhone camera photo (HEIC)** → prepared → uploaded → shown back from `/api/items/:id/photo` | | |
| iPhone library photo → same | | |
| Android camera JPEG → same (optional) | | |
| Prepared size (KB), prepare time and upload time shown on the page (HEIC case) | | |
| R2 dashboard: one object under `covers/<itemId>/<uuid>.jpg` in `mct-covers`; replacing the photo still leaves one | | |
| Image response headers: `Cache-Control: private, max-age=86400`, `Content-Type: image/jpeg` | | |
| Workers Logs: CPU time of the HEIC upload `PUT` (cold and warm); any `exceededCpu`? | | |

## Spike teardown (only after every required row above is OK)
| Resource | Deleted? |
|---|---|
| Worker `music-collection-tracker-spike` | |
| D1 `music-collection-tracker-spike` | |
| R2 bucket `covers` (emptied first) | |
| Spike Access application (`music-collection-tracker-spike` workers.dev) and the `spike-owner-only` policy | |
| Maintenance worker `music-collection-tracker-maintenance` and any Supabase project, if either was ever created | |

## Decisions for Phase 1
- Anything that failed above, and the chosen fix:

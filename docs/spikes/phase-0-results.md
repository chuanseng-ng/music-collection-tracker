# Phase 0 – real-device spike results

Test URL: https://music-collection-tracker.pages.dev (or the PR preview URL)

## Cloud setup checks
| Check | Result |
|---|---|
| `supabase db push --remote` applied the ping migration | |
| `musicbrainz-lookup` Edge Function deployed and answers `/spike/lookup` | |
| Maintenance worker cron shown in Cloudflare → Settings → Triggers | |
| Worker log shows `{"job":"maintenance","ping":"ok"}` | |
| Preview deploy for this PR loads | |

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

## MusicBrainz lookup (/spike/lookup)
| Case | Result |
|---|---|
| Common CD barcode | |
| Vinyl barcode (UPC-A, 12 digits) | |
| Old record, text search only | |
| Cassette text search | |
| Two quick searches → second throttled ~1 s | |
| Empty / invalid input shows the server's message (not "check your connection") | |

## Decisions for Phase 1
- Anything that failed above, and the chosen fix:

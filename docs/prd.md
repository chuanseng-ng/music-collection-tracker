# Music Collection Tracker
### Feasibility, PRD and architecture: v0.3 (Cloudflare switch)
*Repo: `chuanseng-ng/music-collection-tracker` · 2026-12-06*

---

## 0. Decisions log (your answers)

| Topic | Decision |
|---|---|
| Users | You + invited family/friends |
| Collections | **Mix:** each person has a personal collection and can belong to **several** shared households |
| Household permissions | Members can add and edit; **only the household owner can delete** |
| Item ownership | Every shared item shows **"owned by"**. Items can **move** between personal and shared collections |
| Member leaves household | **Owner decides** what happens to that member's items |
| Owner leaves | Ownership **passes automatically to the longest-standing member**. If the owner is the last member: **warning, then the household is deleted** and items go back to their owners' personal collections |
| Personal collection visibility | **Each person chooses** private or visible (read-only) to their households |
| Formats | Vinyl (LP/EP/7"/10"/12"), CD (incl. SACD), Cassette, Other (MiniDisc, 8-track, Blu-ray audio…) |
| Adding records | Barcode scan + search by artist/title, **manual entry as a fallback** |
| Cover-photo recognition (AI) | **Later version** |
| Lookup database | **MusicBrainz** (+ Cover Art Archive) |
| Photos | **Front cover only**, 1 per item. If you haven't taken one, **use the MusicBrainz cover art** |
| Details per item | Basics (artist, title, format, genre, year, label) + condition + personal (purchase date/price/place, location, notes, tags) |
| Condition | **Goldmine scale**, media and sleeve graded separately |
| Genres | **From the lookup**, editable |
| Sort/filter | Artist, format, genre, year/decade, title, label, date added, owner, condition |
| Extras | **Wishlist**: personal **and** household |
| Duplicates | Warn if it's already **in my collection** or **in my households**, but allow adding anyway |
| Deleting | **Trash, 30 days** |
| Offline | **Browse and add offline**, including **queued cover photos** |
| Device | Phone and desktop equally |
| Size | Under 500 items |
| Sign-in | ~~**Magic link** now; Google/Apple later~~ *Superseded 2026-12-06: see "Sign-in (2026-12-06)" below* |
| Joining | ~~**Invite link**~~ *Superseded 2026-12-06: see "Invites (2026-12-06)" below* |
| Locale | English, **SGD** default; choosing a currency per user comes later |
| Stack | ~~**React + Vite (TypeScript) on Cloudflare Pages + Supabase**~~ *Superseded 2026-12-06: see "Backend switch (2026-12-06)" below* |
| Photo storage | ~~**Supabase Storage** (approved)~~ *Superseded 2026-12-06: see "Cover photos (2026-12-06)" below* |
| Visual style | **Retro record shop** |
| Budget / timeline | Flexible / no rush |
| Builder | Claude builds; you review |
| **Backend switch (2026-12-06)** | **Go: from Supabase to Cloudflare.** React + Vite (TypeScript) PWA, unchanged. **One Worker** serves the static app (Workers static assets) and `/api/*` |
| **Database (2026-12-06)** | **D1** (SQLite) |
| **Cover photos (2026-12-06)** | A **private R2 bucket**, served **only through the Worker** after an access check |
| **Sign-in (2026-12-06)** | **Cloudflare Access with One-time PIN** (Zero Trust Free, at most **50 users**). **No open sign-up** |
| **Access session (2026-12-06)** | **1 week**; the global session timeout is also **1 week**. Access protects the whole Worker (**"All traffic"**); the policy is **Allow, Include = an email list** |
| **Invites (2026-12-06)** | **By email.** The household owner types the invitee's email; the Worker adds it to the Access allow-list (Cloudflare API, narrowly scoped API token stored as a Worker secret) and creates a **single-use invite that expires in 48 hours**. ~~The invitee signs in with a PIN and the join completes. Revoking or expiry removes the email from the list **only if the person never joined**.~~ *(Join and revoke rules superseded 2026-12-06: see "Invite link", "Joining" and "Invite clean-up" below.)* Leaving a household keeps the email on the list (they still have a personal collection) |
| **Hosting (2026-12-06)** | New **production** Worker, D1 database and R2 bucket on **`*.workers.dev`**. No custom domain. The `-spike` resources are deleted once production works |
| **Cost (2026-12-06)** | **$0/month** on the free plans. Optional fallback: **Workers Paid, $5/month**, if CPU becomes a problem |
| **Backups (2026-12-06)** | R2's own durability + a **weekly D1 export**. Covers are **not** copied to a backup bucket |
| **Leave rules (2026-12-06)** | Unchanged PRD rules, as built in the spike: owner leaves → ownership passes to the earliest `joined_at`, ties to the lowest user id; last member leaves → household deleted, items back to their owners' personal collections; ~~member leaves → their items stay in the household, labelled with `former_member_name`~~ *(superseded 2026-12-06: see "Member leaves (2026-12-06)" below)* |
| **Photo access (2026-12-06)** | ~~A personal item's photo: **its owner only**.~~ *(Superseded 2026-12-06: see "Photo visibility" below.)* A household item's photo: **current members only**; former members lose access |
| **Old code (2026-12-06)** | Remove the Supabase code (`supabase/`, supabase-js, keep-alive, the edge-functions CI job). The `/spike/*` pages stay until Phase 1 replaces them |
| **Known limitation (2026-12-06)** | After access is revoked, cached covers can stay visible for up to **24 h** (`Cache-Control: private, max-age=86400`). Logged for Phase 2 |
| **Deploys (2026-12-06)** | **Manual** (`npm run cf:deploy`) for now. Deploying from GitHub is deferred |
| **Sign-in methods (2026-12-06)** | **One-time PIN only for v1.** Google/Apple sign-in is revisited after v1, if waiting for PINs annoys people |
| **Invite link (2026-12-06)** | After typing the email, the owner gets an **invite link with Share/Copy** and sends it however they like (WhatsApp, SMS…). **The app sends no email** |
| **Joining (2026-12-06)** | **The invitee confirms.** After signing in they see "Join *Household*?" with **Accept** and **Decline**. Decline leaves them with a personal collection only |
| **Invite clean-up (2026-12-06)** | On revoke or expiry, the email is removed from the Access list ~~**only if that invite added it**~~ *(refined 2026-12-06: see "Email removal" below)*. The app records, per invite, whether the email was already on the list. Expired invites are cleaned up by the **daily cron job** (the same one as the trash purge) |
| **Removing a person (2026-12-06)** | v1: the owner (admin) does it **in the Cloudflare dashboard**: remove the email from the Access list and revoke the session. Data clean-up is a **documented manual step**. No in-app admin screen |
| **App access without a household (2026-12-06)** | The admin adds the email **by hand in the dashboard**. No in-app "invite to the app" feature |
| **User cap (2026-12-06)** | The app counts the allow-list and **refuses new invites at 50**, with a clear "user limit reached" message |
| **Weekly export (2026-12-06)** | A weekly Worker cron reads every table and writes **one JSON file** to the backups bucket. **Keeps 8 weeks**, deletes older files. **No extra API token** |
| **R2 buckets (2026-12-06)** | **`mct-covers`** and **`mct-backups`**. The spike's `covers` bucket is deleted once production works |
| **Photo visibility (2026-12-06)** | **A photo follows its item's visibility:** whoever can see the item can see its cover, including items in a personal collection set to "visible to my households". The Worker checks this on every photo request |
| **Sort and search (2026-12-06)** | **In the browser.** The app loads the whole collection and sorts and searches it with `Intl.Collator`, the same approach as Phase 4's local copy |
| **PIN timing hint (2026-12-06)** | "The sign-in code can take 1–2 minutes to arrive; check spam" goes in the **invite message** and in the app's **help and "sign-in expired" box**. No Access branding |
| **Mail scanners (2026-12-06)** | A known risk, **no fallback in v1** (Gmail tested fine). An affected person can use another email address |
| **Offline after expiry (2026-12-06)** | **Phase 4 starts with a small spike** proving the installed app opens offline from the service worker after the session expires. If it can't, decide then |
| **Workers Paid trigger (2026-12-06)** | Move to Workers Paid ($5/month) if Observability ever shows an **`exceededCpu`** outcome or a request that fails for lack of CPU |
| **Email removal (2026-12-06)** | On revoke or expiry, the email is removed from the Access list **only if that invite added it and nothing else needs the email**: no other pending invite for it, no household membership and no items |
| **Unanswered invite (2026-12-06)** | If the invitee signed in but never accepted or declined and the invite expires, the daily job removes the email from the Access list **and deletes the empty account**, but only if the user has no items and no household membership. If they added anything, they keep access |
| **Forwarded invite links (2026-12-06)** | **Only the invited email can accept** an invite link. Anyone else who opens it can't join |
| **Member leaves (2026-12-06)** | **The owner's choice stays:** "return to the member's personal collection" or "keep in the household, labelled with the former member's name". Phase 2 builds "return" too (the spike built only "keep") |

**Left out for now:** AI cover recognition, data export, Google/Apple sign-in, choosing other currencies, value/price tracking, loan tracking, stats, pressing details (catalog number, runout, colour vinyl). The data model leaves room for all of them.

---

## 1. Feasibility verdict

✅ **Practical, feasible and sensible for this scope.** Under 500 items, a small group of known users and front-cover-only photos make this a small-to-medium app. Everything it needs is free (Cloudflare Workers, D1, R2 and Zero Trust free plans, MusicBrainz free API). A Cloudflare spike (`docs/spikes/cloudflare-spike-results.md`) proved sign-in in the installed iPhone app, all-or-nothing household changes in D1, CPU headroom on the free plan and covers served from R2.

The hard parts, each covered below:
1. **Permissions:** personal and shared collections, owner-only delete, per-person visibility, and ownership transfer. D1 has no row-level security, so **every rule is application code in the Worker, with a test for each**.
2. **Offline adding with queued photos**, and syncing without duplicates or lost edits.
3. **Barcode scanning on iPhone Safari**, which has no built-in barcode API, so it needs a fallback library.

---

## 2. PRD

### 2.1 Problem
You and the people around you own vinyl, CDs and tapes spread across homes. Nobody knows exactly what they own or what the household owns, which leads to duplicate buys and "who has that record?" Spreadsheets don't show covers and can't be shared well.

### 2.2 Goals (v1)
- Add a record in **≤ 30 s** on a phone (scan → confirm → optional cover photo).
- Browse personal and household collections as a **cover grid**, and sort/filter by the agreed fields.
- Know **who owns what** in a shared household.
- Check "do I/we already own this?" **with no signal** in a record shop.

### 2.3 Non-goals (v1)
Marketplace, prices or value, social or public profiles, streaming, native apps, export, AI cover recognition, loan tracking, stats.

### 2.4 Concepts
- **User:** invited by email (or added by the admin in the Cloudflare dashboard); signs in with a **one-time PIN** emailed by Cloudflare Access. A user row is created on their first request.
- **Collection:** either a user's **personal** collection (one per user, created automatically) or a **household** collection.
- **Household:** a group with one **owner** and members. A user can be in several households.
- **Release:** album details from MusicBrainz, cached and shared between all users.
- **Item:** a physical copy. It belongs to one collection, has an **owner (a person)** and a **status**: `owned` or `wishlist`, and can be in the trash.

### 2.5 Features

**F1 – Sign-in & profile**
- Sign-in through **Cloudflare Access**: the person types their email on the Access page, receives a **one-time PIN** by email and enters it. PIN is the only sign-in method in v1. Only emails on the allow-list can sign in; there is **no open sign-up**. A session lasts **1 week**, then a new PIN is needed.
- The app's help and its "sign-in expired" box say: "The sign-in code can take 1–2 minutes to arrive; check spam".
- Someone who should have only a personal collection (no household) is added by the admin, by hand, in the Cloudflare dashboard. There is no in-app "invite to the app".
- A profile holds display name and visibility of the personal collection (`private` / `visible to my households`).
- *Done when:* a new invited user signs in with a PIN and lands in an empty personal collection with an onboarding prompt.

**F2 – Households & invites**
- Create a household (you become the owner). **Invite by email:** the owner types the invitee's email. The app adds it to the sign-in allow-list and creates a **single-use invite that expires after 48 hours**. The owner then gets an **invite link with Share/Copy** and sends it however they like (WhatsApp, SMS…); the app sends no email. The suggested invite message includes "The sign-in code can take 1–2 minutes to arrive; check spam".
- The invitee opens the link, signs in with a PIN and sees **"Join *Household*?" with Accept and Decline**. Accept joins them as a member; Decline leaves them with a personal collection only. Either way the invite is used up.
- **User cap:** the app counts the allow-list and refuses new invites once it holds 50 emails, with a clear "user limit reached" message.
- Owner can revoke unused invites, remove members and rename the household. Revoking an invite, or letting it expire, removes the email from the allow-list **only if that invite added it **and** nothing else needs the email: no other pending invite for it, no household membership and no items** (the app records whether the email was already on the list).
- **Unanswered invite:** if the invitee signed in but never answered "Join *Household*?" and the invite expires, the daily job removes the email and deletes the empty account, but only if they have no items and no household membership. If they added anything, they keep access.
- **Only the invited email can accept** an invite link; anyone else who opens it can't join.
- **Member leaves or is removed:** the owner is asked what to do with that member's items: *return them to the member's personal collection* or *keep them in the household* (the item stays labelled with the former member's name). Both options are built in Phase 2. The member's email stays on the allow-list, because they still have a personal collection.
- **Owner leaves:** ownership passes automatically to the member with the earliest `joined_at`. If no members remain, show a warning, then delete the household. Its items go back to their owners' personal collections and the wishlist is discarded.
- *Done when:* a second account joins through an email invite (link → PIN → Accept), and owner transfer and the last-member delete work as described.

**F3 – Add item**
- **Barcode scan** → MusicBrainz lookup → pick from candidates → choose the collection (personal or one of your households) and status (owned/wishlist).
- **Search** by artist/title → same flow.
- **Manual** entry when nothing is found or you're offline.
- **Duplicate check** across your personal collection and every household you belong to, with a message like "Already in *Family* (owned by Mum, CD)". You can add anyway.
- *Done when:* a known barcode goes from scan to saved in ≤ 4 taps.

**F4 – Cover photo**
- One front-cover photo per item, taken with the camera or picked from the library. Optional square crop.
- On the device: HEIC → JPEG, fix rotation, **remove EXIF/GPS**, resize to max 1600 px, ~300 KB.
- If there's no photo, use the Cover Art Archive image. If that's missing too, show a retro placeholder sleeve with the artist initials.
- Offline photos are stored on the device and uploaded later.

**F5 – Browse, sort, filter, search**
- Cover grid (default) and list view, on phone and desktop.
- Collection switcher: My collection / each household / **All** (everything you can see, combined).
- Sort: artist (proper sort name, "Beatles, The"), title, year, decade, format, genre, label, date added, owner, condition. Each can be ascending or descending, with a stable tie-break (artist → year → title).
- Filters: format, genre, decade, label, owner, condition, status (owned/wishlist).
- Search across artist/title/label/notes/tags, ignoring accents ("Bjork" → "Björk").
- The view state is saved in the URL.

**F6 – Item detail & edit**
- Fields: artists (one or more), title, format + quantity (e.g. 2×LP), genres (from lookup, editable), label, year, condition (media + sleeve, Goldmine M/NM/VG+/VG/G+/G/F/P), purchase date / price (SGD) / place, storage location, notes, tags.
- Move between collections (the item's owner, or the household owner). Change status between wishlist and owned ("I bought it").

**F7 – Wishlist**
- Personal and household wishlists, using the same item model with `status=wishlist`.
- "Got it" turns a wishlist item into an owned item.

**F8 – Trash**
- Deleting moves an item to the trash for 30 days, then it's permanently deleted along with its photo.
- In a household, only the owner can delete or empty the trash. Members can see the trash, and the owner can restore items.

**F9 – Offline (PWA)**
- Installable app. A local copy of every visible collection (data + thumbnails) is stored on the device.
- Add or edit offline; changes go into a queue (photos included) and sync when back online.
- If the sign-in session has expired, browsing the local copy still works; queued changes wait until the person signs in again.

### 2.6 Success measures
- Collection fully catalogued (≈500 items) without anyone giving up.
- Median add time ≤ 30 s.
- No lost offline adds and no duplicate records created by sync.

---

## 3. Edge cases

### Households & permissions
| Case | Handling |
|---|---|
| Member tries to delete a shared item | Delete button hidden. The Worker's authorization module refuses too, so it can't be bypassed: the browser never reaches D1 or R2 directly. |
| Member edits an item owned by someone else | Allowed (your rule). Record `updated_by` so it's visible who changed it. |
| Moving a shared item to a personal collection | Only the item's owner or the household owner can do it, and only into the **item owner's** personal collection. |
| Member leaves while owning shared items | Owner gets a prompt: return or keep. If the owner doesn't answer, items stay with a "former member" label. Items kept in the household are no longer visible to the former member, photos included. |
| Owner leaves, two members joined at the same second | Tie-break by user ID (lowest wins), so the result is always the same. |
| Owner is the last member | Double confirmation → household deleted → items go to their owners' personal collections; trash and wishlist are discarded. |
| Two household changes at the same moment (e.g. someone joins while the owner leaves) | Each change runs as one all-or-nothing D1 batch that re-checks what it read first. If anything changed, the whole batch is refused and nothing changes; the person retries. |
| Invite sent to the wrong email | Owner revokes it. The email is removed from the allow-list if that invite added it and nothing else needs it (no other pending invite, membership or items). |
| Invitee not signed in yet | Opening the invite link shows Access's PIN page first; after the PIN, the invitee sees "Join *Household*?" with Accept and Decline. |
| Invitee declines | They stay signed in with a personal collection only; the invite is used up. |
| Invite link forwarded to someone else | The invite is for the typed email. Someone not on the allow-list can't sign in at all; someone who is signed in with a different email can't accept it: **only the invited email can accept** (owner decision). |
| Invite expires (48 h) or is revoked before use | The invite can no longer be used. The daily cron job cleans up expired invites. The email is removed from the allow-list **only if that invite added it **and** nothing else needs the email: no other pending invite for it, no household membership and no items**, so nobody who was already on the list, is in a household or has a collection is locked out. |
| Invitee signed in but never accepted or declined, and the invite expires | The daily job removes the email and deletes the empty account, but only if the user has no items and no household membership (and the removal rule above allows it). If they added anything, they keep access. |
| Two invites for the same email (e.g. from two households) | Revoking or expiring one doesn't remove the email while the other is still pending, or once the person has joined a household or added items. |
| Someone not invited tries to sign in | Access refuses: only allow-listed emails get in. There is no open sign-up, so strangers can't use up seats. |
| 50-user cap (Zero Trust Free) | The app counts the allow-list and refuses new invites at 50, with a clear "user limit reached" message. Going past 50 would need a paid Zero Trust plan. |
| User is invited while already a member | No-op, with "You're already in *Family*". |
| Personal collection switched back to private | Household members lose access immediately (enforced by the Worker); their offline copies are removed on next sync. |
| Removing a person from the app entirely | v1: the admin removes the email from the Access list and revokes the session in the Cloudflare dashboard. Data clean-up is a documented manual step: it follows the owner-leaves rules for each household, then personal items and photos are deleted. No in-app admin screen. |

### Data & lookups
| Case | Handling |
|---|---|
| One barcode → several MusicBrainz releases | Candidate list with cover, year, country, format. |
| Barcode not found / old vinyl with no barcode | Search by text → manual entry. |
| MusicBrainz rate limit (~1 request/s) or outage | Requests go through a server-side proxy (the Worker's `/api/lookup`) that rate-limits and caches. If it's down, use manual entry with "Retry lookup later". |
| Same album on LP and CD, or two copies | Allowed. The duplicate warning shows format and owner. |
| "The …" artist names, accents, non-Latin scripts | `sort_name` from MusicBrainz (editable); accent-insensitive search; Unicode-aware sorting. |
| Several artists / "Various Artists" | Artists stored as an ordered list; sort uses the first artist; VA grouped under "Various". |
| Titles with numbers ("10,000 Days" vs "1999") | Numeric-aware ("natural") sorting. |
| Missing year/genre/label | Sorted last; filters get an "Unknown" option. |
| Genres from MusicBrainz are messy or missing | Show the top tags as suggestions; user edits. Values are normalised (trimmed, case-insensitive). |
| Cassette / MiniDisc / 8-track have poor MusicBrainz coverage | Manual entry is a first-class path. |
| Editing details that came from MusicBrainz | Saved on the item; the shared release cache is not changed. |

### Photos
| Case | Handling |
|---|---|
| iPhone HEIC, very large files, sideways photos | Fixed on the device before upload. |
| GPS in photos | EXIF removed on the device. |
| Upload interrupted / app closed | Queued in IndexedDB and retried; the item shows a "photo pending" badge. |
| Replacing a photo | Old file deleted after the new upload succeeds. |
| Non-image or oversized file | Type allow-list + 10 MB limit checked on the device and again in the Worker, which also checks the file's first bytes. |
| Who can see a photo | Covers are in a private R2 bucket with no public URL. **A photo follows its item's visibility:** whoever can see the item can see its cover. The Worker checks this on every photo request: a household item's photo for current members only; a personal item's photo for its owner, and for people in the owner's households when the collection is "visible to my households". Anyone else gets "not found". |
| Access removed while a cover is cached on a device | **Known limitation, logged for Phase 2:** the browser may keep showing an already-loaded cover for up to 24 h (`Cache-Control: private, max-age=86400`). |
| Cover Art Archive has no image | Retro placeholder sleeve. |

### Offline & sync
| Case | Handling |
|---|---|
| Item added offline, synced twice | IDs are created on the device (UUID), so re-sending changes nothing (idempotent). |
| Two people edit the same item, one offline | Detect it with `updated_at`/version, then show both versions side by side and the person picks, field by field. Unresolved conflicts wait in "Sync issues". |
| Offline add to a household you've since been removed from | Sync rejects it; the item is moved to your personal collection with a notice. |
| Offline edit of an item that was deleted or trashed meanwhile | Notice: "This item was deleted by the owner". Option to re-add it to your personal collection. |
| Duplicate check while offline | Runs against the local copy; checked again on sync. |
| iPhone doesn't support background sync | Sync runs when the app opens or reconnects, and from a manual "Sync now" button. |
| Phone storage cleared by the browser | Request persistent storage; show a warning if there are unsynced changes. |
| Offline, and the sign-in session has expired | Intended: browsing the local copy and adding offline still work; queued changes wait; sync resumes after one PIN sign-in. Not yet proven (the spike had no service worker or local copy). **Phase 4 starts with a small spike** proving the installed app opens offline from the service worker after expiry. If it can't, decide then. |

### Sign-in (Cloudflare Access)
| Case | Handling |
|---|---|
| PIN email is slow | It takes about **1–2 minutes** (measured in the spike; sender is Cloudflare, it landed in the inbox). The PIN page is Cloudflare's (no branding), so the app can't add its own resend button or cooldown; the person asks Access for a new code. The hint "The sign-in code can take 1–2 minutes to arrive; check spam" is in the invite message and in the app's help and "sign-in expired" box. The 1-week session keeps PIN requests rare. |
| A mail security scanner uses up the PIN before the person does | A known risk, usually fine for personal mailboxes (none seen with Gmail in the spike). The person asks for a new code. **No fallback in v1**; someone affected can use another email address. |
| Session expires inside the installed iPhone app | **Proven in the spike:** the app shows "Your sign-in has expired" with a "Sign in again" button; the PIN page opens inside the app window and returns to the same page inside the app. Reopening the app after expiry shows the PIN page, also inside the app. |
| Session expires while the app is open | The next request shows the same "Sign in again" box (with the 1–2 minute hint); no silent re-sign-in, because the global session also lasts 1 week. |
| Someone opens the app's URL without signing in | Access blocks every request, including the static app and `/api/*`; nothing reaches the Worker. |

### General
| Case | Handling |
|---|---|
| Camera permission denied / no camera | File picker + type the barcode digits. |
| iOS Safari has no `BarcodeDetector` | `zxing-wasm` fallback. |
| Empty collection | Onboarding: "Scan your first record". |
| Trash item restored after 29 days | Allowed. The cleanup job only deletes items deleted more than 30 days ago. |
| Free-plan CPU limit hit | If Observability ever shows an `exceededCpu` outcome or a request that fails for lack of CPU, move to Workers Paid ($5/month). |

---

## 4. Architecture

```
┌──────────── Client: React + Vite + TypeScript (PWA) ─────────────┐
│ • React Router, TanStack Query, Tailwind (retro theme)            │
│ • fetch-based API client: same-origin /api/*, Access cookie       │
│ • Dexie/IndexedDB: local copy of collections + outbox queue       │
│ • vite-plugin-pwa (Workbox): app shell + thumbnail cache          │
│ • Barcode: BarcodeDetector → zxing-wasm fallback                  │
│ • Image prep in a Web Worker: HEIC→JPEG, rotate, strip EXIF, resize│
└───────────────────────────────┬──────────────────────────────────┘
                                │ HTTPS, *.workers.dev (one origin)
┌───────────────────────────────▼──────────────────────────────────┐
│ Cloudflare Access (One-time PIN, 1-week session, "All traffic")   │
│ • Allow: emails on the allow-list; everyone else is blocked       │
└───────────────────────────────┬──────────────────────────────────┘
┌───────────────────────────────▼──────────────────────────────────┐
│ One Worker                                                        │
│ • static assets: the built app (served without running the code) │
│ • /api/*: verify the Access token → email → users row             │
│ • authorization module (every permission rule, tested)            │
│ • household changes: one db.batch() each, with batch_guard        │
│ • /api/items/:id/photo → R2 covers (access-checked)               │
│ • /api/lookup → MusicBrainz (User-Agent, throttle, cache)         │
│ • invites → Access allow-list (Cloudflare API, scoped token)      │
│ • cron: purge + invite clean-up (daily), JSON export (weekly)     │
└──────┬─────────────────┬──────────────────┬───────────────────┬──┘
       ▼                 ▼                  ▼                   ▼
  D1 (SQLite)     R2 mct-covers +       MusicBrainz API +   Cloudflare API
                  mct-backups (private) Cover Art Archive   (Access list)
```

**Why**
- **One Worker, one origin.** The app and `/api/*` are served from the same `*.workers.dev` address, so there is no cross-origin setup, and one manual deploy (`npm run cf:deploy`) ships both. Static files don't run the Worker's code; only `/api/*` does.
- **Access does the sign-in.** There is no sign-in code of our own and no email sender: Access emails the PIN. The Worker checks the signature of the Access token on every API request and reads the verified email from it. Write requests coming from other sites are refused.
- **All permission rules live in the Worker's authorization module.** D1 has no row-level security, so every query goes through this module, and every rule has its own test. The browser never talks to D1 or R2 directly, and offline sync uses the same endpoints and rules.
- **Household changes are all-or-nothing** (`leave_household`, `transfer_ownership`, `move_item`). D1 has no interactive transactions, but a `db.batch()` is atomic. Each change is one batch that starts with a guard re-checking what was read (so a stale plan is refused) and ends with an invariant guard (exactly one owner, or the household is gone). A guard that fails aborts the whole batch, so nothing ends up half-done. The spike proved this by injecting a failure at every position of each batch.
- **The lookup proxy** exists because MusicBrainz requires an identifying User-Agent (browsers can't set it) and a rate limit. Results are cached in `releases`. The throttle is one D1 row claimed with a conditional update, so it holds across all Worker instances.
- **Scheduled jobs are Worker cron triggers:** the daily job (trash purge and expired-invite clean-up) and the weekly export (every table as one JSON file to `mct-backups`, 8 weeks kept, no extra API token). They replace pg_cron and the Supabase keep-alive (D1 doesn't pause).
- **Sorting and search run in the browser.** The app loads the whole collection and uses `Intl.Collator` (accent-insensitive, numeric-aware), the same approach as Phase 4's local copy, so D1's lack of Unicode collation doesn't matter.

### 4.1 Data model

D1 is SQLite: ids and timestamps are `TEXT` (UUIDs; ISO-8601 UTC), lists and objects are JSON stored in `TEXT`, enums are `TEXT` with a `CHECK` list. Built from the spike schema (`workers/api/migrations/0001_spike_schema.sql`).

```sql
users(id TEXT,                       -- UUID, created on the first signed-in request
      email TEXT UNIQUE,             -- verified email from the Access token, lower-cased
      display_name TEXT NULL,
      collection_visibility TEXT CHECK IN (private, households),
      currency TEXT default 'SGD', created_at TEXT)

households(id TEXT, name TEXT, owner_id TEXT → users, created_at TEXT)
household_members(household_id TEXT → households ON DELETE CASCADE, user_id TEXT → users,
                  role TEXT CHECK IN (owner, member), joined_at TEXT,
                  PRIMARY KEY (household_id, user_id))
household_invites(id TEXT, household_id TEXT, email TEXT, created_by TEXT, created_at TEXT,
                  expires_at TEXT,   -- created_at + 48 h
                  added_to_access INTEGER,  -- 1 if this invite put the email on the Access list
                  used_by TEXT NULL, used_at TEXT NULL,
                  outcome TEXT NULL CHECK IN (accepted, declined),
                  revoked_at TEXT NULL)

releases(id TEXT, mbid TEXT, title TEXT, artists TEXT /*JSON*/, year INTEGER, label TEXT,
         barcode TEXT, formats TEXT /*JSON*/, genres TEXT /*JSON array*/, cover_url TEXT,
         fetched_at TEXT)            -- MusicBrainz cache

items(id TEXT,                       -- UUID created on device
      version INTEGER,               -- bumps on every save; used for conflict detection
      owner_user_id TEXT → users,    -- "owned by"
      household_id TEXT NULL → households,  -- NULL = the owner's personal collection
      release_id TEXT NULL,
      status TEXT CHECK IN (owned, wishlist),
      title TEXT, artists TEXT /*JSON*/, sort_artist TEXT, sort_title TEXT,
      format TEXT CHECK IN (lp, ep, single_7, ten_inch, twelve_inch, cd, sacd, cassette, minidisc, eight_track, bluray_audio, other),
      format_qty INTEGER, genres TEXT /*JSON array*/, label TEXT, year INTEGER,
      media_condition TEXT, sleeve_condition TEXT,   -- Goldmine
      purchase_date TEXT, purchase_price, purchase_currency TEXT default 'SGD', purchase_place TEXT,
      location TEXT, notes TEXT, tags TEXT /*JSON array*/,
      photo_key TEXT NULL,           -- R2 object key, never sent to the browser
      photo_status TEXT CHECK IN (none, pending, ready),
      former_member_name TEXT NULL,
      created_by, updated_by, created_at, updated_at, deleted_at TEXT NULL)

batch_guard(ok INTEGER CHECK (ok = 1))   -- always empty; makes a db.batch() conditional
```

Compared with v0.2: `profiles` is merged into `users` (there is no `auth.users`); the `collections` table is replaced by `items.household_id` (NULL means personal), as in the spike; `photo_path` becomes `photo_key`; invites are tied to an **email** (the shared link only points at the invite; only the invited email can accept it), and record whether they added the email to the Access list and whether they were accepted or declined; `batch_guard` is new. The lookup throttle and any other small Worker state also live in D1.

**Indexes:** `items(household_id)` (from the spike), plus indexes for listing a collection: `(household_id, deleted_at, …)` and `(owner_user_id, household_id, deleted_at)`, `items(created_at)`, `releases(barcode)`. The Postgres trigram + unaccent indexes are not needed: sorting and search run in the browser (see §4.2).

**Authorization module (replaces the RLS summary)**
- *Read item:* it's in your personal collection; **or** you're a member of its household; **or** it's in a personal collection set to `households` whose owner shares a household with you.
- *Insert/update item:* in your personal collection, or in a household you belong to.
- *Delete (set `deleted_at`) / restore / purge:* personal owner, or the **household owner**.
- *Photo view:* **follows the item's visibility**, the same rule as *Read item* (so a household item's photo is for current members only, and former members lose access). Checked on every photo request.
- *Photo upload/replace:* follows *Insert/update item*.
- Trashed items count as missing. Refusals answer "not found", so the app never reveals that an item exists.
- *Household changes and invites:* only the household owner invites, revokes, removes members and renames. New invites are refused once the allow-list holds 50 emails.
- *Accept/decline an invite:* only the signed-in user whose email the invite is for.
- Every rule is tested in the Worker test suite against local D1 and R2.

### 4.2 Key flows
- **Sign-in:** open the app → Access PIN page → enter email → PIN by email → Access sets a 1-week session cookie → the Worker verifies the Access token on each `/api/*` request and creates the `users` row on the first one.
- **Add (online):** scan → `/api/lookup` (cache → MusicBrainz) → pick → duplicate check (across visible collections) → insert → optional photo upload (`PUT /api/items/:id/photo` → access check → R2; the old photo is deleted after the new one is stored).
- **Add (offline):** save to Dexie + outbox (item + photo blob) → when back online (and signed in), push in order → the Worker checks again → conflicts and rejections shown in a "Sync issues" list.
- **Sort and search:** the app loads the whole collection (under 500 items) and sorts and searches it in the browser with `Intl.Collator`; Phase 4 does the same over the local copy.
- **Invite:** owner types an email → the Worker checks the 50-user cap, adds the email to the Access allow-list through the Cloudflare API (recording whether it was already there) and creates a single-use `household_invites` row (48 h) → the owner gets an invite link and shares it (Share/Copy) → the invitee opens it and signs in with a PIN → "Join *Household*?" → Accept joins / Decline stays personal-only; the invite is used up. On revoke, or expiry (found by the daily cron job), the email is removed from the list only if that invite added it **and** nothing else needs the email: no other pending invite for it, no household membership and no items. On expiry, if the invitee had signed in without answering, their empty account (no items, no membership) is deleted too.
- **Leave household:** the Worker reads the plan (role, member count, successor), then runs the whole leave as **one `db.batch()`** with `batch_guard`: owner transfer, last-member delete, or `former_member_name` labelling. If anything changed since the plan was read, the batch is refused and nothing changes.
- **Scheduled (Worker cron triggers):** daily: trash purge (items deleted more than 30 days ago, with their R2 photos) and expired-invite clean-up (remove the email from the Access list when the rules in F2 allow it; delete the invitee's account if it is empty: no items, no membership); weekly: read every table, write one JSON file to `mct-backups`, delete files older than 8 weeks.
- **Removing a person (admin, v1):** Cloudflare dashboard → remove the email from the Access list and revoke the session → documented manual data clean-up.

### 4.3 Cost (your size)
~500 covers × ~300 KB ≈ **150 MB** in R2, a few MB of D1, and a few thousand requests a day at most. **Expected cost: $0/month** on the free plans (prices in USD, checked 2026-12-05).

| Service | Free allowance | Your usage | Monthly cost |
|---|---|---|---|
| Workers (API + cron), Free plan | 100,000 requests/day, 10 ms CPU each | Far below. The spike measured 0–5 ms for warm requests | **$0** |
| D1, Free plan | 5 GB storage (500 MB per database), 5 M rows read/day, 100 k rows written/day | A few MB, far below | **$0** |
| R2, Standard | 10 GB-month, 1 M Class A ops, 10 M Class B ops per month; egress free | ~150 MB of covers + 8 weekly JSON exports of a few MB ≈ 0.2 GB | **$0** |
| Access (Zero Trust Free) | Up to 50 users | A household or two | **$0** |
| Static assets | Free; requests for static files don't run the Worker | – | **$0** |
| Email for sign-in | Sent by Access | – | **$0** |
| Domain | Not required (`*.workers.dev`) | – | **$0** |
| **Total** | | | **$0 a month** |

**Headroom:** about 20× under the request limit even at 5,000 requests a day; covers use about 2% of the R2 allowance (10 GB is ~30,000 covers); the database is well under 1% of 500 MB. Staying on Supabase would have cost about $25–45 a month (Supabase Pro), because the free-project slots are already in use.

**CPU is the one limit to watch.** The free plan allows 10 ms of CPU per request. In the spike, one photo upload took 11 ms (the cold first request after a deploy, which also fetches the Access signing keys) and still succeeded. The weekly JSON export also runs within this limit. **Rule:** if Observability ever shows an `exceededCpu` outcome or a request that fails for lack of CPU, move to **Workers Paid at $5/month** (streaming uploads straight to R2 is another option for uploads).

**One-off requirement:** R2 needs a payment method on file on the Cloudflare account, even when usage stays within the free allowance. Nothing is charged under the limits above.

**When costs would start**

| Trigger | What happens | Cost |
|---|---|---|
| More than 50 people signing in | Access free plan limit; the app refuses invites at 50 | A paid Zero Trust plan, charged per user |
| Over 100,000 API requests in a day, or over the D1 daily caps | On the free plan, requests **fail until 00:00 UTC**. No charge | Optional Workers Paid, **$5 a month** |
| Any `exceededCpu` outcome, or a request failing for lack of CPU | Requests fail on the free plan | Workers Paid, **$5 a month** |
| Photos past 10 GB (~30,000 covers) | R2 storage | **$0.015 per GB-month** above 10 GB |
| D1 database past 500 MB | Free-plan per-database cap | Workers Paid, $5 a month |

None of these is realistic for a private collection of under 500 items.

---

## 5. Delivery plan (no rush; quality first)

| Phase | Scope |
|---|---|
| **0 – Setup & spike (Cloudflare rework)** | Repo, Vite + React + TS, retro design tokens. Spike: barcode scan on iPhone + Android, HEIC conversion, MusicBrainz proxy, Cloudflare spike (done). Rework: remove the Supabase code (`supabase/`, supabase-js, keep-alive, the edge-functions CI job); move the MusicBrainz lookup to the Worker's `/api/lookup`; create the production Worker and D1 database (no `-spike` names) and the R2 buckets `mct-covers` and `mct-backups`; Access with One-time PIN and a 1-week session; manual deploy (`npm run cf:deploy`); delete the `-spike` resources and the spike's `covers` bucket once production works. The `/spike/*` pages stay until Phase 1. |
| **1 – Core** | Access sign-in (PIN), users and profiles, personal collection, add (scan/search/manual), cover photo (R2, through the Worker), grid/list, sort/filter/search (whole collection loaded, `Intl.Collator` in the browser), edit, trash. D1 schema, authorization module for personal items, daily purge cron and weekly JSON export cron (8 weeks kept). Help and "sign-in expired" box with the 1–2 minute PIN hint. Replaces the `/spike/*` pages. |
| **2 – Households** | Create, email invites (Access allow-list through the Cloudflare API, 48 h single-use, invite link with Share/Copy, 50-user cap, revoke and daily expiry clean-up that removes only emails the invite added), join with Accept/Decline, shared collection, owned-by, permissions, move item, leave/transfer/delete flows (`db.batch()` + `batch_guard`), including the owner's "return to member" choice (the spike built only "keep"), visibility setting (covers follow it), cross-collection duplicate check. Documented manual steps for removing a person entirely. **Extra work compared with v0.2:** every permission rule is application code with its own tests, instead of database policies. Also: the 24 h cached-cover limitation. |
| **3 – Wishlist** | Personal and household wishlists, "Got it". |
| **4 – Offline** | **Starts with a small spike:** the installed app opens offline from the service worker after the session expires (if it can't, decide then). PWA install, Dexie copy, outbox with photos, conflict handling, "Sync issues", offline use after the session expires. |
| **Later** | Export, AI cover recognition, Google/Apple sign-in (revisit after v1 if PIN waits annoy people), currency choice, stats, loans, pressing details, deploying from GitHub. |

**Testing:** unit tests (sort names, sorting, image prep, sync merge logic). **Authorization tests in the Worker test suite** (local D1 and R2 in workerd, no Docker) covering every permission rule above, and **failure-injection tests** for every household batch (a failure at any position leaves every row unchanged). Playwright end-to-end tests (add → photo → filter; join → leave → transfer; offline add → sync). Manual checks on a real iPhone and Android phone for camera, barcode, HEIC, and Access sign-in and expiry in the installed app.

---

## 6. Final settings (confirmed)
| Setting | Decision |
|---|---|
| Invites | **By email**, **single use**, unused invites **expire after 48 hours**, owner can revoke unused invites. Shared as a link (Share/Copy); the app sends no email. The invitee **accepts or declines**. Only the invited email can accept. Revoke or expiry removes the email from the Access list **only if that invite added it **and** nothing else needs the email: no other pending invite for it, no household membership and no items**; expired invites are cleaned up by the daily cron, which also deletes an unanswered invitee's account if it is empty (no items, no membership) |
| User cap | **50** (Zero Trust Free). The app refuses new invites at 50 ("user limit reached") |
| Removing a person / app access without a household | **Admin, in the Cloudflare dashboard** (Access list + revoke session); data clean-up is a documented manual step. No in-app admin screen |
| Cloudflare plans | **Workers Free, D1 Free, R2 Standard (free allowance), Zero Trust Free**. Move to Workers Paid ($5/month) if Observability ever shows `exceededCpu` or a request failing for lack of CPU |
| Worker | `music-collection-tracker` (one Worker: static app + `/api/*`) |
| D1 database | `music-collection-tracker` |
| R2 bucket (covers) | **`mct-covers`**. Private, no public URL, no custom domain; served only through the Worker. A photo follows its item's visibility |
| R2 bucket (backups) | **`mct-backups`**. Private. Weekly JSON export, **8 weeks** kept |
| Sign-in | **Cloudflare Access, One-time PIN** only for v1 (Google/Apple revisited after v1). Scope **All traffic** on the Worker. Policy: **Allow, Include = an email list**. No Access branding; the PIN timing hint is in the invite message and the app's help/expiry box |
| Access session duration | **1 week** |
| Global session timeout | **1 week** |
| Domain | Free `*.workers.dev`, no custom domain. Preview URLs off |
| Deploys | **Manual**, `npm run cf:deploy`. Deploying from GitHub deferred |
| Repo | **Public**, **MIT licence**. No keys in the client. The Access team domain and audience tag are public by design and live in the Worker config. The Cloudflare API token for the Access list is a **Worker secret**, never in the repo |
| Photo size | Max **1600 px**, ~300 KB JPEG |
| Photo caching | `Cache-Control: private, max-age=86400` (24 h, known limitation for Phase 2) |
| Edit conflicts | **Ask each time**: show both versions side by side and let the person choose, field by field |
| "All" view | **Yes**: combines every collection you can see |
| Backups | **R2's own durability + a weekly export** (Worker cron: every table as one JSON file to `mct-backups`, 8 weeks kept, no extra API token). Covers are not copied to a backup bucket |
| Sort and search | In the browser, whole collection loaded, `Intl.Collator` |
| Supabase | **Removed.** No Supabase project, keys, keep-alive or Edge Functions |

# Music Collection Tracker
### Feasibility, PRD and architecture: v0.2 (built from your answers)
*Repo: `chuanseng-ng/music-collection-tracker` · 2026-12-05*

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
| Sign-in | **Magic link** now; Google/Apple later |
| Joining | **Invite link** |
| Locale | English, **SGD** default; choosing a currency per user comes later |
| Stack | **React + Vite (TypeScript) on Cloudflare Pages + Supabase** |
| Photo storage | **Supabase Storage** (approved) |
| Visual style | **Retro record shop** |
| Budget / timeline | Flexible / no rush |
| Builder | Claude builds; you review |

**Left out for now:** AI cover recognition, data export, Google/Apple sign-in, choosing other currencies, value/price tracking, loan tracking, stats, pressing details (catalog number, runout, colour vinyl). The data model leaves room for all of them.

---

## 1. Feasibility verdict

✅ **Practical, feasible and sensible for this scope.** Under 500 items, a small group of known users and front-cover-only photos make this a small-to-medium app. Everything it needs is free or close to free (Supabase free tier, Cloudflare Pages free tier, MusicBrainz free API).

The hard parts, each covered below:
1. **Permissions:** personal and shared collections, owner-only delete, per-person visibility, and ownership transfer.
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
- **User:** signs in by magic link.
- **Collection:** either a user's **personal** collection (one per user, created automatically) or a **household** collection.
- **Household:** a group with one **owner** and members. A user can be in several households.
- **Release:** album details from MusicBrainz, cached and shared between all users.
- **Item:** a physical copy. It belongs to one collection, has an **owner (a person)** and a **status**: `owned` or `wishlist`, and can be in the trash.

### 2.5 Features

**F1 – Sign-in & profile**
- Magic-link sign-in. A profile holds display name and visibility of the personal collection (`private` / `visible to my households`).
- *Done when:* a new user signs in by email link and lands in an empty personal collection with an onboarding prompt.

**F2 – Households & invites**
- Create a household (you become the owner). Generate a **single-use invite link**. The first signed-in person to open it joins as a member, and the link is then used up.
- Owner can revoke links, remove members and rename the household.
- **Member leaves or is removed:** the owner is asked what to do with that member's items: *return them to the member's personal collection* or *keep them in the household* (the item stays labelled with the former member's name).
- **Owner leaves:** ownership passes automatically to the member with the earliest `joined_at`. If no members remain, show a warning, then delete the household. Its items go back to their owners' personal collections and the wishlist is discarded.
- *Done when:* a second account joins through a link, and owner transfer and the last-member delete work as described.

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

### 2.6 Success measures
- Collection fully catalogued (≈500 items) without anyone giving up.
- Median add time ≤ 30 s.
- No lost offline adds and no duplicate records created by sync.

---

## 3. Edge cases

### Households & permissions
| Case | Handling |
|---|---|
| Member tries to delete a shared item | Delete button hidden. The database refuses too (row-level security), so it can't be bypassed. |
| Member edits an item owned by someone else | Allowed (your rule). Record `updated_by` so it's visible who changed it. |
| Moving a shared item to a personal collection | Only the item's owner or the household owner can do it, and only into the **item owner's** personal collection. |
| Member leaves while owning shared items | Owner gets a prompt: return or keep. If the owner doesn't answer, items stay with a "former member" label. |
| Owner leaves, two members joined at the same second | Tie-break by user ID, so the result is always the same. |
| Owner is the last member | Double confirmation → household deleted → items go to their owners' personal collections; trash and wishlist are discarded. |
| Invite link shared further than intended | Single use, so only the first person can join; owner can revoke unused links. Random, unguessable tokens. |
| Invite link opened by someone not signed in | Sign in by magic link first, then the join completes automatically. |
| User joins via link while already a member | No-op, with "You're already in *Family*". |
| Personal collection switched back to private | Household members lose access immediately (enforced by RLS); their offline copies are removed on next sync. |
| Account deletion | Follows the owner-leaves rules for each household, then personal items and photos are deleted. |

### Data & lookups
| Case | Handling |
|---|---|
| One barcode → several MusicBrainz releases | Candidate list with cover, year, country, format. |
| Barcode not found / old vinyl with no barcode | Search by text → manual entry. |
| MusicBrainz rate limit (~1 request/s) or outage | Requests go through a server-side proxy that rate-limits and caches. If it's down, use manual entry with "Retry lookup later". |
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
| Non-image or oversized file | Type allow-list + 10 MB limit checked on the device and in storage policy. |
| Who can see a photo | Storage access rules match the item's visibility; signed URLs. |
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

### General
| Case | Handling |
|---|---|
| Camera permission denied / no camera | File picker + type the barcode digits. |
| iOS Safari has no `BarcodeDetector` | `zxing-wasm` fallback. |
| Empty collection | Onboarding: "Scan your first record". |
| Magic-link email arrives late or in spam | "Resend" with a cooldown; tip to check spam. |
| Trash item restored after 29 days | Allowed. The cleanup job only deletes items deleted more than 30 days ago. |

---

## 4. Architecture

```
┌──────────── Client: React + Vite + TypeScript (PWA) ─────────────┐
│ Cloudflare Pages (static hosting, global CDN)                     │
│ • React Router, TanStack Query, Tailwind (retro theme)            │
│ • supabase-js (auth, data, storage)                               │
│ • Dexie/IndexedDB: local copy of collections + outbox queue       │
│ • vite-plugin-pwa (Workbox): app shell + thumbnail cache          │
│ • Barcode: BarcodeDetector → zxing-wasm fallback                  │
│ • Image prep in a Web Worker: HEIC→JPEG, rotate, strip EXIF, resize│
└───────────────┬──────────────────────────────────┬───────────────┘
                │ supabase-js (HTTPS)              │ /api/lookup
┌───────────────▼────────────────────┐  ┌──────────▼──────────────────┐
│ Supabase                           │  │ Supabase Edge Function       │
│ • Auth: magic link                 │  │ "musicbrainz-lookup"         │
│ • Postgres + Row-Level Security    │  │ • sets the required          │
│   (all permission rules live here) │  │   User-Agent                 │
│ • Storage: covers bucket (private) │  │ • ≤1 request/s rate limit    │
│ • pg_cron: trash purge daily       │  │ • writes to `releases` cache │
│ • RPC functions: join_household,   │  └──────────┬──────────────────┘
│   leave_household, move_item       │             │
└────────────────────────────────────┘   MusicBrainz API + Cover Art Archive
```

**Why**
- **All permission rules live in Postgres (RLS + functions).** The SPA can't bypass them, and offline sync uses the same rules.
- **Household changes run as single transactions** (`leave_household`, `transfer_ownership`, `move_item`), so nothing ends up half-done.
- **The lookup proxy** exists because MusicBrainz requires an identifying User-Agent (browsers can't set it) and a rate limit. Results are cached in `releases`.

### 4.1 Data model

```sql
profiles(id = auth.users.id, display_name, collection_visibility enum(private, households),
         currency default 'SGD', created_at)

collections(id, kind enum(personal, household), owner_user_id NULL,  -- personal
            household_id NULL)                                         -- household

households(id, name, owner_id, created_at)
household_members(household_id, user_id, role enum(owner, member), joined_at)
household_invites(id, household_id, token, created_by, expires_at NULL, used_by NULL, used_at NULL, revoked_at NULL)

releases(id, mbid, title, artists jsonb, year, label, barcode, formats jsonb,
         genres text[], cover_url, fetched_at)            -- MusicBrainz cache

items(id uuid,                     -- created on device
      version int,                  -- bumps on every save; used for conflict detection
      collection_id, owner_user_id, -- "owned by"
      release_id NULL,
      status enum(owned, wishlist),
      title, artists jsonb, sort_artist, sort_title,
      format enum(lp, ep, single_7, ten_inch, twelve_inch, cd, sacd, cassette, minidisc, eight_track, bluray_audio, other),
      format_qty, genres text[], label, year,
      media_condition, sleeve_condition,          -- Goldmine
      purchase_date, purchase_price, purchase_currency default 'SGD', purchase_place,
      location, notes, tags text[],
      photo_path NULL, photo_status enum(none, pending, ready),
      former_member_name NULL,
      created_by, updated_by, created_at, updated_at, deleted_at NULL)
```

**Indexes:** `(collection_id, deleted_at, sort_artist, year, sort_title)`, `(collection_id, created_at)`, trigram + unaccent on `sort_artist`, `sort_title`, `label`, and `releases(barcode)`.

**RLS summary**
- *Read item:* it's in your personal collection; **or** you're a member of its household; **or** it's in a personal collection set to `households` whose owner shares a household with you.
- *Insert/update item:* in your personal collection, or in a household you belong to.
- *Delete (set `deleted_at`) / restore / purge:* personal owner, or the **household owner**.
- *Storage:* same rules, based on the photo's item.

### 4.2 Key flows
- **Add (online):** scan → Edge Function lookup (cache → MusicBrainz) → pick → duplicate check (query across visible collections) → insert → optional photo upload.
- **Add (offline):** save to Dexie + outbox (item + photo blob) → when back online, push in order → server checks again → conflicts and rejections shown in a "Sync issues" list.
- **Leave household:** a `leave_household(household_id)` RPC handles owner transfer or the last-member delete in one transaction.

### 4.3 Cost (your size)
~500 covers × ~300 KB ≈ **150 MB** storage, a few MB of database. Fits the **Supabase free tier** and **Cloudflare Pages free tier**.
Supabase pauses free projects after about a week of no activity, so a **scheduled keep-alive ping** keeps it awake (decided). Note that the free tier has no automatic daily backups, so a **weekly database dump to a private Cloudflare R2 bucket** is used (never the public repo).

---

## 5. Delivery plan (no rush; quality first)

| Phase | Scope |
|---|---|
| **0 – Setup & spike** | Repo, Vite + React + TS, Supabase project, Cloudflare Pages deploy, retro design tokens. Spike: barcode scan on iPhone + Android, HEIC conversion, MusicBrainz proxy. |
| **1 – Core** | Magic link, profiles, personal collection, add (scan/search/manual), cover photo, grid/list, sort/filter/search, edit, trash. |
| **2 – Households** | Create/invite link/join, shared collection, owned-by, permissions, move item, leave/transfer/delete flows, visibility setting, cross-collection duplicate check. |
| **3 – Wishlist** | Personal and household wishlists, "Got it". |
| **4 – Offline** | PWA install, Dexie copy, outbox with photos, conflict handling, "Sync issues". |
| **Later** | Export, AI cover recognition, Google/Apple sign-in, currency choice, stats, loans, pressing details. |

**Testing:** unit tests (sort names, sorting, image prep, sync merge logic). **RLS tests against a local Supabase** covering every permission rule above. Playwright end-to-end tests (add → photo → filter; join → leave → transfer; offline add → sync). Manual checks on a real iPhone and Android phone for camera, barcode and HEIC.

---

## 6. Final settings (confirmed)
| Setting | Decision |
|---|---|
| Invite links | **Single use**, unused links **expire after 48 hours**, owner can revoke unused links |
| Supabase plan | **Free tier + scheduled keep-alive ping** (e.g. a Cloudflare Cron Trigger every few days) |
| Domain | Free `*.pages.dev` |
| Repo | **Public**, **MIT licence**. Only the Supabase *anon* key (public by design) goes in the client. Service keys live only in Supabase/Cloudflare secrets, never in the repo |
| Photo size | Max **1600 px**, ~300 KB JPEG |
| Edit conflicts | **Ask each time**: show both versions side by side and let the person choose, field by field |
| "All" view | **Yes**: combines every collection you can see |
| Backups | **Weekly** automated database + photo backup to a **private Cloudflare R2 bucket** |

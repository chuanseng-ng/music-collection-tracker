# Phase 0 – Cloudflare Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Phase 0 on Cloudflare. Promote the spike Worker to the production Worker, move the MusicBrainz lookup into it, remove every piece of Supabase, then set up production (D1, R2, Access), run the device tests and delete the spike resources.

**Architecture:** One Worker (`workers/api`) serves the built app as static assets and `/api/*` on `*.workers.dev`, behind Cloudflare Access (one-time PIN). D1 holds the data and a private R2 bucket (`mct-covers`) holds covers. The MusicBrainz proxy becomes a Worker route (`GET /api/lookup`) behind the same Access check. Its runtime-neutral code moves under `workers/api/src/`. The browser calls it through the existing same-origin `apiFetch` client. The `/spike/*` pages stay (lazy routes) until Phase 1 replaces them.

**Tech Stack:** Node 22, React 19, Vite 8, TypeScript 7, Vitest 5.1.2, oxlint, wrangler 4.171 (`getPlatformProxy` for local D1/R2 in tests), jose 6, Cloudflare Workers + D1 + R2 + Access (Zero Trust Free).

**Spec:** `docs/prd.md` v0.3, approved 2026-12-06: §0 decisions (rows dated 2026-12-06), §4 architecture and authorization module, §5 Phase 0 row, §6 final settings.

**Branch:** `feat/phase-0-setup-and-spike` (PR #2). The Cloudflare spike (PR #4) is already merged into it.

## Questions for the owner (answered 2026-12-06)

The owner chose the **recommendation** on all six questions (Q1 Emails in the policy for now, Q2 remove zod, Q3 run every device-test row, Q4 create `mct-backups` now with no binding, Q5 accept no local API for Phase 0, Q6 throttle and cache in Phase 1). The plan below already follows them.

- **Q1. Access policy shape (Task 4).** The binding brief says a reusable policy **Allow, Include → Emails**. PRD §0 says "Include = an email list", and Phase 2's invites will add emails to the allow-list through the Cloudflare API.
  - A: **Include → Emails** with your email, as the brief says. Phase 2 decides how the invite API edits the allow-list. It could switch the policy to a Zero Trust **List** then, which is a dashboard change.
  - B: create a Zero Trust **List** `mct-users` (type Emails) now, and set the policy to Include → **Emails in list** → `mct-users`. Phase 2 then appends and removes list items, with no read-modify-write of the policy.
  - **Recommendation: A** (one email in Phase 0; the API design belongs to Phase 2). The plan uses A.
- **Q2. `zod` (Task 3).** Only `src/lib/env.ts` uses it, and that file exists only for the Supabase env vars, so it goes.
  - A: `npm uninstall zod` too.
  - B: keep it for Phase 1's request validation.
  - **Recommendation: A** (YAGNI; Phase 1 adds it back if its plan uses it). The plan uses A.
- **Q3. Device tests that don't touch the backend (Task 4).** `docs/spikes/phase-0-results.md` is still entirely blank: the old Task 8 owner steps never ran. The brief asks for the backend rows (lookup, photo upload with an iPhone HEIC photo) on the production URL. The barcode scan and photo-preparation rows need no backend, but they are blank too.
  - A: run every row in the same session on the production URL.
  - B: backend rows only, and leave scan and photo prep for Phase 1.
  - **Recommendation: A** (Phase 0 was meant to prove them on real phones, and Phase 1 builds on them). The plan marks the backend rows **required** and the rest **also run now**.
- **Q4. `mct-backups` bucket (Task 4).** PRD §5 says Phase 0 creates both `mct-covers` and `mct-backups`. The brief says the second **binding** waits for the export feature.
  - A: create the empty private bucket now, unbound.
  - B: create it with the export feature.
  - **Recommendation: A** (follows PRD §5; costs nothing). The plan uses A.
- **Q5. Calling the API in local development.** `npm run cf:dev` has no Access in front of it. So every `/api/*` route except `/api/health` answers `500 access_not_configured` (vars empty) or `401` (vars set). The old Supabase stack let `/spike/lookup` work locally.
  - A: accept it for Phase 0. The Worker tests cover the API, and the spike pages are tried on the deployed URL. Phase 1's plan decides on local dev.
  - B: add a dev-only identity override now, e.g. a `.dev.vars` variable honoured only by `wrangler dev`. Fail-closed rules make this delicate.
  - **Recommendation: A.** The plan uses A, and the README says so.
- **Q6. Lookup throttle and cache.** PRD §4 describes a throttle held in one D1 row, plus a `releases` cache.
  - A: keep the per-isolate throttle (≥ 1.1 s, as the Edge Function had) and no cache in Phase 0. Phase 1 adds both with the `releases` table.
  - B: build them now.
  - **Recommendation: A** (Phase 0 only moves the proxy; the schema work is Phase 1's). The plan uses A.

## Global Constraints

- **Stack:** React 19, Vite 8, TypeScript 7 with `verbatimModuleSyntax` and `erasableSyntaxOnly` (use `import type`; no enums, parameter properties or namespaces). Vitest 5.1.2 with `globals: false` (import `describe/it/expect/vi` explicitly). oxlint. Node 22 (`.nvmrc`).
- **Worker tests** use the existing `worker` Vitest project with wrangler `getPlatformProxy({ persist: false })` (`workers/api/test/harness.ts`). **`@cloudflare/vitest-pool-workers` does not work with Vitest 5.** Don't add it.
- **Worker source** is typed with `@cloudflare/workers-types` only (no DOM, no Node). Code under `workers/api/src/shared/` is imported by the browser too, so it stays **runtime-neutral**: web-standard APIs only, no Worker bindings, no Node built-ins.
- **The public repo holds no secrets.** The D1 `database_id`, the Access team domain and the AUD tag are **not** secrets and are committed in `workers/api/wrangler.jsonc`. The MusicBrainz User-Agent (`MB_USER_AGENT`, with the public repo URL as contact) is a code constant, not a secret.
- **Fail closed** when Access isn't configured (`500 access_not_configured`). Keep the hardening:
  - unexpected errors answer JSON `500 internal`;
  - the cross-site write check answers `403 forbidden_origin`;
  - `access_auth_failed` and `unhandled` logs never contain tokens or emails.
- **Free plan: 10 ms CPU per request.** A lookup mostly waits on MusicBrainz, and waiting doesn't count as CPU time.
- **No cron triggers in Phase 0.** Each job arrives with its feature: the daily purge with trash (Phase 1), the weekly export with backups.
- **Production names:** Worker `music-collection-tracker`, D1 `music-collection-tracker`, R2 binding `COVERS` → bucket `mct-covers`. **No `mct-backups` binding** yet. `preview_urls: false`.
- **CI:** jobs `web` and `worker` only. `worker` keeps running `wrangler deploy --dry-run`. Keep `jose` at `^6.2.0`.
- **Deploys are manual** (`npm run cf:deploy`). Deploying from GitHub stays deferred.
- **Keep the `/spike/*` pages** (lazy routes) and the SPIKE ONLY test-item route `POST /api/spike/items` until Phase 1.
- **History stays as is:** don't edit the old plans, the spike plan or `docs/spikes/cloudflare-spike-results.md`, except the one-line "superseded" note in Task 3.
- **UI:** English copy; the retro colour tokens only (`paper`, `paper-dark`, `ink`, `mustard`, `teal`, `maroon`).
- **Owner-only steps** (Cloudflare account, dashboard, phones) are marked 👤. The agent prepares everything, then stops and asks the owner.
- **Commits:** at least one per task. Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
  ```
- **Push after each reviewed task** (`git push`), never before the review.

## Decisions taken in this plan

- **Migration name: renamed to `0001_initial_schema.sql`.** Production starts from a fresh D1 database, so no remote database has a `d1_migrations` row for the old name except the spike's, which Task 4 deletes. The file outlives the spike: Phase 1 adds `0002_…` on top of it, and a neutral name avoids a "spike" migration in production forever. The test harness now applies every `migrations/*.sql` in name order, so Phase 1's migrations are picked up without editing it. A developer's old local state is disposable (`rm -rf workers/api/.wrangler`).
- **Photo access rule: unchanged.** PRD v0.3 says a photo follows its item's visibility, including personal collections set to "visible to my households". The spike schema has no `collection_visibility` column. PRD §5 puts the visibility setting in Phase 2 ("visibility setting (covers follow it)"). So in Phase 0 every personal collection is effectively private, and the spike rule already matches the PRD: a personal item's photo is for its owner only, and a household item's photo is for current members only. Task 1 only rewrites the comment on `findAccessibleItem` to say this. Phase 2 adds the column and widens the rule.
- **Lookup API shape:** `GET /api/lookup?barcode=…` or `GET /api/lookup?artist=…&title=…` → `200 { candidates }`.
  - Refusals are `{ error: <code>, message: <text for the person> }`: `400 invalid_lookup`, `502 musicbrainz_unreachable`, `503 musicbrainz_busy`, `502 musicbrainz_error`, `502 musicbrainz_bad_response`.
  - Unexpected errors fall through to the Worker's JSON `500 internal`.
  - It is a GET, so the cross-site write check doesn't apply. There are no CORS headers: the app and the API share one origin.
  - `ApiError` gains `userMessage` (from the body's `message`), so the browser shows the Worker's text for 4xx and 503 replies, as it did with the Edge Function.
- **Task order:** promote → lookup → remove Supabase → production setup. The lookup must leave `supabase/functions` before the rest of `supabase/` can go. Task 2 removes `supabase/functions` and the `edge-functions` CI job together, so CI stays green after every task.
- **Results doc: `docs/spikes/phase-0-results.md`, updated in place (Task 4).** It is the Phase 0 device-results template, and every row is still blank, because the old Task 8 owner steps never ran. Its "Cloud setup checks" rows (Supabase `db push`, Edge Function, keep-alive, Pages preview) can no longer be run. So Task 4 replaces only those rows with the production checks. It also adds a "Cover upload via R2" section, with the iPhone HEIC row the spike left open, and a spike-teardown checklist. Nothing recorded is lost, all Phase 0 device results end up in one place, and the spike's own record (`docs/spikes/cloudflare-spike-results.md`) stays untouched.
- **API client location:** `src/features/cloudflare/api.ts` keeps its path. Only its header comment changes. Moving it is Phase 1's call.
- **Test fixtures** (`https://spike.test`, `https://spike-test.cloudflareaccess.com`) keep their names. They are fake hosts, not resources.

## File structure (end of the rework)

```
workers/api/
  wrangler.jsonc                 production names; database_id and Access vars added in Task 4
  migrations/0001_initial_schema.sql   (renamed from 0001_spike_schema.sql)
  src/
    app.ts                       routes(deps) table, + GET /api/lookup
    index.ts                     real deps: Access JWKS, fetch + per-isolate throttle
    auth.ts env.ts http.ts users.ts households.ts batchGuard.ts photos.ts items.ts   (unchanged; items.ts comment only)
    spike/items.ts               SPIKE ONLY test item (unchanged)
    lookup/handler.ts            lookupReleases(params, deps): Worker-only
    lookup/throttle.ts           createThrottle (moved from supabase/functions/_shared)
    shared/barcode.ts            runtime-neutral, also imported by the browser
    shared/musicbrainz.ts        runtime-neutral, also imported by the browser (types)
  test/
    config.test.ts               NEW: production wrangler.jsonc + migration names
    lookup.test.ts               NEW: GET /api/lookup through the Worker (auth, 405, 500)
    lookupHandler.test.ts        ported from musicbrainz-lookup/handler.test.ts
    lookupDeps.ts                NEW: unusedLookup for tests that never call /api/lookup
    barcode.test.ts musicbrainz.test.ts throttle.test.ts   (moved, import line only)
    harness.ts                   applies every migration in name order
    (auth, health, households, me, hardening, photos tests unchanged except createWorker deps)
src/
  features/cloudflare/api.ts     apiFetch exported; ApiError.userMessage
  features/lookup/lookup.ts      GET /api/lookup via apiFetch
  (src/lib/ removed: supabase.ts, env.ts, env.test.ts)
removed: supabase/, workers/maintenance/, .env.example, the edge-functions CI job,
         @supabase/supabase-js, supabase (CLI), zod
```

## Verified while writing this plan (2026-12-06, this container)

All of Tasks 1–3 were applied to a scratch copy of the branch and checked there.
- Test counts after each task:
  - baseline: 22 files, 220 tests (`web` 16/153, `worker` 6/67);
  - after Task 1: `worker` 7/74;
  - after Task 2: `worker` 12/154, `web` 12/84;
  - after Task 3: 22 files, 232 tests (`web` 10/78, `worker` 12/154).
- `tsc -b`, `oxlint` and `vite build` pass after each task.
- `wrangler deploy --dry-run --config workers/api/wrangler.jsonc` works **without** a `database_id`. It lists `env.DB (music-collection-tracker)`, `env.COVERS (mct-covers)` and the two empty vars, then `--dry-run: exiting now.`
- `wrangler d1 migrations apply DB --local` without a `database_id` applies `0001_initial_schema.sql` (`7 commands executed successfully`).
- `wrangler dev` answers `/api/health` with `{"ok":true}` and `/api/lookup?barcode=036000291452` with `{"error":"access_not_configured"}` (vars empty), and serves `/spike/lookup` (200, SPA fallback).
- `experimental_readRawConfig` from `wrangler` 4.171 parses the JSONC config, comments included.
- **Not verifiable here:** everything in Task 4 (account, dashboard, phones).

---

### Task 1: Promote the spike Worker to production (names, config, migration)

**Files:**
- Create: `workers/api/test/config.test.ts`
- Modify: `workers/api/wrangler.jsonc` (whole file)
- Rename: `workers/api/migrations/0001_spike_schema.sql` → `workers/api/migrations/0001_initial_schema.sql` (header comment lines 1–2)
- Modify: `workers/api/test/harness.ts:1-31` (apply every migration in name order)
- Modify: `workers/api/test/health.test.ts:30` (test name)
- Modify: `workers/api/src/items.ts:3-8` (doc comment only)

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `workers/api/wrangler.jsonc`, with Worker `music-collection-tracker`, D1 `music-collection-tracker` (no `database_id`), `COVERS` → `mct-covers`, and `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` set to `""`.
  - `workers/api/test/config.test.ts`, which Task 4's config commits must keep green.
  - `startHarness()` (unchanged signature), which now applies `migrations/*.sql` sorted by name.

- [ ] **Step 1: Write the failing config test**

Create `workers/api/test/config.test.ts`:

```ts
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { experimental_readRawConfig } from 'wrangler'
import { describe, expect, it } from 'vitest'

const CONFIG_PATH = resolve(import.meta.dirname, '../wrangler.jsonc')

type D1Binding = { binding: string; database_name: string; database_id?: string; migrations_dir?: string }
type R2Binding = { binding: string; bucket_name: string }
type RawConfig = {
  name: string
  preview_urls: boolean
  workers_dev: boolean
  d1_databases: D1Binding[]
  r2_buckets: R2Binding[]
  vars: Record<string, string>
  triggers?: unknown
}

const config = experimental_readRawConfig({ config: CONFIG_PATH }).rawConfig as unknown as RawConfig

describe('production wrangler.jsonc', () => {
  it('names the production Worker, with preview URLs off', () => {
    expect(config.name).toBe('music-collection-tracker')
    expect(config.workers_dev).toBe(true)
    expect(config.preview_urls).toBe(false)
  })

  it('binds DB to the production D1 database; its id, once set, is a UUID', () => {
    expect(config.d1_databases).toHaveLength(1)
    const [db] = config.d1_databases
    expect(db).toMatchObject({ binding: 'DB', database_name: 'music-collection-tracker', migrations_dir: 'migrations' })
    if (db.database_id !== undefined) expect(db.database_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('binds only COVERS, to mct-covers (mct-backups arrives with the export feature)', () => {
    expect(config.r2_buckets).toEqual([{ binding: 'COVERS', bucket_name: 'mct-covers' }])
  })

  it('has no cron triggers in Phase 0', () => {
    expect(config.triggers).toBeUndefined()
  })

  it('keeps the Access vars empty until the owner sets them, and well-formed once set', () => {
    expect(Object.keys(config.vars).sort()).toEqual(['ACCESS_AUD', 'ACCESS_TEAM_DOMAIN'])
    const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud } = config.vars
    if (team !== '') expect(team).toMatch(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/)
    if (aud !== '') expect(aud).toMatch(/^[0-9a-f]{64}$/)
  })

  it('has no spike resources left (Worker, D1, bucket or Access app)', () => {
    const text = JSON.stringify(config)
    expect(text).not.toContain('-spike')
    expect(text).not.toContain('"covers"')
    // The spike Access app's AUD tag. Production has its own Access app.
    expect(text).not.toContain('3bf4915947a8b7f467d1253e3df859f21a1c52500d751d7a25570f155aa643eb')
  })
})

describe('migrations', () => {
  it('start from a neutral 0001_initial_schema.sql, with no spike names', () => {
    const files = readdirSync(resolve(import.meta.dirname, '../migrations')).sort()
    expect(files[0]).toBe('0001_initial_schema.sql')
    expect(files.filter((name) => name.includes('spike'))).toEqual([])
  })
})
```

The spike team domain is deliberately **not** banned: production uses the same Zero Trust team, so the owner may send the same team domain back in Task 4.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx vitest run --project worker test/config.test.ts`
Expected: `Tests  5 failed | 2 passed (7)`, including:
- `AssertionError: expected 'music-collection-tracker-spike' to be 'music-collection-tracker'`
- `AssertionError: expected '0001_spike_schema.sql' to be '0001_initial_schema.sql'`

- [ ] **Step 3: Rewrite `workers/api/wrangler.jsonc`**

Replace the whole file with:

```jsonc
// The app's one Worker: serves the built app (static assets from ../../dist) and /api/*.
{
  "$schema": "../../node_modules/wrangler/config-schema.json",
  "name": "music-collection-tracker",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "workers_dev": true,
  // Preview URLs are not covered by the Access app on workers.dev, so keep them off.
  "preview_urls": false,
  "assets": {
    "directory": "../../dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "music-collection-tracker",
      // database_id is added by the owner's setup (not a secret).
      "migrations_dir": "migrations"
    }
  ],
  // Private bucket, served only through the Worker. mct-backups is bound when the export feature lands.
  "r2_buckets": [{ "binding": "COVERS", "bucket_name": "mct-covers" }],
  "vars": {
    // Set by the owner's setup for the production Access app. Not secrets: the team domain is shown
    // on the Access login redirect, the AUD is in every token. Empty = the API fails closed.
    // Never edit these in the dashboard: `wrangler deploy` overwrites them from this file.
    "ACCESS_TEAM_DOMAIN": "",
    "ACCESS_AUD": ""
  },
  // Workers Logs: per-invocation CPU time is read from here (see docs/spikes/cloudflare-spike-results.md).
  "observability": { "enabled": true, "head_sampling_rate": 1 }
}
```

- [ ] **Step 4: Rename the migration and update its header**

```bash
git mv workers/api/migrations/0001_spike_schema.sql workers/api/migrations/0001_initial_schema.sql
```

Replace line 1 of `workers/api/migrations/0001_initial_schema.sql`:

```sql
-- Cloudflare spike schema (D1 / SQLite). Minimal subset of PRD section 4.1.
```

with these two lines (no semicolons: the harness splits on them):

```sql
-- Initial schema (D1 / SQLite), as built and tested in the Cloudflare spike. Minimal subset of PRD
-- section 4.1: Phase 1 adds the rest in new migration files, never by editing this one once applied.
```

Leave the rest of the file unchanged.

- [ ] **Step 5: Make the harness apply every migration in name order**

In `workers/api/test/harness.ts`, replace lines 1–31 (imports to the `await env.DB.batch(...)` line) so the top of the file reads:

```ts
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import type { Env } from '../src/env'

const CONFIG_PATH = resolve(import.meta.dirname, '../wrangler.jsonc')
const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations')
/** Child tables first, so foreign keys never block the reset. */
const TABLES = ['items', 'household_members', 'households', 'users', 'batch_guard']

export type Harness = {
  env: Env
  /** Collects ctx.waitUntil() promises; await settle() to let them finish. */
  ctx: ExecutionContext
  settle(): Promise<void>
  reset(): Promise<void>
  dispose(): Promise<void>
}

/**
 * Starts local D1 + R2 (workerd via wrangler's getPlatformProxy, in memory) and applies the
 * migrations in name order. Takes a few seconds: call once per test file in beforeAll, dispose in afterAll.
 */
export async function startHarness(): Promise<Harness> {
  const proxy = await getPlatformProxy<Env>({ configPath: CONFIG_PATH, persist: false })
  const env = proxy.env
  const statements = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .flatMap((name) => readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8').split(';'))
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean)
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)))
```

The rest of the file (from `const pending: Promise<unknown>[] = []` on) stays as it is.

- [ ] **Step 6: Rename the schema test and correct the photo-rule comment**

In `workers/api/test/health.test.ts` line 30, change `it('has the spike schema in local D1', async () => {` to:

```ts
  it('has the initial schema in local D1', async () => {
```

In `workers/api/src/items.ts`, replace the doc comment above `findAccessibleItem` (lines 3–8) with this. The SQL is unchanged:

```ts
/**
 * The item if `userId` may see and change its photo. Trashed items count as missing. Null otherwise,
 * so callers answer 404 and never reveal that an item exists.
 *
 * PRD v0.3: a photo follows its item's visibility. Until Phase 2 adds the per-person collection
 * visibility setting, every personal collection is private, so the rule is:
 * - a personal item (no household): its owner only;
 * - a household item: CURRENT members of that household only, so a member who left loses access
 *   even though they still own the row.
 */
```

- [ ] **Step 7: Run the Worker tests**

Run: `npm run test:worker`
Expected: `Test Files  7 passed (7)` and `Tests  74 passed (74)`.

- [ ] **Step 8: Typecheck, lint, build and dry-run deploy**

```bash
npm run typecheck && npm run lint && npm run build
npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc
```

Expected:
- `tsc -b` prints nothing and exits 0.
- oxlint reports no errors.
- Vite prints `✓ built in …`.
- The dry-run lists `env.DB (music-collection-tracker)  D1 Database`, `env.COVERS (mct-covers)  R2 Bucket`, `env.ACCESS_TEAM_DOMAIN ("")` and `env.ACCESS_AUD ("")`, then `--dry-run: exiting now.`

- [ ] **Step 9: Commit**

```bash
git add workers/api/wrangler.jsonc workers/api/migrations workers/api/test/config.test.ts \
  workers/api/test/harness.ts workers/api/test/health.test.ts workers/api/src/items.ts
git commit -F - <<'EOF'
feat(worker): promote the spike Worker to production names

Worker and D1 music-collection-tracker, R2 COVERS -> mct-covers, Access vars
cleared for the production Access app, migration renamed to 0001_initial_schema.sql.
A config test guards the names, and the harness applies every migration.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

After the reviewer approves: `git push`.

---

### Task 2: MusicBrainz lookup in the Worker (`GET /api/lookup`), browser client and spike page

**Files:**
- Move (`git mv`, content unchanged except imports):
  - `supabase/functions/_shared/barcode.ts` → `workers/api/src/shared/barcode.ts`
  - `supabase/functions/_shared/musicbrainz.ts` → `workers/api/src/shared/musicbrainz.ts` (line 1 import)
  - `supabase/functions/_shared/throttle.ts` → `workers/api/src/lookup/throttle.ts`
  - `supabase/functions/musicbrainz-lookup/handler.ts` → `workers/api/src/lookup/handler.ts` (then rewritten)
  - `supabase/functions/_shared/barcode.test.ts` → `workers/api/test/barcode.test.ts` (line 2 import)
  - `supabase/functions/_shared/musicbrainz.test.ts` → `workers/api/test/musicbrainz.test.ts` (line 2 import)
  - `supabase/functions/_shared/throttle.test.ts` → `workers/api/test/throttle.test.ts` (line 2 import)
  - `supabase/functions/musicbrainz-lookup/handler.test.ts` → `workers/api/test/lookupHandler.test.ts` (then rewritten)
- Delete: `supabase/functions/musicbrainz-lookup/index.ts`, `supabase/functions/README.md`
- Create: `workers/api/test/lookup.test.ts`, `workers/api/test/lookupDeps.ts`
- Modify: `workers/api/src/app.ts`, `workers/api/src/index.ts`
- Modify: `workers/api/test/me.test.ts`, `workers/api/test/hardening.test.ts`, `workers/api/test/photos.test.ts` (`createWorker` deps)
- Modify: `src/features/cloudflare/api.ts`, `src/features/cloudflare/api.test.ts`
- Modify: `src/features/lookup/lookup.ts`, `src/features/lookup/lookup.test.ts` (rewritten)
- Modify (import path only): `src/pages/spike/LookupSpikePage.tsx:3`, `src/pages/spike/ScanSpikePage.tsx:2`, `src/features/scan/BarcodeScanner.tsx:3`
- Modify: `tsconfig.app.json:25`, `vitest.config.ts:18-23`, `.github/workflows/ci.yml` (remove the `edge-functions` job)

**Interfaces:**
- Consumes: Task 1's `startHarness()` and production config; `createTokenFactory`, `TEAM_DOMAIN` and `AUD` from `workers/api/test/accessTokens.ts`.
- Produces:
  - `workers/api/src/lookup/handler.ts`:
    - `export type LookupDeps = { fetch: typeof fetch; throttle(): Promise<void> }`
    - `export async function lookupReleases(params: URLSearchParams, deps: LookupDeps): Promise<Response>`
  - `workers/api/src/app.ts`: `WorkerDeps` gains a required `lookup: LookupDeps`.
  - Route `GET /api/lookup?barcode=…` | `?artist=…&title=…`:
    - success: `200 { candidates: ReleaseCandidate[] }`;
    - refusal: `{ error: string, message: string }` (codes listed in "Decisions taken in this plan").
  - `workers/api/src/shared/barcode.ts` and `workers/api/src/shared/musicbrainz.ts`: the same exports as before (`normalizeBarcode`, `normalizeDetected`, `barcodeSearchVariants`, `expandUpcE`; `ReleaseCandidate`, `MB_USER_AGENT`, `parseLookupRequest`, `buildSearchUrl`, `mapSearchResponse`, …).
  - `src/features/cloudflare/api.ts`:
    - `export async function apiFetch(path: string, init?: RequestInit): Promise<Response>`
    - `ApiError` gains `readonly userMessage: string | null`, and its constructor is `(status, code, userMessage = null)`.
  - `src/features/lookup/lookup.ts`: `lookupPath(input: LookupInput): string` and `lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]>`. `LookupInput` is unchanged.

- [ ] **Step 1: Move the runtime-neutral code and its tests into the Worker**

```bash
mkdir -p workers/api/src/shared workers/api/src/lookup
git mv supabase/functions/_shared/barcode.ts workers/api/src/shared/barcode.ts
git mv supabase/functions/_shared/musicbrainz.ts workers/api/src/shared/musicbrainz.ts
git mv supabase/functions/_shared/throttle.ts workers/api/src/lookup/throttle.ts
git mv supabase/functions/musicbrainz-lookup/handler.ts workers/api/src/lookup/handler.ts
git mv supabase/functions/_shared/barcode.test.ts workers/api/test/barcode.test.ts
git mv supabase/functions/_shared/musicbrainz.test.ts workers/api/test/musicbrainz.test.ts
git mv supabase/functions/_shared/throttle.test.ts workers/api/test/throttle.test.ts
git mv supabase/functions/musicbrainz-lookup/handler.test.ts workers/api/test/lookupHandler.test.ts
git rm supabase/functions/musicbrainz-lookup/index.ts supabase/functions/README.md
```

Fix the imports. Deno is gone, and Worker code imports without the `.ts` extension:
- `workers/api/src/shared/musicbrainz.ts` line 1 → `import { barcodeSearchVariants, normalizeBarcode } from './barcode'`
- `workers/api/test/barcode.test.ts` line 2 → `import { barcodeSearchVariants, expandUpcE, normalizeBarcode, normalizeDetected } from '../src/shared/barcode'`
- `workers/api/test/musicbrainz.test.ts` line 2 → `import { buildSearchUrl, mapFormat, mapSearchResponse, parseLookupRequest, summarizeMedia } from '../src/shared/musicbrainz'`
- `workers/api/test/throttle.test.ts` line 2 → `import { createThrottle } from '../src/lookup/throttle'`

Point the browser at the new location (import paths only):
- `src/features/scan/BarcodeScanner.tsx` line 3 → `import { normalizeBarcode, normalizeDetected } from '../../../workers/api/src/shared/barcode'`
- `src/pages/spike/ScanSpikePage.tsx` line 2 → `import { barcodeSearchVariants } from '../../../workers/api/src/shared/barcode'`
- `src/pages/spike/LookupSpikePage.tsx` line 3 → `import type { ReleaseCandidate } from '../../../workers/api/src/shared/musicbrainz'`

In `tsconfig.app.json` line 25, replace `"include": ["src", "supabase/functions/_shared", "supabase/functions/*/handler*.ts"]` with:

```json
  "include": ["src", "workers/api/src/shared"]
```

In `vitest.config.ts`, the `web` project's `include` becomes:

```ts
            include: ['src/**/*.test.{ts,tsx}', 'workers/maintenance/**/*.test.ts'],
```

The `env` block stays until Task 3. The moved tests now run in the `worker` project, whose `include` is `test/**/*.test.ts`.

In `.github/workflows/ci.yml`, delete the whole `edge-functions:` job: the last 10 lines, from `  edge-functions:` to the `deno check` line. The file then ends with the `worker` job's `- run: npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc` line.

Run: `npx vitest run --project worker test/barcode.test.ts test/musicbrainz.test.ts test/throttle.test.ts`
Expected: all three files pass (unchanged tests, new location).

- [ ] **Step 2: Write the failing Worker tests**

Replace `workers/api/test/lookupHandler.test.ts` with:

```ts
import { describe, expect, it, vi } from 'vitest'
import { lookupReleases, type LookupDeps } from '../src/lookup/handler'
import { MB_USER_AGENT } from '../src/shared/musicbrainz'

function deps(overrides: Partial<LookupDeps> = {}): LookupDeps {
  return {
    fetch: vi.fn(async () => Response.json({ releases: [] })),
    throttle: vi.fn(async () => {}),
    ...overrides,
  }
}

function query(params: Record<string, string>): URLSearchParams {
  return new URLSearchParams(params)
}

describe('lookupReleases', () => {
  it('throttles, then queries MusicBrainz with the User-Agent and a timeout', async () => {
    const d = deps()
    const res = await lookupReleases(query({ barcode: '036000291452' }), d)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toEqual({ candidates: [] })
    expect(d.throttle).toHaveBeenCalledOnce()
    const [url, init] = vi.mocked(d.fetch).mock.calls[0]
    expect(String(url)).toContain('musicbrainz.org/ws/2/release')
    expect(new URL(String(url)).searchParams.get('query')).toBe('barcode:(036000291452 OR 0036000291452)')
    expect(init?.headers).toMatchObject({ 'User-Agent': MB_USER_AGENT })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('searches by artist and title', async () => {
    const d = deps()
    await lookupReleases(query({ artist: ' Björk ', title: 'Homogenic' }), d)
    const [url] = vi.mocked(d.fetch).mock.calls[0]
    expect(new URL(String(url)).searchParams.get('query')).toBe('artist:"Björk" AND release:"Homogenic"')
  })

  it('maps the MusicBrainz releases to candidates', async () => {
    const release = { id: 'mbid-1', title: 'Rumours', 'artist-credit': [], media: [{ format: 'CD' }] }
    const res = await lookupReleases(
      query({ title: 'Rumours' }),
      deps({ fetch: vi.fn(async () => Response.json({ releases: [release] })) }),
    )
    const body = (await res.json()) as { candidates: Array<{ mbid: string; format: string }> }
    expect(body.candidates).toHaveLength(1)
    expect(body.candidates[0]).toMatchObject({ mbid: 'mbid-1', format: 'cd' })
  })

  it('rejects an invalid or empty request with 400 and a readable message, without calling MusicBrainz', async () => {
    const d = deps()
    const bad = await lookupReleases(query({ barcode: '123' }), d)
    expect(bad.status).toBe(400)
    await expect(bad.json()).resolves.toEqual({ error: 'invalid_lookup', message: 'Invalid barcode' })
    const empty = await lookupReleases(query({}), d)
    expect(empty.status).toBe(400)
    await expect(empty.json()).resolves.toEqual({
      error: 'invalid_lookup',
      message: 'Provide a barcode, or an artist and/or title',
    })
    expect(d.throttle).not.toHaveBeenCalled()
    expect(d.fetch).not.toHaveBeenCalled()
  })

  it('maps network failure to 502, MusicBrainz 503 to 503, other errors and bad JSON to 502', async () => {
    const unreachable = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => Promise.reject(new TypeError('network'))) }),
    )
    expect(unreachable.status).toBe(502)
    await expect(unreachable.json()).resolves.toEqual({
      error: 'musicbrainz_unreachable',
      message: "Couldn't reach MusicBrainz. Try again, or enter the details manually.",
    })

    const busy = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('', { status: 503 })) }),
    )
    expect(busy.status).toBe(503)
    await expect(busy.json()).resolves.toEqual({
      error: 'musicbrainz_busy',
      message: 'MusicBrainz is busy. Try again in a moment.',
    })

    const failed = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('', { status: 500 })) }),
    )
    expect(failed.status).toBe(502)
    await expect(failed.json()).resolves.toEqual({ error: 'musicbrainz_error', message: 'MusicBrainz error 500' })

    const garbled = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('<html>')) }),
    )
    expect(garbled.status).toBe(502)
    await expect(garbled.json()).resolves.toEqual({
      error: 'musicbrainz_bad_response',
      message: 'MusicBrainz returned an unexpected response.',
    })
  })

  it('lets an unexpected error propagate, so the Worker answers its JSON 500', async () => {
    const d = deps({ throttle: vi.fn(async () => Promise.reject(new Error('boom'))) })
    await expect(lookupReleases(query({ barcode: '036000291452' }), d)).rejects.toThrow('boom')
  })
})
```

Create `workers/api/test/lookupDeps.ts`:

```ts
import type { LookupDeps } from '../src/lookup/handler'

/** For tests that never call /api/lookup: any MusicBrainz call fails the test. */
export const unusedLookup: LookupDeps = {
  fetch: async () => {
    throw new Error('unexpected MusicBrainz call')
  },
  throttle: async () => {},
}
```

Create `workers/api/test/lookup.test.ts`:

```ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import type { LookupDeps } from '../src/lookup/handler'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { startHarness, type Harness } from './harness'

let h: Harness
let tokens: TokenFactory
let env: Env
let lookup: LookupDeps
let worker: Worker

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.settle()
  await h.reset()
  lookup = {
    fetch: vi.fn(async () => Response.json({ releases: [{ id: 'mbid-1', title: 'Rumours' }] })),
    throttle: vi.fn(async () => {}),
  }
  worker = createWorker({ accessKeys: () => tokens.keys, lookup })
})
afterEach(() => vi.restoreAllMocks())

async function call(path: string, init: { method?: string; signedIn?: boolean } = {}): Promise<Response> {
  const headers = new Headers()
  if (init.signedIn ?? true) headers.set('Cf-Access-Jwt-Assertion', await tokens.sign())
  return worker.fetch(new Request(`https://spike.test${path}`, { method: init.method ?? 'GET', headers }), env, h.ctx)
}

describe('GET /api/lookup', () => {
  it('returns MusicBrainz candidates for a signed-in caller', async () => {
    const res = await call('/api/lookup?barcode=036000291452')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    const body = (await res.json()) as { candidates: Array<{ mbid: string }> }
    expect(body.candidates.map((c) => c.mbid)).toEqual(['mbid-1'])
    expect(lookup.throttle).toHaveBeenCalledOnce()
  })

  it('passes artist and title through', async () => {
    await call(`/api/lookup?artist=${encodeURIComponent('Björk')}&title=Post`)
    const [url] = vi.mocked(lookup.fetch).mock.calls[0]
    expect(new URL(String(url)).searchParams.get('query')).toBe('artist:"Björk" AND release:"Post"')
  })

  it('is behind Access: 401 without a token, and MusicBrainz is never called', async () => {
    const res = await call('/api/lookup?barcode=036000291452', { signedIn: false })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthenticated' })
    expect(lookup.fetch).not.toHaveBeenCalled()
  })

  it('fails closed while Access is not configured', async () => {
    const res = await worker.fetch(
      new Request('https://spike.test/api/lookup?barcode=036000291452', {
        headers: { 'Cf-Access-Jwt-Assertion': await tokens.sign() },
      }),
      { ...env, ACCESS_AUD: '' },
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'access_not_configured' })
    expect(lookup.fetch).not.toHaveBeenCalled()
  })

  it('answers a bad request with 400 and a readable message', async () => {
    const res = await call('/api/lookup?barcode=123')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_lookup', message: 'Invalid barcode' })
  })

  it('is GET only, and sends no CORS headers (same origin)', async () => {
    const post = await call('/api/lookup?barcode=036000291452', { method: 'POST' })
    expect(post.status).toBe(405)
    const options = await call('/api/lookup', { method: 'OPTIONS' })
    expect(options.status).toBe(405)
    const ok = await call('/api/lookup?barcode=036000291452')
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('turns an unexpected error into JSON 500 internal, logging the path but not the query', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(lookup.throttle).mockRejectedValue(new Error('boom'))
    const res = await call('/api/lookup?barcode=036000291452')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'internal' })
    expect(error).toHaveBeenCalledWith('unhandled', { path: '/api/lookup', message: 'boom' })
  })
})
```

- [ ] **Step 3: Run them and watch them fail**

Run: `npx vitest run --project worker test/lookupHandler.test.ts test/lookup.test.ts`
Expected: FAIL in both files.
- `lookupHandler.test.ts` can't load `src/lookup/handler.ts`: the moved file still imports `../_shared/musicbrainz.ts`, which no longer resolves, and it exports only `createLookupHandler`.
- In `lookup.test.ts`, the requests get `404 not_found`, because `/api/lookup` is not a route yet.

- [ ] **Step 4: Rewrite `workers/api/src/lookup/handler.ts`**

```ts
import { json } from '../http'
import { buildSearchUrl, mapSearchResponse, MB_USER_AGENT, parseLookupRequest } from '../shared/musicbrainz'

// Runtime-neutral: fetch and the throttle are passed in, so this is unit-tested without the network.

export type LookupDeps = {
  fetch: typeof fetch
  /** Resolves when the next MusicBrainz call may go out (≥1.1 s apart). */
  throttle(): Promise<void>
}

/** A refusal: `error` is a stable code, `message` is shown to the person as is. */
function refuse(status: number, error: string, message: string): Response {
  return json({ error, message }, status)
}

/**
 * GET /api/lookup?barcode=… or ?artist=…&title=… → { candidates }. Searches MusicBrainz with the
 * app's User-Agent, after the throttle, with a 10 s timeout.
 */
export async function lookupReleases(params: URLSearchParams, deps: LookupDeps): Promise<Response> {
  const parsed = parseLookupRequest(Object.fromEntries(params))
  if (!parsed.ok) return refuse(400, 'invalid_lookup', parsed.error)

  await deps.throttle()
  let res: Response
  try {
    res = await deps.fetch(buildSearchUrl(parsed.value), {
      headers: { 'User-Agent': MB_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    return refuse(502, 'musicbrainz_unreachable', "Couldn't reach MusicBrainz. Try again, or enter the details manually.")
  }
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 503) return refuse(503, 'musicbrainz_busy', 'MusicBrainz is busy. Try again in a moment.')
    return refuse(502, 'musicbrainz_error', `MusicBrainz error ${res.status}`)
  }

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    return refuse(502, 'musicbrainz_bad_response', 'MusicBrainz returned an unexpected response.')
  }
  return json({ candidates: mapSearchResponse(payload) })
}
```

What changed from the Edge Function handler, and why:
- There is no CORS or OPTIONS handling: the app and the API share one origin.
- GET with query parameters replaces POST with JSON.
- `{ error, message }` replaces `{ error: <text> }`, so the body matches the Worker's `{ error: <code> }` convention.
- Unbranched errors are no longer caught here: the Worker's top-level catch answers JSON `500 internal`, and logs only the path and message.
- `parseLookupRequest` is unchanged: `Object.fromEntries(params)` gives it the same `{ barcode }` or `{ artist, title }` object the POST body did.

- [ ] **Step 5: Add the route and the production deps**

Replace `workers/api/src/app.ts` with:

```ts
import type { JWTVerifyGetKey } from 'jose'
import { isAccessConfigured, verifyAccessRequest } from './auth'
import type { Env } from './env'
import { errorJson, json } from './http'
import { lookupReleases, type LookupDeps } from './lookup/handler'
import { getPhoto, putPhoto } from './photos'
import { createSpikeItem } from './spike/items'
import { ensureUser } from './users'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export type WorkerDeps = {
  /** Where the Access signing keys come from: the team's JWKS in production, a local set in tests. */
  accessKeys(env: Env): JWTVerifyGetKey
  /** MusicBrainz access for /api/lookup: the real fetch and throttle in production, fakes in tests. */
  lookup: LookupDeps
}

export type Caller = { userId: string; email: string }

export type RouteContext = {
  request: Request
  env: Env
  ctx: ExecutionContext
  caller: Caller
  params: Record<string, string>
}

type Route = {
  method: 'GET' | 'POST' | 'PUT'
  /** Named groups become `params`. */
  path: RegExp
  handle(rc: RouteContext): Promise<Response>
}

function routes(deps: WorkerDeps): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/me$/,
      handle: async ({ caller }) => json({ email: caller.email, userId: caller.userId }),
    },
    {
      // SPIKE ONLY: lets the signed-in owner create a personal test item to attach a photo to.
      method: 'POST',
      path: /^\/api\/spike\/items$/,
      handle: async ({ env, caller }) => json({ id: await createSpikeItem(env.DB, caller.userId) }, 201),
    },
    { method: 'PUT', path: /^\/api\/items\/(?<id>[^/]+)\/photo$/, handle: putPhoto },
    { method: 'GET', path: /^\/api\/items\/(?<id>[^/]+)\/photo$/, handle: getPhoto },
    {
      method: 'GET',
      path: /^\/api\/lookup$/,
      handle: ({ request }) => lookupReleases(new URL(request.url).searchParams, deps.lookup),
    },
  ]
}

async function authenticate(request: Request, env: Env, deps: WorkerDeps): Promise<Caller | Response> {
  const config = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD }
  // Check first: the remote key set can only be built from a valid team domain.
  if (!isAccessConfigured(config)) return errorJson(500, 'access_not_configured')
  const result = await verifyAccessRequest(request, config, deps.accessKeys(env))
  if (!result.ok) return errorJson(401, 'unauthenticated')
  return { userId: await ensureUser(env.DB, result.email), email: result.email }
}

/**
 * Blocks cross-site requests that change data. Browsers send Sec-Fetch-Site on every request;
 * without it (old clients, curl) fall back to comparing Origin, and allow when neither is present.
 */
function isAllowedWrite(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD') return true
  const site = request.headers.get('Sec-Fetch-Site')
  if (site !== null) return site === 'same-origin' || site === 'none'
  const origin = request.headers.get('Origin')
  return origin === null || origin === new URL(request.url).origin
}

export function createWorker(deps: WorkerDeps): Worker {
  const table = routes(deps)
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        return request.method === 'GET' ? json({ ok: true }) : errorJson(405, 'method_not_allowed')
      }

      const matches = table.map((route) => ({ route, match: route.path.exec(pathname) })).filter((m) => m.match)
      if (matches.length === 0) return errorJson(404, 'not_found')
      const hit = matches.find((m) => m.route.method === request.method)
      if (!hit?.match) return errorJson(405, 'method_not_allowed')

      if (!isAllowedWrite(request)) return errorJson(403, 'forbidden_origin')

      try {
        const caller = await authenticate(request, env, deps)
        if (caller instanceof Response) return caller
        return await hit.route.handle({ request, env, ctx, caller, params: { ...hit.match.groups } })
      } catch (error) {
        // Only the path and message are logged: never tokens or emails.
        console.error('unhandled', { path: pathname, message: error instanceof Error ? error.message : String(error) })
        return errorJson(500, 'internal')
      }
    },
  }
}
```

The only changes are the import, `WorkerDeps.lookup`, `ROUTES` becoming `routes(deps)` with the new entry, and `const table = routes(deps)`.

Replace `workers/api/src/index.ts` with:

```ts
import { createWorker } from './app'
import { remoteAccessKeys } from './auth'
import type { Env } from './env'
import { createThrottle } from './lookup/throttle'

// Per-isolate throttle (≥1.1 s between MusicBrainz calls). Phase 1 replaces it with the D1 throttle
// that holds across isolates, plus the release cache (PRD §4).
const throttle = createThrottle(1100)

export default createWorker({
  accessKeys: (env) => remoteAccessKeys(env.ACCESS_TEAM_DOMAIN),
  // fetch is wrapped so it is never called with `deps` as its receiver.
  lookup: { fetch: (input, init) => fetch(input, init), throttle },
}) satisfies ExportedHandler<Env>
```

`lookup` is required, so the three test files that build a Worker must pass one. In each of `workers/api/test/me.test.ts`, `hardening.test.ts` and `photos.test.ts`:
- add `import { unusedLookup } from './lookupDeps'` after the `./harness` import;
- change `createWorker({ accessKeys: () => tokens.keys })` to `createWorker({ accessKeys: () => tokens.keys, lookup: unusedLookup })`.

In `me.test.ts` also change line 66, `const unconfigured = createWorker({ accessKeys })`, to:

```ts
    const unconfigured = createWorker({ accessKeys, lookup: unusedLookup })
```

- [ ] **Step 6: Run the Worker tests**

Run: `npm run test:worker`
Expected: `Test Files  12 passed (12)` and `Tests  154 passed (154)`.

- [ ] **Step 7: Write the failing browser tests**

In `src/features/cloudflare/api.test.ts`, rename the suite from `describe('cloudflare spike api client', () => {` to `describe('worker api client', () => {`. Then insert these two tests just before `it('createSpikeItem POSTs and returns the new id', …)`:

```ts
  it('carries the Worker message as userMessage, or null when there is none', async () => {
    stubFetch(Response.json({ error: 'invalid_lookup', message: 'Invalid barcode' }, { status: 400 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({
      status: 400,
      code: 'invalid_lookup',
      userMessage: 'Invalid barcode',
    })
    stubFetch(Response.json({ error: 'too_large' }, { status: 413 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({ code: 'too_large', userMessage: null })
  })

  it('falls back to http_error when the error body is not JSON', async () => {
    stubFetch(new Response('<html>', { status: 502 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({ status: 502, code: 'http_error', userMessage: null })
  })
```

Replace `src/features/lookup/lookup.test.ts` with:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionExpiredError } from '../cloudflare/api'
import { lookupPath, lookupReleases } from './lookup'

const fetchMock = vi.fn<typeof fetch>()
const GENERIC = 'Lookup failed. Check your connection, or enter the details manually.'

function stubFetch(response: Response | Partial<Response>) {
  fetchMock.mockResolvedValue(response as Response)
  vi.stubGlobal('fetch', fetchMock)
}

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('lookupPath', () => {
  it('puts a barcode in the query', () => {
    expect(lookupPath({ barcode: '036000291452' })).toBe('/api/lookup?barcode=036000291452')
  })
  it('encodes artist and title, and leaves out empty ones', () => {
    expect(lookupPath({ artist: 'Björk', title: 'Post & More' })).toBe(
      '/api/lookup?artist=Bj%C3%B6rk&title=Post+%26+More',
    )
    expect(lookupPath({ artist: '', title: 'Rumours' })).toBe('/api/lookup?title=Rumours')
  })
})

describe('lookupReleases', () => {
  it('GETs /api/lookup on the same origin, without following redirects, and returns the candidates', async () => {
    stubFetch(Response.json({ candidates: [{ mbid: 'x' }] }))
    await expect(lookupReleases({ barcode: '036000291452' })).resolves.toEqual([{ mbid: 'x' }])
    expect(fetchMock).toHaveBeenCalledWith('/api/lookup?barcode=036000291452', {
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('returns [] when the Worker sends no candidates', async () => {
    stubFetch(Response.json({}))
    await expect(lookupReleases({ title: 'x' })).resolves.toEqual([])
  })

  it.each([
    [400, 'Invalid barcode'],
    [503, 'MusicBrainz is busy. Try again in a moment.'],
  ])('surfaces the Worker message on a %i response', async (status, message) => {
    stubFetch(Response.json({ error: 'some_code', message }, { status }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(message)
  })

  it.each([500, 502])('uses the generic message on a %i response', async (status) => {
    stubFetch(Response.json({ error: 'musicbrainz_error', message: 'MusicBrainz error 500' }, { status }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(GENERIC)
  })

  it('uses the generic message for a 4xx without a message (e.g. 401 unauthenticated)', async () => {
    stubFetch(Response.json({ error: 'unauthenticated' }, { status: 401 }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(GENERIC)
  })

  it('uses the generic message when the network fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(GENERIC)
  })

  it('passes an expired Access session through as SessionExpiredError', async () => {
    stubFetch({ type: 'opaqueredirect', status: 0, ok: false })
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toBeInstanceOf(SessionExpiredError)
  })
})
```

- [ ] **Step 8: Run them and watch them fail**

Run: `npx vitest run --project web src/features/cloudflare/api.test.ts src/features/lookup/lookup.test.ts`
Expected: FAIL.
- `userMessage` is `undefined` in the two new `api.test.ts` tests.
- `lookupPath is not a function` in `lookup.test.ts`; the old `lookup.ts` still calls supabase-js, so the `fetch` mock isn't called the way the tests expect.

- [ ] **Step 9: Update the browser client**

In `src/features/cloudflare/api.ts`:
- line 1 becomes `/** Thin client for the app's Worker API (same origin, behind Cloudflare Access). */`;
- `ApiError` becomes:

```ts
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** The Worker's `message`, when it sends one meant for the person (e.g. from /api/lookup). */
  readonly userMessage: string | null
  constructor(status: number, code: string, userMessage: string | null = null) {
    super(`Request failed (${status}: ${code})`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.userMessage = userMessage
  }
}
```

- `apiFetch` is exported, and its error branch reads `message`:

```ts
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // redirect: 'manual' — when the Access session has expired, Access answers with a redirect to its
  // sign-in page. Following it from fetch() would fail on CORS; 'manual' turns it into an
  // 'opaqueredirect' response we can recognise. A 401 from the Worker itself is different: Access let
  // the request through but the token was rejected (wrong AUD, team domain or keys), so it is an ApiError.
  const res = await fetch(path, { ...init, credentials: 'same-origin', redirect: 'manual' })
  if (res.type === 'opaqueredirect') throw new SessionExpiredError()
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: unknown; message?: unknown }
    const code = typeof body.error === 'string' ? body.error : 'http_error'
    const message = typeof body.message === 'string' && body.message ? body.message : null
    throw new ApiError(res.status, code, message)
  }
  return res
}
```

`getMe`, `createSpikeItem`, `uploadCover` and `coverUrl` stay unchanged.

Replace `src/features/lookup/lookup.ts` with:

```ts
import type { ReleaseCandidate } from '../../../workers/api/src/shared/musicbrainz'
import { ApiError, apiFetch, SessionExpiredError } from '../cloudflare/api'

export type LookupInput = { barcode: string } | { artist?: string; title?: string }

const GENERIC_FAILURE = 'Lookup failed. Check your connection, or enter the details manually.'

// The Worker's `message` is shown for client errors (4xx) and "busy" (503).
// Other failures (500, 502, network errors…) fall back to the generic message.
function hasUserFacingMessage(status: number): boolean {
  return (status >= 400 && status < 500) || status === 503
}

/** Same-origin URL for GET /api/lookup. Empty artist/title are left out. */
export function lookupPath(input: LookupInput): string {
  const params = new URLSearchParams()
  if ('barcode' in input) {
    params.set('barcode', input.barcode)
  } else {
    if (input.artist) params.set('artist', input.artist)
    if (input.title) params.set('title', input.title)
  }
  return `/api/lookup?${params.toString()}`
}

export async function lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]> {
  let res: Response
  try {
    res = await apiFetch(lookupPath(input))
  } catch (error) {
    if (error instanceof SessionExpiredError) throw error
    if (error instanceof ApiError && error.userMessage && hasUserFacingMessage(error.status)) {
      throw new Error(error.userMessage)
    }
    throw new Error(GENERIC_FAILURE)
  }
  const body = (await res.json()) as { candidates?: ReleaseCandidate[] }
  return body.candidates ?? []
}
```

`LookupSpikePage.tsx` needs nothing beyond the Step 1 import change. It shows `e.message`, so an expired session reads "Your sign-in has expired. Sign in again to continue."

- [ ] **Step 10: Run the whole suite, typecheck, lint, build, dry-run**

```bash
npm test
npm run typecheck && npm run lint && npm run build
npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc
```

Expected:
- `Test Files  24 passed (24)`, `Tests  238 passed (238)` (`web` 12/84, `worker` 12/154).
- `tsc -b` and oxlint are clean, and the build succeeds.
- The dry-run ends `--dry-run: exiting now.`

- [ ] **Step 11: Check the route locally (wiring and fail-closed)**

```bash
npm run cf:dev
```

In a second terminal:

```bash
curl -s http://localhost:8787/api/health
curl -s 'http://localhost:8787/api/lookup?barcode=036000291452'
```

Expected: `{"ok":true}`, then `{"error":"access_not_configured"}`: the route exists and is behind the Access check. Stop `cf:dev` with Ctrl-C. A real lookup is tried on the production URL in Task 4 (see Q5).

- [ ] **Step 12: Confirm nothing still points at `supabase/functions`**

Run: `git grep -n "supabase/functions\|_shared\|deno" -- . ':(exclude)docs' ':(exclude)package-lock.json' ':(exclude)supabase/config.jsonc'`
Expected: no output. `supabase/config.jsonc` (its `deno_version` setting) goes in Task 3.

- [ ] **Step 13: Commit**

```bash
git add -A workers/api src tsconfig.app.json vitest.config.ts .github/workflows/ci.yml
git status --short    # the supabase/functions moves and deletions are already staged by git mv / git rm
git commit -F - <<'EOF'
feat(worker): MusicBrainz lookup as GET /api/lookup behind Access

Moves the runtime-neutral barcode and MusicBrainz code and the throttle from
supabase/functions into workers/api/src (shared/ is also imported by the browser),
ports the handler and its tests to the Worker, and points the browser's lookup
at the route through apiFetch. Removes the Edge Function and its Deno CI job.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

Expected: `git status` is clean afterwards. `supabase/functions` is gone from the index; any untracked leftovers are removed in Task 3.

After the reviewer approves: `git push`. Then check that CI on PR #2 shows only the `web` and `worker` jobs, both green.

---

### Task 3: Remove Supabase, the keep-alive and their config; README

**Files:**
- Delete: `supabase/` (`config.jsonc`, `.gitignore`, `migrations/20261205000000_ping.sql`, plus the untracked `.temp/`)
- Delete: `workers/maintenance/` (`src/index.ts`, `src/index.test.ts`, `tsconfig.json`, `wrangler.toml`)
- Delete: `src/lib/supabase.ts`, `src/lib/env.ts`, `src/lib/env.test.ts`, `.env.example`
- Modify: `package.json` and `package-lock.json` (`npm uninstall @supabase/supabase-js supabase zod`)
- Modify: `vitest.config.ts` (web `include`, drop `env`, worker comment), `tsconfig.json` (drop the maintenance reference), `.gitignore` (drop `supabase/.env` and `supabase/.temp`), `src/app/routes.tsx:8` (comment)
- Modify: `README.md` (whole file)
- Modify: `docs/superpowers/plans/2026-12-05-phase-0-setup-and-spike.md` (one line added at the top, nothing else)

**Interfaces:**
- Consumes: Task 2's state. Nothing imports `supabase/`, `src/lib/` or `workers/maintenance/` any more: Task 2 Step 12 proved it for `supabase/functions`, and Step 3 below proves it for the rest.
- Produces: a tree with no Supabase code, dependencies, env vars or config. README describes the Cloudflare stack and points at Task 4 for setup.

- [ ] **Step 1: Delete the Supabase and keep-alive files**

```bash
git rm -r supabase workers/maintenance src/lib .env.example
rm -rf supabase workers/maintenance src/lib
```

The second line clears untracked leftovers, such as `supabase/.temp/cli-latest`.

- [ ] **Step 2: Remove the dependencies**

Run: `npm uninstall @supabase/supabase-js supabase zod`
Expected: `removed … packages`, with no errors. `package.json` no longer lists them.
- Leave `jose` at `^6.2.0`.
- Leave `wrangler`, `@cloudflare/workers-types` and every other dependency as is.
- If you're on Q2 option B, drop `zod` from the command.

- [ ] **Step 3: Update the config files**

`vitest.config.ts`: in the `web` project, replace

```ts
            include: ['src/**/*.test.{ts,tsx}', 'workers/maintenance/**/*.test.ts'],
            env: {
              // Dummy values so modules that read env can load in tests. Not secrets.
              VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
              VITE_SUPABASE_ANON_KEY: 'test-anon-key-not-a-secret-0000',
            },
```

with

```ts
            include: ['src/**/*.test.{ts,tsx}'],
```

In the `worker` project, change the comment `// Cloudflare spike API Worker: plain Node + local D1/R2 from wrangler's getPlatformProxy.` to:

```ts
          // The API Worker: plain Node + local D1/R2 from wrangler's getPlatformProxy.
```

`tsconfig.json` becomes:

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" },
    { "path": "./workers/api/tsconfig.json" },
    { "path": "./workers/api/tsconfig.test.json" }
  ]
}
```

`.gitignore`: delete the two lines `supabase/.env` and `supabase/.temp`. The `# env & secrets` block then ends with `.env`, `.env.local`, `.env.*.local`, `.wrangler`.

`src/app/routes.tsx` line 8 becomes:

```ts
// Spike pages pull in zxing and the image libraries, so they load on demand
```

- [ ] **Step 4: Rewrite `README.md`**

````markdown
# Music Collection Tracker

Track your vinyl, CDs, cassettes and more, alone or with family and friends.
Spec: [docs/prd.md](docs/prd.md) · Build plans: [docs/superpowers/plans](docs/superpowers/plans)

## How it runs
One Cloudflare Worker (`workers/api`) serves the built React app as static assets and the API under `/api/*`,
on `*.workers.dev`. Data is in D1, cover photos in a private R2 bucket (`mct-covers`), and Cloudflare Access
(one-time PIN) guards every request. See [docs/prd.md](docs/prd.md) §4.

## Requirements
- Node 22 (`nvm use`)
- Nothing else: local D1 and R2 run in workerd, which comes with `wrangler` (a dev dependency).

## Local development
```bash
npm ci
npm run dev                 # the app with Vite, without the API
npm run cf:migrate:local    # once: creates the local D1 tables
npm run cf:dev              # builds, then serves the app and /api/* with local D1 and R2
```
There is no Access in front of `cf:dev`, so every `/api/*` route except `/api/health` refuses the request:
`500 access_not_configured` while the Access vars are empty, `401 unauthenticated` once they are set.
The Worker tests (`npm run test:worker`) cover the API, with local D1 and R2 and signed test tokens.

## Checks
```bash
npm run lint && npm run typecheck && npm test && npm run build
npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc
```

## Deploy (owner)
Deploys are manual: `npm ci`, then `npm run cf:deploy`. Pass `--config workers/api/wrangler.jsonc` to any other
`wrangler` command. Never edit the Worker's variables in the dashboard: `wrangler deploy` overwrites them from
`workers/api/wrangler.jsonc`. First-time setup: Task 4 of
[the Phase 0 Cloudflare rework plan](docs/superpowers/plans/2026-12-06-phase-0-cloudflare-rework.md).

## Licence
MIT
````

- [ ] **Step 5: Mark the old Phase 0 plan as superseded**

Insert this as the new **first line** of `docs/superpowers/plans/2026-12-05-phase-0-setup-and-spike.md`, followed by one blank line, above `# Phase 0 – Setup & Spike Implementation Plan`. Change nothing else in that file:

```markdown
> **Superseded on 2026-12-06** by [the Phase 0 Cloudflare rework plan](2026-12-06-phase-0-cloudflare-rework.md) (PRD v0.3 moved the backend from Supabase to Cloudflare). Kept unchanged as history.
```

- [ ] **Step 6: Run every check**

```bash
npm test
npm run typecheck && npm run lint && npm run build
npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc
```

Expected:
- `Test Files  22 passed (22)`, `Tests  232 passed (232)` (`web` 10/78, `worker` 12/154).
- `tsc -b` and oxlint are clean, and the build succeeds.
- The dry-run ends `--dry-run: exiting now.`

- [ ] **Step 7: Prove Supabase is gone from code and config**

```bash
git grep -n -i "supabase\|VITE_SUPABASE\|maintenance\|zod" -- . ':(exclude)docs' ':(exclude)package-lock.json'
grep -c '"node_modules/@supabase\|"node_modules/supabase"\|"node_modules/zod"' package-lock.json
```

Expected:
- The `git grep` prints no output. `docs/` keeps its history on purpose: the PRD's decision log, the old plans and the spike docs.
- The `grep -c` prints `0`.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json vitest.config.ts tsconfig.json .gitignore src/app/routes.tsx README.md \
  docs/superpowers/plans/2026-12-05-phase-0-setup-and-spike.md
git status --short    # the deletions from Step 1 are already staged by git rm
git commit -F - <<'EOF'
chore: remove Supabase, the keep-alive worker and their config

Deletes supabase/, workers/maintenance, src/lib (supabase-js client and its env
vars), .env.example and the @supabase/supabase-js, supabase and zod packages.
D1 doesn't pause, and each cron job arrives with its feature. README now
describes the one-Worker Cloudflare stack. The old Phase 0 plan is marked
superseded.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

After the reviewer approves: `git push`.

---

### Task 4: Production setup, device tests and spike teardown (owner)

This task is mostly **owner steps** (Cloudflare account, dashboard, phones), marked 👤.
- The agent:
  - writes and commits the results template (Step 1), then stops and asks the owner to start;
  - makes the two config commits with the values the owner sends (Steps 3 and 6);
  - commits the filled-in results (Step 10).
- The runbook follows the spike's Task 6 as corrected by its live run (`docs/spikes/cloudflare-spike-results.md`, "Setup checks"):
  - **the Worker's Access tab**, not "Domains & Routes";
  - Scope **All traffic**;
  - a reusable **Allow / Include Emails** policy, because the pre-configured "Email domain" policy is unsafe;
  - One-time PIN only;
  - **1-week** application and global sessions;
  - `npm ci` before the npm scripts;
  - `--config workers/api/wrangler.jsonc` on wrangler commands;
  - **never edit vars in the dashboard**.
- Dashboard labels may have moved since 2026-12-06. Record any difference in the results doc.

**Files:**
- Modify: `docs/spikes/phase-0-results.md` (Step 1 template, Step 10 results)
- Modify: `workers/api/wrangler.jsonc` (Step 3: `database_id`; Step 6: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`)

**Interfaces:**
- Consumes:
  - Tasks 1–3: npm scripts `cf:migrate:remote` and `cf:deploy`;
  - routes `/api/health`, `/api/me`, `/api/lookup`, `/api/spike/items` and `/api/items/:id/photo`;
  - pages `/spike/scan`, `/spike/photo`, `/spike/lookup` and `/spike/cloudflare`;
  - `workers/api/test/config.test.ts`, which must stay green after each config commit.
- Produces:
  - production on `https://music-collection-tracker.<subdomain>.workers.dev`, behind Access;
  - a filled-in `docs/spikes/phase-0-results.md`;
  - spike resources deleted.

- [ ] **Step 1: Turn the results doc into the production template, then stop**

Replace the whole of `docs/spikes/phase-0-results.md` with this. The scan, photo-prep and lookup tables are kept as they were; only the Supabase setup rows are replaced:

```markdown
# Phase 0 – real-device results

Test URL: https://music-collection-tracker.<your-subdomain>.workers.dev
Runbook: `docs/superpowers/plans/2026-12-06-phase-0-cloudflare-rework.md`, Task 4.
Access application session: 1 week. Global session timeout: 1 week.

Required for Phase 0: the setup checks, the MusicBrainz lookup and the cover upload sections. Barcode scanning
and photo preparation need no backend; they were never run, so run them in the same session (Q3).

## Production setup checks
| Check | Result |
|---|---|
| `npx wrangler d1 create music-collection-tracker` printed a `database_id` (committed in `workers/api/wrangler.jsonc`) | |
| `npm run cf:migrate:remote` applied `0001_initial_schema.sql` | |
| R2 `mct-covers` exists. `npx wrangler r2 bucket dev-url get mct-covers`: public access via r2.dev disabled. `npx wrangler r2 bucket domain list mct-covers`: no custom domains | |
| R2 `mct-backups` exists, same checks, and is not bound to the Worker | |
| `npm run cf:deploy` printed `https://music-collection-tracker.<subdomain>.workers.dev` | |
| Before Access: `/api/health` → `{"ok":true}`, `/api/me` → `{"error":"access_not_configured"}` | |
| Worker → **Access** tab → "Protect this Worker behind Access", Scope **All traffic** | |
| Reusable policy `mct-users`: Allow, Include → Emails = owner's email only. No "Email domain" or "Cloudflare account" policy attached | |
| Login methods on the application: One-time PIN only | |
| Application session duration 1 week; Zero Trust global session timeout 1 week | |
| Right after enabling Access: `curl -sI <url>/api/me` → 302 to `<team>.cloudflareaccess.com`, or 403; never an app response | |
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
```

```bash
git add docs/spikes/phase-0-results.md
git commit -F - <<'EOF'
docs(phase-0): production setup and device-test template for Cloudflare

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
git push
```

Then **stop and ask the owner** to do Steps 2–9. Say which values to send back: the D1 `database_id` (Step 2), then the team domain and the AUD tag (Step 5).

- [ ] **Step 2 👤: Log in, then create the D1 database**

From the repo root, on the branch, after `git pull`:

```bash
npm ci
npx wrangler login
npx wrangler whoami
npx wrangler d1 create music-collection-tracker
```

Expected:
- `whoami` shows your account.
- `d1 create` prints a block with `"database_name": "music-collection-tracker"` and a `"database_id": "<uuid>"`.

Send the agent the `database_id`. It is not a secret.

- [ ] **Step 3 (agent): Commit the `database_id`**

In `workers/api/wrangler.jsonc`, replace the comment line `// database_id is added by the owner's setup (not a secret).` with the id:

```jsonc
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "music-collection-tracker",
      "database_id": "<the UUID the owner sent>",
      "migrations_dir": "migrations"
    }
  ],
```

```bash
npm run test:worker
git add workers/api/wrangler.jsonc
git commit -F - <<'EOF'
chore(worker): point DB at the production D1 database

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
git push
```

Expected: `Tests  154 passed (154)`. `config.test.ts` checks that the id is a UUID. Tell the owner to `git pull`.

- [ ] **Step 4 👤: Migrate, create the buckets, first deploy (before Access)**

```bash
git pull
npm run cf:migrate:remote
npx wrangler r2 bucket create mct-covers
npx wrangler r2 bucket create mct-backups
npx wrangler r2 bucket dev-url get mct-covers
npx wrangler r2 bucket domain list mct-covers
npx wrangler r2 bucket dev-url get mct-backups
npm run cf:deploy
```

Expected:
- the migration table shows `0001_initial_schema.sql │ ✅`;
- both buckets are created;
- `dev-url get` says public access via the r2.dev URL is **disabled**, and `domain list` shows no custom domains. In the dashboard, **R2** → each bucket → **Settings**: leave Public access off;
- the deploy ends with `https://music-collection-tracker.<subdomain>.workers.dev`.

Then check, and record in the "Production setup checks" table:
- `curl -s https://<url>/api/health` → `{"ok":true}`
- `curl -s https://<url>/api/me` → `{"error":"access_not_configured"}`

The Worker is publicly reachable until Step 5. With the vars empty, the API refuses everything except health. Do Step 5 straight away.

- [ ] **Step 5 👤: Protect the Worker with Access (One-time PIN, 1 week)**
  1. **Reusable policy first.** Zero Trust → **Access controls** → **Policies** → **Add a policy**:
     - name `mct-users`;
     - Action **Allow**;
     - *Include* → **Emails** → your email only;
     - session duration **1 week**.

     Don't use the pre-configured "Email domain" policy: it lets in everyone at a mail domain. Don't use "Cloudflare account" either. See Q1 for the email-list alternative.
  2. **Global session timeout.** Zero Trust → **Settings** → **Authentication** → **Global session timeout** → **1 week**. The spike set it to 15 minutes, so check it.
  3. **One-time PIN** must exist as a login method. Zero Trust → **Settings** → **Authentication** → **Login methods**; it was added for the spike.
  4. **Protect the Worker.** Workers & Pages → `music-collection-tracker` → **Access** tab → **Protect this Worker behind Access**:
     - **Scope: All traffic**. The default, "Previews only", leaves production public.
     - Select the reusable policy `mct-users`, and no other policy.
     - In the application that opens, set **Login methods** to **One-time PIN only**, and **Application session duration** to **1 week**.
     - Copy the **Application Audience (AUD) Tag**.
  5. **Check right away:** `curl -sI https://<url>/api/me`. Expected: `302` to `https://<team>.cloudflareaccess.com/…`, or `403`; never a response from the app.
  6. **Send the agent** the team domain, exactly `https://<team>.cloudflareaccess.com` (Zero Trust → Settings; with `https://`, no trailing slash), and the AUD tag. Neither is a secret.

- [ ] **Step 6 (agent): Commit the Access vars**

In `workers/api/wrangler.jsonc`, set the two vars. Keep the three comment lines above them:

```jsonc
    "ACCESS_TEAM_DOMAIN": "https://<team>.cloudflareaccess.com",
    "ACCESS_AUD": "<AUD tag>"
```

```bash
npm run test:worker
git add workers/api/wrangler.jsonc
git commit -F - <<'EOF'
chore(worker): point the Worker at the production Access app

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
git push
```

Expected: `Tests  154 passed (154)`. `config.test.ts` checks both formats: the team domain matches `https://<team>.cloudflareaccess.com`, and the AUD is 64 hex characters. If it fails, the values were pasted wrong: ask again rather than loosening the test. Tell the owner to `git pull`.

- [ ] **Step 7 👤: Redeploy and sign in**

```bash
git pull
npm run cf:deploy
```

Open `https://<url>/spike/cloudflare` in a private window.
- Expected: the Access PIN page. After the PIN (it can take 1–2 minutes; check spam), the page shows `Signed in as <your email>`.
- If it says "The server rejected your sign-in", check Workers Logs for `access_auth_failed`: its `claim` shows whether the AUD or the team domain is wrong. Fix the values with the agent (Step 6), never in the dashboard.
- Also confirm in the Worker's **Settings**: no preview URLs, and no Cron Triggers.

- [ ] **Step 8 👤: Run the device tests on the production URL**

Fill in `docs/spikes/phase-0-results.md`. Install the app from `/spike/cloudflare` (Add to Home Screen) if you want to retest inside the installed app.
- **Required:**
  - **MusicBrainz lookup** (`/spike/lookup`), every row;
  - **Cover upload via R2** (`/spike/cloudflare`): "Create test item", then an **iPhone camera photo (HEIC)**, then a library photo;
  - read CPU times from Workers & Pages → `music-collection-tracker` → **Observability** (field `$workers.cpuTimeMs`). Watch for any `exceededCpu` outcome, which is the Workers Paid trigger in PRD §0.
- **Also run now (Q3):** **Barcode scanning** (`/spike/scan`) and **Cover photo preparation** (`/spike/photo`) on the iPhone, Android and desktop.
- Note anything that failed and the fix you want under "Decisions for Phase 1".

- [ ] **Step 9 👤: Delete the spike resources, only after every required row is OK**

Run these from the repo root **without** `--config`: with it, wrangler would target the production Worker. Each command names the spike resource explicitly:

```bash
npx wrangler delete music-collection-tracker-spike
npx wrangler d1 delete music-collection-tracker-spike
```

- **R2 `covers`:** a bucket must be empty before it can be deleted. Dashboard → **R2** → `covers` → **Objects** → select all → **Delete**. Then run `npx wrangler r2 bucket delete covers`.
- **Access:** Zero Trust → **Access controls** → **Applications** → the spike application (`music-collection-tracker-spike.<subdomain>.workers.dev`) → **Delete**. Then **Policies** → `spike-owner-only` → **Delete**. Don't touch `mct-users`.
- **If you ever created them** (the old Task 8 never ran, so probably not): delete the Worker `music-collection-tracker-maintenance` (`npx wrangler delete music-collection-tracker-maintenance`) and the Supabase project.
- **Check:** `npx wrangler d1 list` and `npx wrangler r2 bucket list` show only `music-collection-tracker`, `mct-covers` and `mct-backups`. `https://<url>/spike/cloudflare` still works.

Fill in the "Spike teardown" table, then send the doc's changes to the agent, or commit them yourself.

- [ ] **Step 10 (agent): Commit the results**

```bash
git add docs/spikes/phase-0-results.md
git commit -F - <<'EOF'
docs(phase-0): record production setup, device tests and spike teardown

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
git push
```

Expected: CI on PR #2 is green (`web`, `worker`). Phase 0 is done when every required row is OK and the spike resources are gone. Then ask the owner whether PR #2 is ready to merge into `main`.

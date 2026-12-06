# Cloudflare Spike Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Answer the risks in section 6 of `docs/cloudflare-migration.md` (branch `docs/cloudflare-migration-design`) with evidence. Do this before any PRD or plan rewrite. The four questions are:
- Does Cloudflare Access one-time-PIN sign-in work in the installed iPhone PWA, including after the session expires?
- Are `leaveHousehold` and `transferOwnership` all-or-nothing as single D1 batches?
- What is the per-request CPU time on the Workers Free plan?
- Does private R2 photo upload and view work through the Worker?

**Architecture:**
- One Cloudflare Worker (`workers/api/`) on `*.workers.dev` serves both the built Vite app (Workers static assets from `dist/`) and `/api/*`, which runs Worker-first.
- Cloudflare Access (one-time PIN) sits in front of the whole hostname. The Worker verifies the `Cf-Access-Jwt-Assertion` JWT with `jose`, maps the email to a D1 `users` row, and enforces permissions in TypeScript.
- Household changes are single `db.batch()` calls made conditional with a `batch_guard` CHECK table.
- Covers go to a private R2 bucket `covers`, through the Worker only.
- Worker tests run in plain Node (Vitest 5, `environment: 'node'`). They use local D1 and R2 from wrangler's `getPlatformProxy`.

**Tech Stack:** Node 22, wrangler 4.171.0 (Workers static assets, D1, R2, Workers Logs), jose 6.3.0, @cloudflare/workers-types 5.20261203.1, Vitest 5.1.2 (projects `web` = jsdom, `worker` = node), TypeScript 7, React 19 + react-router 8 (Phase 0 app shell), oxlint.

**Spec:** the owner's decisions below, plus `docs/cloudflare-migration.md` §6 (on branch `docs/cloudflare-migration-design`) and `docs/prd.md` (F2 household rules, edge cases: photo limits).

## Open questions for the owner

**Answered 2026-12-05:** Q1: use the PRD rules. Q2: commit them. Q3: the simple rule is OK for the spike. These are the defaults below, and nothing else changes.

- **Q1. Household leave rules.** The planning brief sketched these rules:
  - a leaving owner must transfer ownership first;
  - the last member leaving deletes the household *and its items*.

  The PRD (§0 decisions, F2, edge cases) says otherwise:
  - ownership passes **automatically** to the longest-standing member (`joined_at`, tie-break user id);
  - when the last member leaves, owned items **go back to their owners' personal collections** and wishlist and trash are discarded.

  **This plan follows the PRD.** The atomicity evidence (Task 3) is the same either way. Say if you want the brief's version instead.
- **Q2. Committing `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` to the public repo.** Task 6 puts both in `workers/api/wrangler.jsonc` `vars` and commits them.
  - Neither is a secret. Anyone who opens the site is redirected to `https://<team>.cloudflareaccess.com`, and the AUD is inside every token Access issues.
  - **Default: commit them.** The alternative is to set them in the dashboard and add `"keep_vars": true`.
- **Q3. Who may see an item's photo in the spike.** The rule used here: a personal item (no household) is visible to its owner only. Once an item is in a household's collection, only CURRENT members of that household may view or change its photo.
  - It doesn't model PRD "personal collection visible to my households", which is Phase 2 work.
  - A former member loses access to their own item that stayed in the household, even though they still own the row.
  - **Default: OK for the spike.** The real rule set is written in Phase 2.

## Global Constraints

- **Branch:** `spike/cloudflare`, created off `feat/phase-0-setup-and-spike` (PR #2), already checked out.
  - Reuse Phase 0 code (app shell, routes, `prepareCoverImage`, theme).
  - **Do NOT modify PR #2's branch.** The spike PR's base is `feat/phase-0-setup-and-spike`.
- **Hosting under test:** **one Worker serving the built app (Workers static assets) plus `/api/*`**, on `*.workers.dev`. Not Pages.
- **Sign-in:** **Cloudflare Access with email one-time PIN**, on the Zero Trust free plan.
  - The app reads identity from the `Cf-Access-Jwt-Assertion` header and verifies the token:
    - signature via the team JWKS at `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`;
    - `aud` equal to the Access app's AUD tag;
    - `iss` equal to the team domain;
    - expiry.
  - **No sign-in code of our own and no email service.**
- **Plan:** Workers **Free plan**: 10 ms CPU per request, 100k requests a day, D1 free limits.
  - Avoid needless D1 writes. For example, `/api/me` reads before it writes.
- **Versions (checked 2026-12-05):**
  - wrangler 4.171.0 (already a devDependency);
  - @cloudflare/workers-types 5.20261203.1;
  - jose 6.3.0;
  - vitest 5.1.2, TypeScript 7.0.2, Node 22.
  - **Do not use `@cloudflare/vitest-pool-workers`**: 0.23.0 needs vitest ^4.1, which is incompatible with vitest 5.
  - `@cloudflare/vite-plugin` is not needed.
- **Atomic household changes:**
  - `leaveHousehold` and `transferOwnership` each run as **ONE `db.batch()`**.
  - Conditional invariants use the `batch_guard` pattern: `CHECK (ok = 1)`, `INSERT ... SELECT CASE WHEN <invariant> THEN 1 ELSE 0 END`, then `DELETE FROM batch_guard`.
  - Tests prove that a failure leaves nothing half-done.
- **Photos:**
  - Uploads go through the Worker into a **private** R2 bucket named `covers`, and are viewed through the Worker with a permission check.
  - Only `image/jpeg`, `image/png` or `image/webp`, **≤ 10 MB**.
  - Object keys are never guessable and never sent to the browser. Responses use `private` cache headers.
  - Never enable public access, an `r2.dev` URL or a custom domain on the bucket.
- **CPU measurement:** `observability.enabled` is on in the wrangler config. The owner reads per-invocation CPU time from Workers Logs for `/api/me`, `/api/items/:id/photo` upload and download, and records it in `docs/spikes/cloudflare-spike-results.md`.
- **PWA:** a minimal web app manifest linked with `crossorigin="use-credentials"`, plus Apple standalone meta tags. Record whether the manifest loads under Access.
- **Spike-only code** (the test-item seed endpoint and page) is marked `SPIKE ONLY` in a comment and lives under `spike` paths.
- **Repo is public, MIT licence.** Never commit secrets. `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are not secrets (see Q2).
- **TypeScript:**
  - `verbatimModuleSyntax` and `erasableSyntaxOnly` are on. Use `import type`, and no enums, parameter properties or namespaces.
  - Worker source is typed with `@cloudflare/workers-types` only (no DOM, no Node).
- **Tests:** Vitest with `globals: false`, so import `describe/it/expect/vi` explicitly. `npm test` runs both Vitest projects (`web`, `worker`).
- **UI:** reuse the Phase 0 retro classes and colour tokens only (`paper`, `paper-dark`, `ink`, `mustard`, `teal`, `maroon`). English copy.
- **Commits:** one per task (Task 6 has several, for owner checkpoints). Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
  ```
- **Owner-only steps** (accounts, dashboard, devices) are marked 👤. The agent prepares everything, then stops and asks the owner.

### Verified while writing this plan (2026-12-05, this container)

- A Vitest 5 `environment: 'node'` project can run all the code in Tasks 1–4. It:
  - starts one `getPlatformProxy({ configPath, persist: false })` per file in `beforeAll` (about 1–2 s);
  - applies the migration SQL;
  - resets tables in `beforeEach`;
  - calls `proxy.dispose()` in `afterAll`.

  47 worker tests passed, and so did `tsc -b`, `oxlint`, `vite build`, `wrangler deploy --dry-run`, and `wrangler dev` serving `/api/health`, `/spike/cloudflare` (SPA fallback) and `/manifest.webmanifest` (`application/manifest+json`).
- **Local D1 behaviour:**
  - foreign keys are enforced and `ON DELETE CASCADE` works;
  - a failed guard throws `D1_ERROR: CHECK constraint failed: ok = 1: SQLITE_CONSTRAINT ...`.
- **Wrangler 4.171 schema:**
  - `assets` keys are `directory`, `binding`, `html_handling`, `not_found_handling` (`single-page-application`), `base_path` and `run_worker_first` (`string[] | boolean`);
  - `d1_databases[].database_id` is optional (local and dry-run work without it);
  - `observability` takes `enabled` and `head_sampling_rate`;
  - `preview_urls` defaults to `false`.
- **Not verifiable here** (the spike exists to find out): Access behaviour on a real device, the dashboard labels in Task 6, and real CPU numbers.

---

## File structure (end of the spike)

```
workers/api/                               The spike API Worker (also serves dist/ as static assets)
  wrangler.jsonc                           name, main, assets, D1 DB, R2 COVERS, Access vars, observability
  tsconfig.json                            Worker source typecheck (workers-types only)
  tsconfig.test.json                       Worker tests typecheck (workers-types + node)
  migrations/0001_spike_schema.sql         users, households, household_members, items, batch_guard
  src/index.ts                             Production entry: createWorker with the team's remote JWKS
  src/app.ts                               Router, auth gate, route table
  src/env.ts                               Env bindings type
  src/http.ts                              JSON response helpers
  src/auth.ts                              Access JWT verification (jose) + remote JWKS cache
  src/users.ts                             ensureUser(email) → users.id
  src/batchGuard.ts                        guard() statements + isGuardFailure()
  src/households.ts                        leaveHousehold / transferOwnership as single batches
  src/items.ts                             findAccessibleItem (permission)
  src/spike/items.ts                       SPIKE ONLY createSpikeItem
  src/photos.ts                            PUT/GET /api/items/:id/photo (R2)
  test/harness.ts                          getPlatformProxy start/reset/dispose + waitUntil collector
  test/accessTokens.ts                     Local RS256 keys and signed test tokens
  test/fixtures.ts                         D1 seed helpers + snapshot()
  test/health.test.ts  test/auth.test.ts  test/me.test.ts  test/households.test.ts  test/photos.test.ts
src/features/cloudflare/api.ts (+ .test.ts) Browser client: getMe, createSpikeItem, uploadCover, coverUrl
src/pages/spike/CloudflareSpikePage.tsx (+ .test.tsx)  /spike/cloudflare device test page
src/app/routes.tsx                         + lazy route spike/cloudflare
src/app/AppShell.test.tsx                  + the fourth spike route
src/app/pwa.test.ts                        Manifest link + Apple meta tags + manifest contents
index.html                                 Manifest link (use-credentials), Apple standalone meta tags
public/manifest.webmanifest                Minimal manifest, start_url /spike/cloudflare
public/icons/{icon-192,icon-512,apple-touch-icon}.png   Generated by scripts/make-spike-icons.mjs
scripts/make-spike-icons.mjs               Writes the three PNG icons (Node zlib only)
vitest.config.ts                           Two projects: web (jsdom, as before) and worker (node)
tsconfig.json                              + references to workers/api/tsconfig{,.test}.json
package.json                               + jose, @cloudflare/workers-types, test:worker, cf:* scripts
.github/workflows/ci.yml                   web job runs --project web, new worker job
docs/spikes/cloudflare-spike-results.md    Owner checklist + results tables + Decision
```

---

### Task 1: Worker scaffold, local D1/R2 test harness and CI

**Files:**
- Create: `workers/api/wrangler.jsonc`, `workers/api/tsconfig.json`, `workers/api/tsconfig.test.json`, `workers/api/migrations/0001_spike_schema.sql`, `workers/api/src/env.ts`, `workers/api/src/http.ts`, `workers/api/src/app.ts`, `workers/api/src/index.ts`, `workers/api/test/harness.ts`
- Modify: `package.json`, `package-lock.json`, `vitest.config.ts`, `tsconfig.json`, `.github/workflows/ci.yml`
- Test: `workers/api/test/health.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces:
  - `type Env = { DB: D1Database; COVERS: R2Bucket; ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string }` (`workers/api/src/env.ts`)
  - `json(body: unknown, status = 200, headers: Record<string, string> = {}): Response` (sets `Cache-Control: no-store`), `errorJson(status: number, error: string): Response` → body `{ error }` (`workers/api/src/http.ts`)
  - `type Worker = { fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> }` and `createWorker()` (`workers/api/src/app.ts`; Task 2 adds a `deps` parameter)
  - `startHarness(): Promise<Harness>`, `type Harness = { env: Env; ctx: ExecutionContext; settle(): Promise<void>; reset(): Promise<void>; dispose(): Promise<void> }` (`workers/api/test/harness.ts`). `ctx.waitUntil` promises are collected, and `settle()` awaits them.
  - D1 tables `users`, `households`, `household_members`, `items` and `batch_guard` (columns are in the migration below).
  - npm scripts `test` (both projects), `test:worker`, `cf:dev`, `cf:deploy`, `cf:migrate:local`, `cf:migrate:remote`.

- [ ] **Step 1: Install the Worker dependencies**

```bash
npm install jose@6.3.0
npm install -D @cloudflare/workers-types@5.20261203.1
```

Expected: `package.json` gains `"jose": "^6.3.0"` in `dependencies` and `"@cloudflare/workers-types": "^5.20261203.1"` in `devDependencies`.

- [ ] **Step 2: Create `workers/api/wrangler.jsonc`**

```jsonc
// Cloudflare spike: one Worker serves the built app (static assets from ../../dist) and /api/*.
{
  "$schema": "../../node_modules/wrangler/config-schema.json",
  "name": "music-collection-tracker-spike",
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
      "database_name": "music-collection-tracker-spike",
      "migrations_dir": "migrations"
    }
  ],
  "r2_buckets": [{ "binding": "COVERS", "bucket_name": "covers" }],
  "vars": {
    // Filled in by the owner in Task 6 (not secrets: both are visible in every Access token).
    "ACCESS_TEAM_DOMAIN": "",
    "ACCESS_AUD": ""
  },
  // Workers Logs: per-invocation CPU time is read from here (see docs/spikes/cloudflare-spike-results.md).
  "observability": { "enabled": true, "head_sampling_rate": 1 }
}
```

`database_id` is added in Task 6, after the owner creates the remote database. Local D1, the tests and `--dry-run` don't need it.

- [ ] **Step 3: Create `workers/api/migrations/0001_spike_schema.sql`**

```sql
-- Cloudflare spike schema (D1 / SQLite). Minimal subset of PRD section 4.1.
-- Statements are split on semicolons by the test harness, so never put a semicolon in a comment.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE household_members (
  household_id TEXT NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (household_id, user_id)
);

-- household_id NULL means the item is in its owner's personal collection.
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users (id),
  household_id TEXT REFERENCES households (id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'owned' CHECK (status IN ('owned', 'wishlist')),
  former_member_name TEXT,
  photo_key TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX items_household_id ON items (household_id);

-- Always empty. A batch inserts 1 (invariant holds) or 0 (CHECK fails, whole batch rolls back),
-- then deletes the row again. See workers/api/src/batchGuard.ts.
CREATE TABLE batch_guard (ok INTEGER NOT NULL CHECK (ok = 1));
```

- [ ] **Step 4: Create the Worker tsconfigs and reference them from the root**

`workers/api/tsconfig.json` (Worker source: Workers runtime types only, no DOM and no Node):

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "../../node_modules/.tmp/tsconfig.api.tsbuildinfo",
    "target": "es2023",
    "lib": ["ES2023"],
    "module": "esnext",
    "types": ["@cloudflare/workers-types"],
    "skipLibCheck": true,

    /* Bundler mode */
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,

    /* Linting */
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"]
}
```

`workers/api/tsconfig.test.json` (the tests also use Node: `node:fs`, `node:path`, wrangler):

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "tsBuildInfoFile": "../../node_modules/.tmp/tsconfig.api-test.tsbuildinfo",
    "types": ["@cloudflare/workers-types", "node"]
  },
  "include": ["src", "test"]
}
```

Replace the root `tsconfig.json` with:

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" },
    { "path": "./workers/maintenance/tsconfig.json" },
    { "path": "./workers/api/tsconfig.json" },
    { "path": "./workers/api/tsconfig.test.json" }
  ]
}
```

- [ ] **Step 5: Split `vitest.config.ts` into two projects**

Replace the whole file. The `web` project is the old config unchanged, except that its last include glob is narrowed to `workers/maintenance/**`.

```ts
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: 'web',
            environment: 'jsdom',
            globals: false,
            // Process only index.css so the contrast test can read it via ?raw; other CSS stays stubbed.
            css: { include: [/index\.css/] },
            setupFiles: ['./src/test/setup.ts'],
            include: [
              'src/**/*.test.{ts,tsx}',
              'supabase/functions/_shared/**/*.test.ts',
              'supabase/functions/*/handler.test.ts',
              'workers/maintenance/**/*.test.ts',
            ],
            env: {
              // Dummy values so modules that read env can load in tests. Not secrets.
              VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
              VITE_SUPABASE_ANON_KEY: 'test-anon-key-not-a-secret-0000',
            },
          },
        },
        {
          // Cloudflare spike API Worker: plain Node + local D1/R2 from wrangler's getPlatformProxy.
          // Not @cloudflare/vitest-pool-workers: its latest release needs vitest ^4.1.
          test: {
            name: 'worker',
            root: './workers/api',
            environment: 'node',
            globals: false,
            include: ['test/**/*.test.ts'],
            hookTimeout: 60_000,
          },
        },
      ],
    },
  }),
)
```

- [ ] **Step 6: Create the test harness `workers/api/test/harness.ts`**

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import type { Env } from '../src/env'

const CONFIG_PATH = resolve(import.meta.dirname, '../wrangler.jsonc')
const MIGRATION = resolve(import.meta.dirname, '../migrations/0001_spike_schema.sql')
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
 * migration. Takes a few seconds: call once per test file in beforeAll, dispose in afterAll.
 */
export async function startHarness(): Promise<Harness> {
  const proxy = await getPlatformProxy<Env>({ configPath: CONFIG_PATH, persist: false })
  const env = proxy.env
  const statements = readFileSync(MIGRATION, 'utf8')
    .split(';')
    .map((s) => s.replace(/--.*$/gm, '').trim())
    .filter(Boolean)
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)))
  const pending: Promise<unknown>[] = []
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext
  return {
    env,
    ctx,
    async settle() {
      await Promise.all(pending.splice(0))
    },
    async reset() {
      await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)))
      const listed = await env.COVERS.list()
      if (listed.objects.length > 0) await env.COVERS.delete(listed.objects.map((o) => o.key))
    },
    dispose: () => proxy.dispose(),
  }
}
```

- [ ] **Step 7: Write the failing test `workers/api/test/health.test.ts`**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import worker from '../src/index'
import { startHarness, type Harness } from './harness'

let h: Harness

beforeAll(async () => {
  h = await startHarness()
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.reset()
})

describe('worker scaffold', () => {
  it('answers GET /api/health', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/health'), h.env, h.ctx)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('returns JSON 404 for unknown /api paths', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/nope'), h.env, h.ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('has the spike schema in local D1', async () => {
    const { results } = await h.env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'households', 'household_members', 'items', 'batch_guard') ORDER BY name",
    ).all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual(['batch_guard', 'household_members', 'households', 'items', 'users'])
  })

  it('has a local R2 bucket bound as COVERS', async () => {
    await h.env.COVERS.put('covers/probe/x.jpg', new Uint8Array([1, 2, 3]))
    const obj = await h.env.COVERS.get('covers/probe/x.jpg')
    expect(obj?.size).toBe(3)
  })
})
```

- [ ] **Step 8: Run it to verify it fails**

Run: `npx vitest run --project worker`
Expected: FAIL `|worker| test/health.test.ts` with `Error: Cannot find module '../src/index'`.

- [ ] **Step 9: Write the minimal Worker**

`workers/api/src/env.ts`:

```ts
export type Env = {
  DB: D1Database
  COVERS: R2Bucket
  /** Full origin of the Zero Trust team, e.g. https://example.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN: string
  /** Application Audience (AUD) tag of the Access application. */
  ACCESS_AUD: string
}
```

`workers/api/src/http.ts`:

```ts
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

export function errorJson(status: number, error: string): Response {
  return json({ error }, status)
}
```

`workers/api/src/app.ts`:

```ts
import type { Env } from './env'
import { errorJson, json } from './http'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export function createWorker(): Worker {
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        if (request.method !== 'GET') return errorJson(405, 'method_not_allowed')
        return json({ ok: true })
      }
      return errorJson(404, 'not_found')
    },
  }
}
```

`workers/api/src/index.ts`:

```ts
import type { Env } from './env'
import { createWorker } from './app'

export default createWorker() satisfies ExportedHandler<Env>
```

- [ ] **Step 10: Run the tests to verify they pass**

Run: `npx vitest run --project worker`
Expected: PASS, `Test Files  1 passed (1)`, `Tests  4 passed (4)`.

- [ ] **Step 11: Add the npm scripts**

In `package.json` `"scripts"`, keep every existing script and add these five:

```json
{
  "scripts": {
    "test:worker": "vitest run --project worker",
    "cf:dev": "npm run build && wrangler dev --config workers/api/wrangler.jsonc",
    "cf:deploy": "npm run build && wrangler deploy --config workers/api/wrangler.jsonc",
    "cf:migrate:local": "wrangler d1 migrations apply DB --local --config workers/api/wrangler.jsonc",
    "cf:migrate:remote": "wrangler d1 migrations apply DB --remote --config workers/api/wrangler.jsonc"
  }
}
```

`"test": "vitest run"` stays as it is and now runs both projects.

- [ ] **Step 12: Add the CI job**

Replace `.github/workflows/ci.yml` with the following. The `web` job now runs only the web project, the new `worker` job runs the worker tests and a dry-run deploy, and `edge-functions` is unchanged.

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      # The worker project runs in its own job below.
      - run: npm test -- --project web
      - run: npm run build
  worker:
    runs-on: ubuntu-latest
    env:
      WRANGLER_SEND_METRICS: 'false'
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      # Local D1 + R2 run in workerd (installed with wrangler). No Cloudflare account needed.
      - run: npm run test:worker
      - run: npm run build
      # Bundles the Worker and checks wrangler.jsonc and the assets directory, without uploading.
      - run: npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc
  edge-functions:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: denoland/setup-deno@v2
        with:
          deno-version: v2.x
      # Type-checks each Edge Function entry (and everything it imports) under Deno.
      # The root package.json puts Deno in manual node_modules mode; =auto lets it fetch npm: imports itself.
      - run: deno check --node-modules-dir=auto supabase/functions/*/index.ts
```

- [ ] **Step 13: Full local verification**

Run each command and check its output:
- `npm run lint`: exit 0, with no errors.
- `npm run typecheck`: exit 0, with no output.
- `npm test`: `Test Files  14 passed (14)` and `Tests  138 passed (138)` (134 web + 4 worker).
- `npm run build`: `✓ built in ...`. The existing >500 kB chunk warning for heic2any is expected.
- `npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc`: lists the bindings `env.DB (music-collection-tracker-spike)`, `env.COVERS (covers)`, `env.ACCESS_TEAM_DOMAIN ("")` and `env.ACCESS_AUD ("")`, then prints `--dry-run: exiting now.`
- `npm run cf:migrate:local`: `0001_spike_schema.sql │ ✅`. The local state goes to `workers/api/.wrangler/`, which is already ignored by the `.wrangler` line in `.gitignore`.

- [ ] **Step 14: Commit**

```bash
git add package.json package-lock.json vitest.config.ts tsconfig.json .github/workflows/ci.yml workers/api
git commit -F - <<'EOF'
feat(spike): scaffold the Cloudflare API Worker with local D1/R2 tests

One Worker serves dist/ as static assets and /api/* (run_worker_first).
Worker tests run in a node Vitest project using wrangler getPlatformProxy.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

---

### Task 2: Access JWT verification and `/api/me`

**Files:**
- Create: `workers/api/src/auth.ts`, `workers/api/src/users.ts`, `workers/api/test/accessTokens.ts`
- Modify: `workers/api/src/app.ts` (replace whole file), `workers/api/src/index.ts` (replace whole file)
- Test: `workers/api/test/auth.test.ts`, `workers/api/test/me.test.ts`

**Interfaces:**
- Consumes (Task 1): `Env`, `json`, `errorJson`, `Worker`, `startHarness`/`Harness`.
- Produces:
  - `auth.ts`:
    - `type AccessConfig = { teamDomain: string; aud: string }`;
    - `type AuthResult = { ok: true; email: string } | { ok: false; reason: 'not_configured' | 'missing_token' | 'invalid_token' }`;
    - `isAccessConfigured(config: AccessConfig): boolean`;
    - `verifyAccessRequest(request: Request, config: AccessConfig, getKey: JWTVerifyGetKey): Promise<AuthResult>`;
    - `remoteAccessKeys(teamDomain: string): JWTVerifyGetKey`;
    - `ACCESS_JWT_HEADER = 'Cf-Access-Jwt-Assertion'`.
  - `users.ts`: `ensureUser(db: D1Database, email: string): Promise<string>` (the users.id).
  - `app.ts`:
    - `createWorker(deps: WorkerDeps): Worker`, with `type WorkerDeps = { accessKeys(env: Env): JWTVerifyGetKey }`;
    - `type Caller = { userId: string; email: string }`;
    - `type RouteContext = { request: Request; env: Env; ctx: ExecutionContext; caller: Caller; params: Record<string, string> }`;
    - the route table `ROUTES`, which Task 4 extends.
  - `GET /api/me` returns:
    - `200 { email, userId }`;
    - `401 { error: 'unauthenticated' }`;
    - `500 { error: 'access_not_configured' }` while the vars are empty or malformed;
    - `405` for the wrong method.

    Unknown `/api/*` paths return `404` before auth.
  - `test/accessTokens.ts`:
    - `TEAM_DOMAIN = 'https://spike-test.cloudflareaccess.com'`;
    - `AUD = 'test-aud-0123456789abcdef'`;
    - `createTokenFactory(): Promise<TokenFactory>`, with `type TokenFactory = { keys: JWTVerifyGetKey; sign(claims?: { email?: string; aud?: string; iss?: string; expiresIn?: string | number }): Promise<string>; signWithUntrustedKey(email: string): Promise<string> }`.

- [ ] **Step 1: Create the token helper `workers/api/test/accessTokens.ts`**

```ts
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose'

export const TEAM_DOMAIN = 'https://spike-test.cloudflareaccess.com'
export const AUD = 'test-aud-0123456789abcdef'

export type TokenFactory = {
  /** Local JWKS holding only the trusted key. */
  keys: JWTVerifyGetKey
  sign(claims?: { email?: string; aud?: string; iss?: string; expiresIn?: string | number }): Promise<string>
  /** Signed with a different key that is not in `keys`. */
  signWithUntrustedKey(email: string): Promise<string>
}

async function signWith(
  privateKey: CryptoKey,
  kid: string,
  claims: { email?: string; aud?: string; iss?: string; expiresIn?: string | number },
): Promise<string> {
  const jwt = new SignJWT({ email: claims.email ?? 'owner@example.com', type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid })
    .setIssuer(claims.iss ?? TEAM_DOMAIN)
    .setAudience(claims.aud ?? AUD)
    .setSubject('access-user-id')
    .setIssuedAt()
  if (typeof claims.expiresIn === 'number') jwt.setExpirationTime(claims.expiresIn)
  else jwt.setExpirationTime(claims.expiresIn ?? '15m')
  return jwt.sign(privateKey)
}

export async function createTokenFactory(): Promise<TokenFactory> {
  const trusted = await generateKeyPair('RS256')
  const untrusted = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(trusted.publicKey)), kid: 'trusted', alg: 'RS256', use: 'sig' }
  return {
    keys: createLocalJWKSet({ keys: [jwk] }),
    sign: (claims = {}) => signWith(trusted.privateKey, 'trusted', claims),
    signWithUntrustedKey: (email) => signWith(untrusted.privateKey, 'trusted', { email }),
  }
}
```

- [ ] **Step 2: Write the failing tests**

`workers/api/test/auth.test.ts`:

```ts
import { beforeAll, describe, expect, it } from 'vitest'
import { verifyAccessRequest } from '../src/auth'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'

let tokens: TokenFactory
const config = { teamDomain: TEAM_DOMAIN, aud: AUD }

function requestWith(token?: string): Request {
  const headers = token ? { 'Cf-Access-Jwt-Assertion': token } : undefined
  return new Request('https://spike.test/api/me', { headers })
}

beforeAll(async () => {
  tokens = await createTokenFactory()
})

describe('verifyAccessRequest', () => {
  it('accepts a valid token and returns the lower-cased email', async () => {
    const token = await tokens.sign({ email: 'Owner@Example.com' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: true,
      email: 'owner@example.com',
    })
  })

  it('rejects a request with no Access header', async () => {
    expect(await verifyAccessRequest(requestWith(), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'missing_token',
    })
  })

  it('rejects a token for another Access application (wrong aud)', async () => {
    const token = await tokens.sign({ aud: 'some-other-app' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token from another team (wrong iss)', async () => {
    const token = await tokens.sign({ iss: 'https://evil.cloudflareaccess.com' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects an expired token', async () => {
    const token = await tokens.sign({ expiresIn: Math.floor(Date.now() / 1000) - 60 })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token signed by a key that is not in the team JWKS (bad signature)', async () => {
    const token = await tokens.signWithUntrustedKey('owner@example.com')
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('rejects a token with no email claim', async () => {
    const token = await tokens.sign({ email: '' })
    expect(await verifyAccessRequest(requestWith(token), config, tokens.keys)).toEqual({
      ok: false,
      reason: 'invalid_token',
    })
  })

  it('reports not_configured when the team domain or AUD var is empty', async () => {
    const token = await tokens.sign()
    expect(await verifyAccessRequest(requestWith(token), { teamDomain: '', aud: AUD }, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
    expect(await verifyAccessRequest(requestWith(token), { teamDomain: TEAM_DOMAIN, aud: '' }, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
    // The team domain must be the full https origin (it is also the token's iss).
    const bare = { teamDomain: 'spike-test.cloudflareaccess.com', aud: AUD }
    expect(await verifyAccessRequest(requestWith(token), bare, tokens.keys)).toEqual({
      ok: false,
      reason: 'not_configured',
    })
  })
})
```

`workers/api/test/me.test.ts`:

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { startHarness, type Harness } from './harness'

let h: Harness
let tokens: TokenFactory
let worker: Worker
let env: Env

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  worker = createWorker({ accessKeys: () => tokens.keys })
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.reset()
})

async function getMe(token?: string, useEnv: Env = env): Promise<Response> {
  const headers = token ? { 'Cf-Access-Jwt-Assertion': token } : undefined
  return worker.fetch(new Request('https://spike.test/api/me', { headers }), useEnv, h.ctx)
}

describe('GET /api/me', () => {
  it('returns the verified email and creates the users row once', async () => {
    const token = await tokens.sign({ email: 'owner@example.com' })
    const first = await getMe(token)
    expect(first.status).toBe(200)
    expect(first.headers.get('Cache-Control')).toBe('no-store')
    const body = (await first.json()) as { email: string; userId: string }
    expect(body.email).toBe('owner@example.com')
    expect(body.userId).toMatch(/^[0-9a-f-]{36}$/)

    const second = (await (await getMe(token)).json()) as { userId: string }
    expect(second.userId).toBe(body.userId)
    const count = await h.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(count?.n).toBe(1)
  })

  it('returns 401 JSON without an Access token', async () => {
    const res = await getMe()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthenticated' })
  })

  it('returns 401 JSON for an expired token', async () => {
    const res = await getMe(await tokens.sign({ expiresIn: Math.floor(Date.now() / 1000) - 60 }))
    expect(res.status).toBe(401)
  })

  it('returns 500 access_not_configured while the Access vars are empty', async () => {
    const res = await getMe(await tokens.sign(), { ...env, ACCESS_AUD: '' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'access_not_configured' })
  })

  it('does not try to build the Access key set while unconfigured', async () => {
    const accessKeys = vi.fn(() => tokens.keys)
    const unconfigured = createWorker({ accessKeys })
    const res = await unconfigured.fetch(
      new Request('https://spike.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': await tokens.sign() } }),
      { ...env, ACCESS_TEAM_DOMAIN: '' },
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(accessKeys).not.toHaveBeenCalled()
  })

  it('returns 405 for the wrong method, before checking auth', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/me', { method: 'POST' }), env, h.ctx)
    expect(res.status).toBe(405)
  })
})
```

- [ ] **Step 3: Run them to verify they fail**

Run: `npx vitest run --project worker`
Expected: FAIL. `test/auth.test.ts` fails with `Error: Cannot find module '../src/auth'`. `test/me.test.ts` fails its assertions, because `/api/me` currently returns 404. `test/health.test.ts` still passes.

- [ ] **Step 4: Implement `workers/api/src/auth.ts`**

```ts
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

export type AccessConfig = {
  /** Full origin, e.g. https://example.cloudflareaccess.com — also the token's `iss`. */
  teamDomain: string
  /** Application Audience (AUD) tag. */
  aud: string
}

export type AuthResult =
  | { ok: true; email: string }
  | { ok: false; reason: 'not_configured' | 'missing_token' | 'invalid_token' }

export const ACCESS_JWT_HEADER = 'Cf-Access-Jwt-Assertion'

const TEAM_DOMAIN_PATTERN = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/

/** Both vars set, and the team domain is a full https://<team>.cloudflareaccess.com origin. */
export function isAccessConfigured(config: AccessConfig): boolean {
  return TEAM_DOMAIN_PATTERN.test(config.teamDomain) && config.aud.length > 0
}

/**
 * Verifies the Cloudflare Access token on a request: RS256 signature against the team's keys,
 * `aud`, `iss` and expiry. Returns the lower-cased email, or why it failed. Never throws.
 */
export async function verifyAccessRequest(
  request: Request,
  config: AccessConfig,
  getKey: JWTVerifyGetKey,
): Promise<AuthResult> {
  if (!isAccessConfigured(config)) return { ok: false, reason: 'not_configured' }
  const token = request.headers.get(ACCESS_JWT_HEADER)
  if (!token) return { ok: false, reason: 'missing_token' }
  try {
    const { payload } = await jwtVerify(token, getKey, {
      issuer: config.teamDomain,
      audience: config.aud,
      algorithms: ['RS256'],
    })
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    if (!email) return { ok: false, reason: 'invalid_token' }
    return { ok: true, email }
  } catch {
    return { ok: false, reason: 'invalid_token' }
  }
}

const remoteKeySets = new Map<string, JWTVerifyGetKey>()

/** The team's public keys, fetched once per isolate and cached by jose. */
export function remoteAccessKeys(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeySets.get(teamDomain)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain))
    remoteKeySets.set(teamDomain, keys)
  }
  return keys
}
```

- [ ] **Step 5: Implement `workers/api/src/users.ts`**

```ts
/**
 * Returns the users.id for this email, creating the row on first sign-in. Reads first so that
 * a returning user costs no D1 write (the free plan allows 100k rows written a day).
 */
export async function ensureUser(db: D1Database, email: string): Promise<string> {
  const select = db.prepare('SELECT id FROM users WHERE email = ?1').bind(email)
  const existing = await select.first<{ id: string }>()
  if (existing) return existing.id
  await db
    .prepare('INSERT INTO users (id, email) VALUES (?1, ?2) ON CONFLICT (email) DO NOTHING')
    .bind(crypto.randomUUID(), email)
    .run()
  const created = await select.first<{ id: string }>()
  if (!created) throw new Error('ensureUser: row missing after insert')
  return created.id
}
```

- [ ] **Step 6: Replace `workers/api/src/app.ts` with the router and auth gate**

```ts
import type { JWTVerifyGetKey } from 'jose'
import { isAccessConfigured, verifyAccessRequest } from './auth'
import type { Env } from './env'
import { errorJson, json } from './http'
import { ensureUser } from './users'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export type WorkerDeps = {
  /** Where the Access signing keys come from: the team's JWKS in production, a local set in tests. */
  accessKeys(env: Env): JWTVerifyGetKey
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

const ROUTES: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/me$/,
    handle: async ({ caller }) => json({ email: caller.email, userId: caller.userId }),
  },
]

async function authenticate(request: Request, env: Env, deps: WorkerDeps): Promise<Caller | Response> {
  const config = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD }
  // Check first: the remote key set can only be built from a valid team domain.
  if (!isAccessConfigured(config)) return errorJson(500, 'access_not_configured')
  const result = await verifyAccessRequest(request, config, deps.accessKeys(env))
  if (!result.ok) return errorJson(401, 'unauthenticated')
  return { userId: await ensureUser(env.DB, result.email), email: result.email }
}

export function createWorker(deps: WorkerDeps): Worker {
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        return request.method === 'GET' ? json({ ok: true }) : errorJson(405, 'method_not_allowed')
      }

      const matches = ROUTES.map((route) => ({ route, match: route.path.exec(pathname) })).filter((m) => m.match)
      if (matches.length === 0) return errorJson(404, 'not_found')
      const hit = matches.find((m) => m.route.method === request.method)
      if (!hit?.match) return errorJson(405, 'method_not_allowed')

      const caller = await authenticate(request, env, deps)
      if (caller instanceof Response) return caller
      return hit.route.handle({ request, env, ctx, caller, params: { ...hit.match.groups } })
    },
  }
}
```

- [ ] **Step 7: Replace `workers/api/src/index.ts` to use the team's remote keys**

```ts
import { createWorker } from './app'
import { remoteAccessKeys } from './auth'
import type { Env } from './env'

export default createWorker({
  accessKeys: (env) => remoteAccessKeys(env.ACCESS_TEAM_DOMAIN),
}) satisfies ExportedHandler<Env>
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run --project worker`
Expected: PASS, `Test Files  3 passed (3)`, `Tests  18 passed (18)`.

Then run `npm run typecheck && npm run lint`. Expected: both exit 0.

- [ ] **Step 9: Commit**

```bash
git add workers/api
git commit -F - <<'EOF'
feat(spike): verify Cloudflare Access JWTs and add /api/me

Checks signature (team JWKS), aud, iss and expiry with jose; maps the email
to a users row (read first, so returning users cost no D1 write).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

---

### Task 3: All-or-nothing household changes in D1

The local tests are the evidence for this item. No endpoints are added.

**Files:**
- Create: `workers/api/src/batchGuard.ts`, `workers/api/src/households.ts`, `workers/api/test/fixtures.ts`
- Test: `workers/api/test/households.test.ts`

**Interfaces:**
- Consumes (Task 1): the `batch_guard`, `households`, `household_members`, `items` and `users` tables, and `startHarness`.
- Produces:
  - `batchGuard.ts`:
    - `guard(db: D1Database, condition: string, ...binds: unknown[]): D1PreparedStatement[]`, which returns two statements;
    - `isGuardFailure(error: unknown): boolean`.
  - `households.ts`:
    - `class HouseholdError extends Error { readonly code: 'not_member' | 'not_owner' | 'target_not_member' | 'conflict' }`;
    - `type LeavePlan = { householdId: string; userId: string; role: 'owner' | 'member'; memberCount: number; successorId: string | null }`;
    - `type LeaveOutcome = { kind: 'left' } | { kind: 'left_and_transferred'; newOwnerId: string } | { kind: 'household_deleted' }`;
    - `planLeave(db, householdId, userId): Promise<LeavePlan>`;
    - `leaveStatements(db, plan): D1PreparedStatement[]`;
    - `leaveHousehold(db, householdId, userId): Promise<LeaveOutcome>`;
    - `transferStatements(db, householdId, fromUserId, toUserId): D1PreparedStatement[]`;
    - `transferOwnership(db, householdId, fromUserId, toUserId): Promise<void>`;
    - `ownerInvariant(db, householdId): D1PreparedStatement[]`.
  - `test/fixtures.ts` (Task 4 reuses these):
    - `addUser(db, id, displayName = null)`, which sets email `<id>@example.com`;
    - `addHousehold(db, id, ownerId, joinedAt?)`;
    - `addMember(db, householdId, userId, joinedAt)`;
    - `addItem(db, seed: ItemSeed)`;
    - `snapshot(db): Promise<Record<string, unknown[]>>`.

Rules implemented (PRD F2 and edge cases; see Q1):
- **A member leaves:** their items in that household stay there, with `former_member_name` set to `COALESCE(display_name, email)`.
- **The owner leaves:** ownership passes to the member with the earliest `joined_at`, tie-broken by the lowest user id.
- **The last member leaves:**
  - items with `status = 'owned'` that aren't trashed go back to their owners' personal collections (`household_id = NULL`, label cleared);
  - wishlist and trashed items are deleted;
  - the household is deleted, and its members go with it by cascade.

  Orphaned R2 photos of deleted items are out of scope for the spike. Phase 2 cleans them up.
- **Each operation is ONE `db.batch()`:**
  - the first guard re-checks what `planLeave` read, so a concurrent join or leave aborts the batch;
  - the last guard checks "exactly one owner, matching `households.owner_id`, or the household and all its members are gone".

- [ ] **Step 1: Create `workers/api/test/fixtures.ts`**

```ts
/** Small D1 seeding helpers for the worker tests. Ids are readable strings, not UUIDs. */

export async function addUser(db: D1Database, id: string, displayName: string | null = null): Promise<void> {
  await db
    .prepare('INSERT INTO users (id, email, display_name) VALUES (?1, ?2, ?3)')
    .bind(id, `${id}@example.com`, displayName)
    .run()
}

/** Creates the household with `ownerId` as its owner member, joined at `joinedAt`. */
export async function addHousehold(
  db: D1Database,
  id: string,
  ownerId: string,
  joinedAt = '2026-01-01T00:00:00.000Z',
): Promise<void> {
  await db.batch([
    db.prepare("INSERT INTO households (id, name, owner_id) VALUES (?1, 'Family', ?2)").bind(id, ownerId),
    db
      .prepare("INSERT INTO household_members (household_id, user_id, role, joined_at) VALUES (?1, ?2, 'owner', ?3)")
      .bind(id, ownerId, joinedAt),
  ])
}

export async function addMember(db: D1Database, householdId: string, userId: string, joinedAt: string): Promise<void> {
  await db
    .prepare("INSERT INTO household_members (household_id, user_id, role, joined_at) VALUES (?1, ?2, 'member', ?3)")
    .bind(householdId, userId, joinedAt)
    .run()
}

export type ItemSeed = {
  id: string
  ownerUserId: string
  householdId?: string | null
  status?: 'owned' | 'wishlist'
  deletedAt?: string | null
  photoKey?: string | null
}

export async function addItem(db: D1Database, seed: ItemSeed): Promise<void> {
  await db
    .prepare(
      `INSERT INTO items (id, owner_user_id, household_id, title, status, deleted_at, photo_key)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(
      seed.id,
      seed.ownerUserId,
      seed.householdId ?? null,
      `Title ${seed.id}`,
      seed.status ?? 'owned',
      seed.deletedAt ?? null,
      seed.photoKey ?? null,
    )
    .run()
}

/** Every row the household functions can touch, in a stable order, for before/after comparison. */
export async function snapshot(db: D1Database): Promise<Record<string, unknown[]>> {
  const rows = async (sql: string) => (await db.prepare(sql).all()).results
  return {
    households: await rows('SELECT * FROM households ORDER BY id'),
    members: await rows('SELECT * FROM household_members ORDER BY household_id, user_id'),
    items: await rows('SELECT * FROM items ORDER BY id'),
    guard: await rows('SELECT * FROM batch_guard'),
  }
}
```

- [ ] **Step 2: Write the failing tests `workers/api/test/households.test.ts`**

The rollback tests insert a statement that always fails (`INSERT INTO no_such_table`) at **every position** of the real batch, from before the first statement to after the last. They check that the database is byte-for-byte unchanged each time. Guard tests cover a stale plan and an invariant violation.

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { isGuardFailure } from '../src/batchGuard'
import {
  HouseholdError,
  leaveHousehold,
  leaveStatements,
  ownerInvariant,
  planLeave,
  transferOwnership,
  transferStatements,
} from '../src/households'
import { addHousehold, addItem, addMember, addUser, snapshot } from './fixtures'
import { startHarness, type Harness } from './harness'

let h: Harness
let db: D1Database

beforeAll(async () => {
  h = await startHarness()
  db = h.env.DB
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.reset()
})

/** Household h1: owner "olivia" (joined first), members "mia" and "max" (later, same second). */
async function seedFamily(): Promise<void> {
  await addUser(db, 'olivia', 'Olivia')
  await addUser(db, 'mia', 'Mia')
  await addUser(db, 'max', null)
  await addHousehold(db, 'h1', 'olivia', '2026-01-01T00:00:00.000Z')
  await addMember(db, 'h1', 'mia', '2026-02-01T00:00:00.000Z')
  await addMember(db, 'h1', 'max', '2026-02-01T00:00:00.000Z')
  await addItem(db, { id: 'i-olivia', ownerUserId: 'olivia', householdId: 'h1' })
  await addItem(db, { id: 'i-mia', ownerUserId: 'mia', householdId: 'h1' })
  await addItem(db, { id: 'i-mia-personal', ownerUserId: 'mia' })
}

async function member(householdId: string, userId: string) {
  return db
    .prepare('SELECT role FROM household_members WHERE household_id = ?1 AND user_id = ?2')
    .bind(householdId, userId)
    .first<{ role: string }>()
}

async function item(id: string) {
  return db
    .prepare('SELECT household_id, former_member_name FROM items WHERE id = ?1')
    .bind(id)
    .first<{ household_id: string | null; former_member_name: string | null }>()
}

async function ownerOf(householdId: string) {
  return (await db.prepare('SELECT owner_id FROM households WHERE id = ?1').bind(householdId).first<{ owner_id: string }>())
    ?.owner_id
}

/** Runs `statements` with a failing statement inserted at `position`; returns the error. */
async function batchWithFailureAt(statements: D1PreparedStatement[], position: number): Promise<unknown> {
  const broken = [...statements]
  broken.splice(position, 0, db.prepare('INSERT INTO no_such_table (x) VALUES (1)'))
  return db.batch(broken).then(
    () => null,
    (error: unknown) => error,
  )
}

describe('leaveHousehold', () => {
  it('a member leaves: their household items stay, labelled with their name, and the owner is unchanged', async () => {
    await seedFamily()
    expect(await leaveHousehold(db, 'h1', 'mia')).toEqual({ kind: 'left' })
    expect(await member('h1', 'mia')).toBeNull()
    expect(await item('i-mia')).toEqual({ household_id: 'h1', former_member_name: 'Mia' })
    expect(await item('i-olivia')).toEqual({ household_id: 'h1', former_member_name: null })
    expect(await item('i-mia-personal')).toEqual({ household_id: null, former_member_name: null })
    expect(await ownerOf('h1')).toBe('olivia')
  })

  it('labels with the email when the leaver has no display name', async () => {
    await seedFamily()
    await addItem(db, { id: 'i-max', ownerUserId: 'max', householdId: 'h1' })
    await leaveHousehold(db, 'h1', 'max')
    expect(await item('i-max')).toEqual({ household_id: 'h1', former_member_name: 'max@example.com' })
  })

  it('the owner leaves: ownership passes to the longest-standing member, ties broken by user id', async () => {
    await seedFamily()
    // mia and max joined at the same instant, so the lower user id ("max") wins.
    expect(await leaveHousehold(db, 'h1', 'olivia')).toEqual({ kind: 'left_and_transferred', newOwnerId: 'max' })
    expect(await ownerOf('h1')).toBe('max')
    expect(await member('h1', 'max')).toEqual({ role: 'owner' })
    expect(await member('h1', 'mia')).toEqual({ role: 'member' })
    expect(await member('h1', 'olivia')).toBeNull()
    expect(await item('i-olivia')).toEqual({ household_id: 'h1', former_member_name: 'Olivia' })
  })

  it('the last member leaves: owned items go home, wishlist and trash are discarded, the household is deleted', async () => {
    await addUser(db, 'solo', 'Solo')
    await addUser(db, 'gone', 'Gone')
    await addHousehold(db, 'h2', 'solo')
    await addItem(db, { id: 'kept', ownerUserId: 'solo', householdId: 'h2' })
    await addItem(db, { id: 'from-former', ownerUserId: 'gone', householdId: 'h2' })
    await db.prepare("UPDATE items SET former_member_name = 'Gone' WHERE id = 'from-former'").run()
    await addItem(db, { id: 'wish', ownerUserId: 'solo', householdId: 'h2', status: 'wishlist' })
    await addItem(db, { id: 'trashed', ownerUserId: 'solo', householdId: 'h2', deletedAt: '2026-03-01T00:00:00.000Z' })

    expect(await leaveHousehold(db, 'h2', 'solo')).toEqual({ kind: 'household_deleted' })

    const after = await snapshot(db)
    expect(after.households).toEqual([])
    expect(after.members).toEqual([])
    expect(after.items.map((row) => (row as { id: string }).id)).toEqual(['from-former', 'kept'])
    expect(await item('kept')).toEqual({ household_id: null, former_member_name: null })
    expect(await item('from-former')).toEqual({ household_id: null, former_member_name: null })
  })

  it('rejects a user who is not a member, changing nothing', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    await expect(leaveHousehold(db, 'h1', 'stranger')).rejects.toMatchObject({ code: 'not_member' })
    expect(await snapshot(db)).toEqual(before)
  })
})

describe('leaveHousehold is all-or-nothing', () => {
  const cases = [
    { name: 'member leaves', leaver: 'mia' },
    { name: 'owner leaves (with transfer)', leaver: 'olivia' },
  ]
  for (const { name, leaver } of cases) {
    it(`${name}: a failure at ANY point in the batch leaves every row unchanged`, async () => {
      await seedFamily()
      const plan = await planLeave(db, 'h1', leaver)
      const statements = leaveStatements(db, plan)
      const before = await snapshot(db)
      for (let position = 0; position <= statements.length; position++) {
        const error = await batchWithFailureAt(statements, position)
        expect(error, `failure inserted at ${position}`).toBeInstanceOf(Error)
        expect(await snapshot(db), `failure inserted at ${position}`).toEqual(before)
      }
    })
  }

  it('last member leaves: a failure at ANY point leaves the household, members and items unchanged', async () => {
    await addUser(db, 'solo', 'Solo')
    await addHousehold(db, 'h2', 'solo')
    await addItem(db, { id: 'kept', ownerUserId: 'solo', householdId: 'h2' })
    await addItem(db, { id: 'wish', ownerUserId: 'solo', householdId: 'h2', status: 'wishlist' })
    const statements = leaveStatements(db, await planLeave(db, 'h2', 'solo'))
    const before = await snapshot(db)
    for (let position = 0; position <= statements.length; position++) {
      expect(await batchWithFailureAt(statements, position)).toBeInstanceOf(Error)
      expect(await snapshot(db)).toEqual(before)
    }
  })

  it('a stale plan (someone joined after planning) is refused by the guard and changes nothing', async () => {
    await seedFamily()
    const plan = await planLeave(db, 'h1', 'olivia')
    await addUser(db, 'newbie')
    await addMember(db, 'h1', 'newbie', '2025-12-01T00:00:00.000Z') // would now be the longest-standing
    const before = await snapshot(db)
    const error = await db.batch(leaveStatements(db, plan)).then(
      () => null,
      (e: unknown) => e,
    )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })

  it('the invariant guard rolls back an owner deleting themselves without a transfer', async () => {
    await seedFamily()
    const before = await snapshot(db)
    const error = await db
      .batch([
        db.prepare("DELETE FROM household_members WHERE household_id = 'h1' AND user_id = 'olivia'"),
        ...ownerInvariant(db, 'h1'),
      ])
      .then(
        () => null,
        (e: unknown) => e,
      )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })
})

describe('transferOwnership', () => {
  it('moves ownership to another member in one batch', async () => {
    await seedFamily()
    await transferOwnership(db, 'h1', 'olivia', 'mia')
    expect(await ownerOf('h1')).toBe('mia')
    expect(await member('h1', 'mia')).toEqual({ role: 'owner' })
    expect(await member('h1', 'olivia')).toEqual({ role: 'member' })
  })

  it('refuses when the caller is not the owner', async () => {
    await seedFamily()
    const before = await snapshot(db)
    await expect(transferOwnership(db, 'h1', 'mia', 'max')).rejects.toMatchObject({ code: 'not_owner' })
    expect(await snapshot(db)).toEqual(before)
  })

  it('refuses a target who is not a member, or is the owner themselves', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    await expect(transferOwnership(db, 'h1', 'olivia', 'stranger')).rejects.toMatchObject({
      code: 'target_not_member',
    })
    await expect(transferOwnership(db, 'h1', 'olivia', 'olivia')).rejects.toBeInstanceOf(HouseholdError)
    expect(await snapshot(db)).toEqual(before)
  })

  it('a failure at ANY point in the batch leaves every row unchanged', async () => {
    await seedFamily()
    const statements = transferStatements(db, 'h1', 'olivia', 'mia')
    const before = await snapshot(db)
    for (let position = 0; position <= statements.length; position++) {
      expect(await batchWithFailureAt(statements, position)).toBeInstanceOf(Error)
      expect(await snapshot(db)).toEqual(before)
    }
  })

  it('the precondition guard refuses a transfer to a non-member even if called directly, changing nothing', async () => {
    await seedFamily()
    await addUser(db, 'stranger')
    const before = await snapshot(db)
    const error = await db.batch(transferStatements(db, 'h1', 'olivia', 'stranger')).then(
      () => null,
      (e: unknown) => e,
    )
    expect(isGuardFailure(error)).toBe(true)
    expect(await snapshot(db)).toEqual(before)
  })
})
```

- [ ] **Step 3: Run them to verify they fail**

Run: `npx vitest run --project worker households`
Expected: FAIL `|worker| test/households.test.ts` with `Error: Cannot find module '../src/batchGuard'`.

- [ ] **Step 4: Implement `workers/api/src/batchGuard.ts`**

```ts
/**
 * D1 has no interactive transactions, but a db.batch() is atomic. To make a batch conditional,
 * add guard(...): it inserts 1 into batch_guard when `condition` holds and 0 when it doesn't.
 * The table's CHECK (ok = 1) then aborts the statement, and D1 rolls back the WHOLE batch.
 * The second statement empties the table again, so it never holds rows between batches.
 *
 * `condition` is trusted SQL written in this codebase. Values go in `binds` (?1, ?2, ...).
 */
export function guard(db: D1Database, condition: string, ...binds: unknown[]): D1PreparedStatement[] {
  return [
    db.prepare(`INSERT INTO batch_guard (ok) SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END`).bind(...binds),
    db.prepare('DELETE FROM batch_guard'),
  ]
}

/** True when a batch failed because one of its guards did not hold. */
export function isGuardFailure(error: unknown): boolean {
  return error instanceof Error && error.message.includes('CHECK constraint failed: ok = 1')
}
```

- [ ] **Step 5: Implement `workers/api/src/households.ts`**

```ts
import { guard, isGuardFailure } from './batchGuard'

export type HouseholdErrorCode = 'not_member' | 'not_owner' | 'target_not_member' | 'conflict'

export class HouseholdError extends Error {
  readonly code: HouseholdErrorCode
  constructor(code: HouseholdErrorCode) {
    super(`household: ${code}`)
    this.name = 'HouseholdError'
    this.code = code
  }
}

export type LeavePlan = {
  householdId: string
  userId: string
  role: 'owner' | 'member'
  memberCount: number
  /** Longest-standing other member (joined_at, then user id). Null when the leaver is the last member. */
  successorId: string | null
}

export type LeaveOutcome =
  | { kind: 'left' }
  | { kind: 'left_and_transferred'; newOwnerId: string }
  | { kind: 'household_deleted' }

/**
 * Invariant every household change keeps: exactly one owner row, and households.owner_id points at
 * it; or the household and all its members are gone. ?1 = household id.
 */
const ONE_OWNER_OR_GONE = `(
  (SELECT COUNT(*) FROM household_members WHERE household_id = ?1 AND role = 'owner') = 1
  AND EXISTS (
    SELECT 1 FROM households h
    JOIN household_members m ON m.household_id = h.id AND m.user_id = h.owner_id AND m.role = 'owner'
    WHERE h.id = ?1
  )
) OR (
  NOT EXISTS (SELECT 1 FROM households WHERE id = ?1)
  AND NOT EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1)
)`

/** Guard statements that abort the batch unless ONE_OWNER_OR_GONE holds for the household. */
export function ownerInvariant(db: D1Database, householdId: string): D1PreparedStatement[] {
  return guard(db, ONE_OWNER_OR_GONE, householdId)
}

/** Reads what leaving would do. Throws HouseholdError('not_member') if the user isn't in the household. */
export async function planLeave(db: D1Database, householdId: string, userId: string): Promise<LeavePlan> {
  const me = await db
    .prepare('SELECT role FROM household_members WHERE household_id = ?1 AND user_id = ?2')
    .bind(householdId, userId)
    .first<{ role: 'owner' | 'member' }>()
  if (!me) throw new HouseholdError('not_member')
  const counted = await db
    .prepare('SELECT COUNT(*) AS n FROM household_members WHERE household_id = ?1')
    .bind(householdId)
    .first<{ n: number }>()
  const successor = await db
    .prepare(
      'SELECT user_id FROM household_members WHERE household_id = ?1 AND user_id <> ?2 ORDER BY joined_at, user_id LIMIT 1',
    )
    .bind(householdId, userId)
    .first<{ user_id: string }>()
  return {
    householdId,
    userId,
    role: me.role,
    memberCount: counted?.n ?? 0,
    successorId: successor?.user_id ?? null,
  }
}

/**
 * The whole leave as ONE batch. The first guard re-checks the plan (nobody joined or left since
 * planLeave read it). The last guard checks the one-owner invariant. Either failing rolls back everything.
 */
export function leaveStatements(db: D1Database, plan: LeavePlan): D1PreparedStatement[] {
  const { householdId, userId, role, memberCount, successorId } = plan
  const stillAsPlanned = guard(
    db,
    `(SELECT COUNT(*) FROM household_members WHERE household_id = ?1) = ?2
     AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?3 AND role = ?4)
     AND COALESCE((SELECT user_id FROM household_members WHERE household_id = ?1 AND user_id <> ?3
                   ORDER BY joined_at, user_id LIMIT 1), '') = ?5`,
    householdId,
    memberCount,
    userId,
    role,
    successorId ?? '',
  )
  const invariant = ownerInvariant(db, householdId)

  if (successorId === null) {
    // Last member (PRD F2): owned items go back to their owners' personal collections,
    // wishlist and trashed items are discarded, then the household goes (members by ON DELETE CASCADE).
    return [
      ...stillAsPlanned,
      db
        .prepare("DELETE FROM items WHERE household_id = ?1 AND (status = 'wishlist' OR deleted_at IS NOT NULL)")
        .bind(householdId),
      db
        .prepare('UPDATE items SET household_id = NULL, former_member_name = NULL WHERE household_id = ?1')
        .bind(householdId),
      db.prepare('DELETE FROM households WHERE id = ?1').bind(householdId),
      ...invariant,
    ]
  }

  const statements = [
    ...stillAsPlanned,
    // The leaver's items stay in the household, labelled with their name (PRD F2 / edge cases).
    db
      .prepare(
        `UPDATE items SET former_member_name = (SELECT COALESCE(display_name, email) FROM users WHERE id = ?2)
         WHERE household_id = ?1 AND owner_user_id = ?2`,
      )
      .bind(householdId, userId),
  ]
  if (role === 'owner') {
    // PRD F2: ownership passes automatically to the longest-standing member.
    statements.push(
      db
        .prepare("UPDATE household_members SET role = 'owner' WHERE household_id = ?1 AND user_id = ?2")
        .bind(householdId, successorId),
      db.prepare('UPDATE households SET owner_id = ?2 WHERE id = ?1').bind(householdId, successorId),
    )
  }
  statements.push(
    db.prepare('DELETE FROM household_members WHERE household_id = ?1 AND user_id = ?2').bind(householdId, userId),
    ...invariant,
  )
  return statements
}

async function runBatch(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  try {
    await db.batch(statements)
  } catch (error) {
    if (isGuardFailure(error)) throw new HouseholdError('conflict')
    throw error
  }
}

/** Leave a household as one atomic D1 batch (PRD F2 rules). */
export async function leaveHousehold(db: D1Database, householdId: string, userId: string): Promise<LeaveOutcome> {
  const plan = await planLeave(db, householdId, userId)
  await runBatch(db, leaveStatements(db, plan))
  if (plan.successorId === null) return { kind: 'household_deleted' }
  if (plan.role === 'owner') return { kind: 'left_and_transferred', newOwnerId: plan.successorId }
  return { kind: 'left' }
}

/** The whole transfer as ONE batch: precondition guard, three updates, invariant guard. */
export function transferStatements(
  db: D1Database,
  householdId: string,
  fromUserId: string,
  toUserId: string,
): D1PreparedStatement[] {
  return [
    ...guard(
      db,
      `EXISTS (SELECT 1 FROM households WHERE id = ?1 AND owner_id = ?2)
       AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?2 AND role = 'owner')
       AND EXISTS (SELECT 1 FROM household_members WHERE household_id = ?1 AND user_id = ?3 AND role = 'member')`,
      householdId,
      fromUserId,
      toUserId,
    ),
    db
      .prepare("UPDATE household_members SET role = 'member' WHERE household_id = ?1 AND user_id = ?2")
      .bind(householdId, fromUserId),
    db
      .prepare("UPDATE household_members SET role = 'owner' WHERE household_id = ?1 AND user_id = ?2")
      .bind(householdId, toUserId),
    db.prepare('UPDATE households SET owner_id = ?2 WHERE id = ?1').bind(householdId, toUserId),
    ...ownerInvariant(db, householdId),
  ]
}

/** The owner hands ownership to another member, as one atomic D1 batch. */
export async function transferOwnership(
  db: D1Database,
  householdId: string,
  fromUserId: string,
  toUserId: string,
): Promise<void> {
  const { results } = await db
    .prepare('SELECT user_id, role FROM household_members WHERE household_id = ?1 AND user_id IN (?2, ?3)')
    .bind(householdId, fromUserId, toUserId)
    .all<{ user_id: string; role: 'owner' | 'member' }>()
  if (results.find((r) => r.user_id === fromUserId)?.role !== 'owner') throw new HouseholdError('not_owner')
  if (fromUserId === toUserId || !results.some((r) => r.user_id === toUserId)) {
    throw new HouseholdError('target_not_member')
  }
  await runBatch(db, transferStatements(db, householdId, fromUserId, toUserId))
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project worker households`
Expected: PASS, `Tests  15 passed (15)`.

Then run `npm run test:worker && npm run typecheck && npm run lint`. Expected: `Tests  33 passed (33)`, and both other commands exit 0.

- [ ] **Step 7: Commit**

```bash
git add workers/api
git commit -F - <<'EOF'
feat(spike): atomic leaveHousehold and transferOwnership as single D1 batches

A batch_guard CHECK table makes the batches conditional. Tests inject a failure
at every position of each batch and prove nothing changes.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

---

### Task 4: Cover photo upload and view through R2 (+ spike-only test item)

**Files:**
- Create: `workers/api/src/items.ts`, `workers/api/src/photos.ts`
- Modify: `workers/api/src/app.ts` (two imports and three routes; full file below)
- Test: `workers/api/test/photos.test.ts`

**Interfaces:**
- Consumes:
  - from Task 2: `RouteContext`, `createWorker`, `json`, `errorJson`, `createTokenFactory`, `TEAM_DOMAIN`, `AUD`;
  - from Task 3: `addHousehold` and `addMember` from `test/fixtures.ts`;
  - from Task 1: `Harness.settle()`.
- Produces:
  - `items.ts`:
    - `type AccessibleItem = { id: string; photoKey: string | null }`;
    - `findAccessibleItem(db, itemId, userId): Promise<AccessibleItem | null>`;
    - `createSpikeItem(db, ownerUserId): Promise<string>` (SPIKE ONLY, in `src/spike/items.ts`).
  - `photos.ts`:
    - `MAX_PHOTO_BYTES = 10 * 1024 * 1024`;
    - `PHOTO_CACHE_CONTROL = 'private, max-age=86400'`;
    - `sniffPhotoType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null`;
    - `newPhotoKey(itemId, type): string`;
    - `putPhoto(rc: RouteContext)` and `getPhoto(rc: RouteContext)`, both `Promise<Response>`.
  - HTTP (Task 5 calls these):
    - `POST /api/spike/items` → `201 { id }`.
    - `PUT /api/items/:id/photo` takes the raw bytes with `Content-Type` set to the image type. It returns:
      - `201 { etag }`;
      - `404 { error: 'not_found' }` when the item is unknown or forbidden;
      - `413 { error: 'too_large' }`;
      - `415 { error: 'unsupported_type' }`;
      - `409 { error: 'conflict' }`.
    - `GET /api/items/:id/photo` → `200` with the image bytes, the correct `Content-Type`, `Cache-Control: private, max-age=86400`, `ETag` and `X-Content-Type-Options: nosniff`, or `404`.

Design notes:
- The key is `covers/<itemId>/<crypto.randomUUID()>.<jpg|png|webp>`, a new one for each upload. It is stored only in `items.photo_key` and never returned.
- The browser busts its cache with `?v=<etag>`, so a long `private` max-age is safe.
- Unknown and forbidden items both answer 404, so item ids can't be probed.

- [ ] **Step 1: Write the failing tests `workers/api/test/photos.test.ts`**

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import { MAX_PHOTO_BYTES, sniffPhotoType } from '../src/photos'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { addHousehold, addMember } from './fixtures'
import { startHarness, type Harness } from './harness'

let h: Harness
let tokens: TokenFactory
let worker: Worker
let env: Env

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  worker = createWorker({ accessKeys: () => tokens.keys })
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.reset()
})

const OWNER = 'owner@example.com'
const PARTNER = 'partner@example.com'
const STRANGER = 'stranger@example.com'

function jpeg(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return bytes
}

function png(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
}

async function call(
  email: string | null,
  method: string,
  path: string,
  body?: Uint8Array<ArrayBuffer>,
  type?: string,
): Promise<Response> {
  const headers = new Headers()
  if (email) headers.set('Cf-Access-Jwt-Assertion', await tokens.sign({ email }))
  if (type) headers.set('Content-Type', type)
  const res = await worker.fetch(new Request(`https://spike.test${path}`, { method, headers, body }), env, h.ctx)
  await h.settle()
  return res
}

async function userIdOf(email: string): Promise<string> {
  return ((await (await call(email, 'GET', '/api/me')).json()) as { userId: string }).userId
}

async function createItem(email: string): Promise<string> {
  const res = await call(email, 'POST', '/api/spike/items')
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function storedKeys(): Promise<string[]> {
  return (await h.env.COVERS.list()).objects.map((o) => o.key)
}

describe('POST /api/spike/items (spike-only seed)', () => {
  it("creates a personal item owned by the caller", async () => {
    const id = await createItem(OWNER)
    const row = await h.env.DB.prepare('SELECT owner_user_id, household_id FROM items WHERE id = ?1')
      .bind(id)
      .first<{ owner_user_id: string; household_id: string | null }>()
    expect(row).toEqual({ owner_user_id: await userIdOf(OWNER), household_id: null })
  })
})

describe('PUT then GET /api/items/:id/photo', () => {
  it('stores the cover privately under an unguessable key and serves it back with private caching', async () => {
    const id = await createItem(OWNER)
    const put = await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    expect(put.status).toBe(201)
    const putBody = (await put.json()) as { etag: string }
    expect(putBody.etag).toMatch(/^"/)

    const keys = await storedKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(new RegExp(`^covers/${id}/[0-9a-f-]{36}\\.jpg$`))
    expect(JSON.stringify(putBody)).not.toContain(keys[0])

    const get = await call(OWNER, 'GET', `/api/items/${id}/photo`)
    expect(get.status).toBe(200)
    expect(get.headers.get('Content-Type')).toBe('image/jpeg')
    expect(get.headers.get('Cache-Control')).toBe('private, max-age=86400')
    expect(get.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(get.headers.get('ETag')).toBe(putBody.etag)
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(jpeg())
  })

  it('replacing a photo deletes the old object', async () => {
    const id = await createItem(OWNER)
    await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    const [first] = await storedKeys()
    expect((await call(OWNER, 'PUT', `/api/items/${id}/photo`, png(), 'image/png')).status).toBe(201)
    const keys = await storedKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).not.toBe(first)
    expect(keys[0]).toMatch(/\.png$/)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).headers.get('Content-Type')).toBe('image/png')
  })

  it('a member of the household holding the item can view and upload; a stranger gets 404 for both', async () => {
    const id = await createItem(OWNER)
    const ownerId = await userIdOf(OWNER)
    const partnerId = await userIdOf(PARTNER)
    await userIdOf(STRANGER)
    await addHousehold(h.env.DB, 'h1', ownerId)
    await addMember(h.env.DB, 'h1', partnerId, '2026-02-01T00:00:00.000Z')
    await h.env.DB.prepare("UPDATE items SET household_id = 'h1' WHERE id = ?1").bind(id).run()

    expect((await call(PARTNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(201)
    expect((await call(PARTNER, 'GET', `/api/items/${id}/photo`)).status).toBe(200)

    const strangerGet = await call(STRANGER, 'GET', `/api/items/${id}/photo`)
    expect(strangerGet.status).toBe(404)
    expect(await strangerGet.json()).toEqual({ error: 'not_found' })
    const before = await storedKeys()
    expect((await call(STRANGER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(404)
    expect(await storedKeys()).toEqual(before)
  })

  it("a stranger cannot see someone's personal item photo", async () => {
    const id = await createItem(OWNER)
    await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    expect((await call(STRANGER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
  })

  it('rejects a file over 10 MB with 413 and stores nothing', async () => {
    const id = await createItem(OWNER)
    const res = await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(MAX_PHOTO_BYTES + 1), 'image/jpeg')
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'too_large' })
    expect(await storedKeys()).toEqual([])
  })

  it('accepts a file of exactly 10 MB', async () => {
    const id = await createItem(OWNER)
    expect((await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(MAX_PHOTO_BYTES), 'image/jpeg')).status).toBe(201)
  })

  it.each([
    ['a PDF', new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]), 'application/pdf'],
    ['a GIF', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0, 0, 0, 0, 0, 0, 0, 0]), 'image/gif'],
    ['PNG bytes labelled as JPEG', png(), 'image/jpeg'],
    ['an empty body', new Uint8Array(0), 'image/jpeg'],
  ])('rejects %s with 415 and stores nothing', async (_name, body, type) => {
    const id = await createItem(OWNER)
    const res = await call(OWNER, 'PUT', `/api/items/${id}/photo`, body, type)
    expect(res.status).toBe(415)
    expect(await res.json()).toEqual({ error: 'unsupported_type' })
    expect(await storedKeys()).toEqual([])
  })

  it('returns 404 for an item with no photo, and for an unknown item', async () => {
    const id = await createItem(OWNER)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
    expect((await call(OWNER, 'GET', '/api/items/does-not-exist/photo')).status).toBe(404)
  })

  it('returns 401 without an Access token', async () => {
    const id = await createItem(OWNER)
    expect((await call(null, 'GET', `/api/items/${id}/photo`)).status).toBe(401)
    expect((await call(null, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(401)
  })
})

describe('sniffPhotoType', () => {
  it('recognises JPEG, PNG and WebP signatures', () => {
    const webp = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))))
    expect(sniffPhotoType(jpeg())).toBe('image/jpeg')
    expect(sniffPhotoType(png())).toBe('image/png')
    expect(sniffPhotoType(webp)).toBe('image/webp')
    expect(sniffPhotoType(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project worker photos`
Expected: FAIL `|worker| test/photos.test.ts` with `Error: Cannot find module '../src/photos'`.

- [ ] **Step 3: Implement `workers/api/src/items.ts`**

```ts
export type AccessibleItem = { id: string; photoKey: string | null }

/**
 * The item if `userId` may see and change its photo: they own it, or they are a member of the
 * household whose collection holds it. Trashed items count as missing. Null otherwise, so callers
 * answer 404 and never reveal that an item exists.
 */
export async function findAccessibleItem(db: D1Database, itemId: string, userId: string): Promise<AccessibleItem | null> {
  const row = await db
    .prepare(
      `SELECT i.id, i.photo_key FROM items i
       WHERE i.id = ?1 AND i.deleted_at IS NULL AND (
         i.owner_user_id = ?2
         OR EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = ?2)
       )`,
    )
    .bind(itemId, userId)
    .first<{ id: string; photo_key: string | null }>()
  return row ? { id: row.id, photoKey: row.photo_key } : null
}

/** SPIKE ONLY: creates a personal test item so the owner has something to attach a photo to. */
export async function createSpikeItem(db: D1Database, ownerUserId: string): Promise<string> {
  const id = crypto.randomUUID()
  await db
    .prepare("INSERT INTO items (id, owner_user_id, title) VALUES (?1, ?2, 'Cloudflare spike test item')")
    .bind(id, ownerUserId)
    .run()
  return id
}
```

- [ ] **Step 4: Implement `workers/api/src/photos.ts`**

```ts
import type { RouteContext } from './app'
import { errorJson, json } from './http'
import { findAccessibleItem } from './items'

/** PRD edge cases: type allow-list and 10 MB limit, checked on the device and again here. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const PHOTO_CACHE_CONTROL = 'private, max-age=86400'

type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp'
const EXTENSIONS: Record<PhotoType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

function isPhotoType(value: string): value is PhotoType {
  return Object.hasOwn(EXTENSIONS, value)
}

/** Checks the file's first bytes, so a mislabelled upload can't be stored and served as an image. */
export function sniffPhotoType(bytes: Uint8Array): PhotoType | null {
  const at = (i: number) => bytes[i]
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** New, unguessable key per upload. Never returned to the browser. */
export function newPhotoKey(itemId: string, type: PhotoType): string {
  return `covers/${itemId}/${crypto.randomUUID()}.${EXTENSIONS[type]}`
}

/** PUT /api/items/:id/photo — raw image bytes in the body, Content-Type set to the image type. */
export async function putPhoto({ request, env, ctx, caller, params }: RouteContext): Promise<Response> {
  const item = await findAccessibleItem(env.DB, params.id, caller.userId)
  if (!item) return errorJson(404, 'not_found')

  const declared = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
  if (!isPhotoType(declared)) return errorJson(415, 'unsupported_type')
  const length = Number(request.headers.get('Content-Length') ?? '0')
  if (length > MAX_PHOTO_BYTES) return errorJson(413, 'too_large')

  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_PHOTO_BYTES) return errorJson(413, 'too_large')
  if (bytes.byteLength === 0 || sniffPhotoType(bytes) !== declared) return errorJson(415, 'unsupported_type')

  const key = newPhotoKey(item.id, declared)
  const stored = await env.COVERS.put(key, bytes, { httpMetadata: { contentType: declared } })

  // Only switch if nobody replaced the photo since we read it, so the old key is safe to delete.
  const updated = await env.DB.prepare('UPDATE items SET photo_key = ?1 WHERE id = ?2 AND photo_key IS ?3')
    .bind(key, item.id, item.photoKey)
    .run()
  if (updated.meta.changes !== 1) {
    await env.COVERS.delete(key)
    return errorJson(409, 'conflict')
  }
  if (item.photoKey) ctx.waitUntil(env.COVERS.delete(item.photoKey))
  return json({ etag: stored.httpEtag }, 201)
}

/** GET /api/items/:id/photo — streams the cover from R2 after the same permission check. */
export async function getPhoto({ env, caller, params }: RouteContext): Promise<Response> {
  const item = await findAccessibleItem(env.DB, params.id, caller.userId)
  if (!item?.photoKey) return errorJson(404, 'not_found')
  const object = await env.COVERS.get(item.photoKey)
  if (!object) return errorJson(404, 'not_found')
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': PHOTO_CACHE_CONTROL,
      ETag: object.httpEtag,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
```

- [ ] **Step 5: Register the routes in `workers/api/src/app.ts`**

Replace the whole file. The only changes from Task 2 are two imports and three entries in `ROUTES`.

```ts
import type { JWTVerifyGetKey } from 'jose'
import { isAccessConfigured, verifyAccessRequest } from './auth'
import type { Env } from './env'
import { errorJson, json } from './http'
import { createSpikeItem } from './items'
import { getPhoto, putPhoto } from './photos'
import { ensureUser } from './users'

export type Worker = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
}

export type WorkerDeps = {
  /** Where the Access signing keys come from: the team's JWKS in production, a local set in tests. */
  accessKeys(env: Env): JWTVerifyGetKey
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

const ROUTES: Route[] = [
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
]

async function authenticate(request: Request, env: Env, deps: WorkerDeps): Promise<Caller | Response> {
  const config = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD }
  // Check first: the remote key set can only be built from a valid team domain.
  if (!isAccessConfigured(config)) return errorJson(500, 'access_not_configured')
  const result = await verifyAccessRequest(request, config, deps.accessKeys(env))
  if (!result.ok) return errorJson(401, 'unauthenticated')
  return { userId: await ensureUser(env.DB, result.email), email: result.email }
}

export function createWorker(deps: WorkerDeps): Worker {
  return {
    async fetch(request, env, ctx) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/health') {
        return request.method === 'GET' ? json({ ok: true }) : errorJson(405, 'method_not_allowed')
      }

      const matches = ROUTES.map((route) => ({ route, match: route.path.exec(pathname) })).filter((m) => m.match)
      if (matches.length === 0) return errorJson(404, 'not_found')
      const hit = matches.find((m) => m.route.method === request.method)
      if (!hit?.match) return errorJson(405, 'method_not_allowed')

      const caller = await authenticate(request, env, deps)
      if (caller instanceof Response) return caller
      return hit.route.handle({ request, env, ctx, caller, params: { ...hit.match.groups } })
    },
  }
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project worker photos`
Expected: PASS, `Tests  14 passed (14)`.

Then run each command and check its output:
- `npm run test:worker`: all worker test files and tests pass (no failures).
- `npm run typecheck`: exit 0.
- `npm run lint`: exit 0.

- [ ] **Step 7: Commit**

```bash
git add workers/api
git commit -F - <<'EOF'
feat(spike): upload and view covers through the Worker into private R2

Permission-checked PUT/GET /api/items/:id/photo: jpeg/png/webp only (sniffed),
10 MB limit, random per-upload keys never sent to the browser, private caching.
Adds a SPIKE ONLY endpoint to create a test item.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

**As built (review fixes).** The code above was changed in review. The final code is in `workers/api/src`; this note lists what differs from the blocks above.

- **F1, access rule.** `findAccessibleItem` in `items.ts` now uses:
  `(i.household_id IS NULL AND i.owner_user_id = ?2) OR (i.household_id IS NOT NULL AND EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = i.household_id AND m.user_id = ?2))`.
  Personal items are owner-only; household items are for current members only. A member who left loses access (see Q3).
- **F2, streamed limit.** `putPhoto` treats a missing or invalid Content-Length as unknown, and returns 413 at once if it is finite and above `MAX_PHOTO_BYTES`. It then reads `request.body` with a reader (`readLimited`), adding up the bytes, and cancels the reader and returns 413 once the total passes the limit. A null body counts as empty (415). The chunks are joined into one `Uint8Array` for the magic-byte check and the R2 put.
- **M1, tests.** Added tests for a deterministic concurrent upload (loser 409, only the winner's object remains), trashed items (404 on GET and PUT), and an oversized Content-Length.
- **M2, trash and failures.** The conditional UPDATE adds `AND deleted_at IS NULL` (an item trashed mid-upload gives 409 and the new object is deleted). If the UPDATE throws, the new object is deleted and the error is rethrown (500).
- **M3, headers.** GET also sends `Content-Disposition: inline` and `Content-Security-Policy: default-src 'none'; sandbox`.
- **M4, spike code.** `createSpikeItem` moved to `src/spike/items.ts` (still marked `SPIKE ONLY`); `app.ts` imports it from `./spike/items`. The browser client's `createSpikeItem` in Task 5 is a different function and is unchanged.

---

### Task 5: `/spike/cloudflare` page, installable PWA manifest and icons

**Files:**
- Create: `src/features/cloudflare/api.ts`, `src/pages/spike/CloudflareSpikePage.tsx`, `public/manifest.webmanifest`, `scripts/make-spike-icons.mjs`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/apple-touch-icon.png` (the last three are generated)
- Modify: `index.html`, `src/app/routes.tsx`, `src/app/AppShell.test.tsx`
- Test: `src/features/cloudflare/api.test.ts`, `src/pages/spike/CloudflareSpikePage.test.tsx`, `src/app/pwa.test.ts`

**Interfaces:**
- Consumes:
  - from Task 2: `GET /api/me` → `{ email, userId }`, and `401 { error: 'unauthenticated' }`;
  - from Task 4: `POST /api/spike/items` → `201 { id }`, `PUT /api/items/:id/photo` → `201 { etag }` or `4xx { error }`, and `GET /api/items/:id/photo`;
  - from Phase 0: `prepareCoverImage(file: File, deps?: PrepareDeps): Promise<File>` in `src/features/photos/prepareImage.ts`. It always returns a JPEG named `cover.jpg`.
- Produces:
  - `api.ts`:
    - `class SessionExpiredError extends Error`;
    - `class ApiError extends Error { readonly status: number; readonly code: string }`;
    - `type Me = { email: string; userId: string }`;
    - `getMe(): Promise<Me>`;
    - `createSpikeItem(): Promise<string>`;
    - `uploadCover(itemId: string, cover: Blob): Promise<{ etag: string }>`;
    - `coverUrl(itemId: string, version: string): string`.
  - `CloudflareSpikePage` (named export), lazy-loaded at `/spike/cloudflare`.
  - The manifest at `/manifest.webmanifest`, with `start_url: /spike/cloudflare`.

How an expired session shows:
- `fetch` uses `redirect: 'manual'`. An Access redirect to its sign-in page then becomes an `opaqueredirect` response instead of a CORS failure.
- That, or a Worker 401, shows "Your sign-in has expired." with a **Sign in again** button. The button reloads the page, which is a top-level navigation that Access can intercept.
- What Access really does for an expired `fetch` is one of the things the owner records in Task 6.

- [ ] **Step 1: Write the failing tests**

`src/features/cloudflare/api.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, coverUrl, createSpikeItem, getMe, SessionExpiredError, uploadCover } from './api'

const fetchMock = vi.fn<typeof fetch>()

function stubFetch(response: Response | Partial<Response>) {
  fetchMock.mockResolvedValue(response as Response)
  vi.stubGlobal('fetch', fetchMock)
}

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('cloudflare spike api client', () => {
  it('getMe returns the signed-in identity, sending same-origin credentials and not following redirects', async () => {
    stubFetch(Response.json({ email: 'owner@example.com', userId: 'u1' }))
    expect(await getMe()).toEqual({ email: 'owner@example.com', userId: 'u1' })
    expect(fetchMock).toHaveBeenCalledWith('/api/me', { credentials: 'same-origin', redirect: 'manual' })
  })

  it('treats an Access redirect (opaqueredirect) as an expired session', async () => {
    stubFetch({ type: 'opaqueredirect', status: 0, ok: false })
    await expect(getMe()).rejects.toBeInstanceOf(SessionExpiredError)
  })

  it('treats a 401 from the Worker as an expired session', async () => {
    stubFetch(Response.json({ error: 'unauthenticated' }, { status: 401 }))
    await expect(getMe()).rejects.toBeInstanceOf(SessionExpiredError)
  })

  it('surfaces other errors with the Worker error code', async () => {
    stubFetch(Response.json({ error: 'too_large' }, { status: 413 }))
    const error = await uploadCover('i1', new Blob(['x'], { type: 'image/jpeg' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 413, code: 'too_large' })
  })

  it('createSpikeItem POSTs and returns the new id', async () => {
    stubFetch(Response.json({ id: 'item-1' }, { status: 201 }))
    expect(await createSpikeItem()).toBe('item-1')
    expect(fetchMock).toHaveBeenCalledWith('/api/spike/items', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('uploadCover PUTs the raw image with its content type and returns the ETag', async () => {
    stubFetch(Response.json({ etag: '"abc"' }, { status: 201 }))
    const cover = new Blob(['jpeg-bytes'], { type: 'image/jpeg' })
    expect(await uploadCover('item 1', cover)).toEqual({ etag: '"abc"' })
    expect(fetchMock).toHaveBeenCalledWith('/api/items/item%201/photo', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: cover,
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('coverUrl encodes the item id and the version', () => {
    expect(coverUrl('item 1', '"abc"')).toBe('/api/items/item%201/photo?v=%22abc%22')
  })
})
```

`src/pages/spike/CloudflareSpikePage.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareCoverImage } from '../../features/photos/prepareImage'
import { CloudflareSpikePage } from './CloudflareSpikePage'

vi.mock('../../features/photos/prepareImage', () => ({ prepareCoverImage: vi.fn() }))

type Handler = (init?: RequestInit) => Response
const fetchMock = vi.fn<typeof fetch>()

/** Routes mocked fetch calls by "METHOD path". Unknown calls fail the test. */
function mockApi(handlers: Record<string, Handler>) {
  fetchMock.mockImplementation(async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`
    const handler = handlers[key]
    if (!handler) throw new Error(`unexpected fetch: ${key}`)
    return handler(init)
  })
  vi.stubGlobal('fetch', fetchMock)
}

const signedIn = { 'GET /api/me': () => Response.json({ email: 'owner@example.com', userId: 'u1' }) }

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('CloudflareSpikePage', () => {
  it('shows who is signed in, from /api/me', async () => {
    mockApi(signedIn)
    render(<CloudflareSpikePage />)
    expect(await screen.findByText('Signed in as owner@example.com')).toBeInTheDocument()
    expect(screen.getByText('Display mode: browser tab')).toBeInTheDocument()
  })

  it('offers "Sign in again" when the Access session has expired', async () => {
    mockApi({ 'GET /api/me': () => Response.json({ error: 'unauthenticated' }, { status: 401 }) })
    render(<CloudflareSpikePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Your sign-in has expired.')
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
  })

  it('creates a test item and remembers it', async () => {
    mockApi({ ...signedIn, 'POST /api/spike/items': () => Response.json({ id: 'item-1' }, { status: 201 }) })
    render(<CloudflareSpikePage />)
    await userEvent.click(screen.getByRole('button', { name: 'Create test item' }))
    expect(await screen.findByText('Test item: item-1')).toBeInTheDocument()
    expect(localStorage.getItem('cf-spike-item-id')).toBe('item-1')
  })

  it('prepares the chosen photo, uploads it, then shows it from the Worker', async () => {
    localStorage.setItem('cf-spike-item-id', 'item-1')
    const prepared = new File(['jpeg'], 'cover.jpg', { type: 'image/jpeg' })
    vi.mocked(prepareCoverImage).mockResolvedValue(prepared)
    let uploadedBody: unknown = null
    mockApi({
      ...signedIn,
      'PUT /api/items/item-1/photo': (init) => {
        uploadedBody = init?.body
        return Response.json({ etag: '"v1"' }, { status: 201 })
      },
    })
    render(<CloudflareSpikePage />)

    const original = new File(['raw'], 'IMG_0001.HEIC', { type: 'image/heic' })
    await userEvent.upload(screen.getByLabelText('Cover photo'), original)

    const img = await screen.findByRole('img', { name: 'Uploaded cover, loaded back through the Worker' })
    expect(img).toHaveAttribute('src', '/api/items/item-1/photo?v=%22v1%22')
    expect(prepareCoverImage).toHaveBeenCalledWith(original)
    expect(uploadedBody).toBe(prepared)
    expect(localStorage.getItem('cf-spike-photo-version')).toBe('"v1"')
  })

  it('shows the Worker error when an upload is refused', async () => {
    localStorage.setItem('cf-spike-item-id', 'item-1')
    vi.mocked(prepareCoverImage).mockResolvedValue(new File(['jpeg'], 'cover.jpg', { type: 'image/jpeg' }))
    mockApi({
      ...signedIn,
      'PUT /api/items/item-1/photo': () => Response.json({ error: 'too_large' }, { status: 413 }),
    })
    render(<CloudflareSpikePage />)
    await userEvent.upload(screen.getByLabelText('Cover photo'), new File(['raw'], 'a.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed (413: too_large)')
  })
})
```

`src/app/pwa.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import manifestText from '../../public/manifest.webmanifest?raw'

const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
const manifest = JSON.parse(manifestText) as {
  name: string
  short_name: string
  start_url: string
  display: string
  icons: Array<{ src: string; sizes: string; type: string }>
}

describe('installable PWA (Cloudflare spike)', () => {
  it('links the manifest with credentials, so the request carries the Access cookie', () => {
    const link = doc.querySelector('link[rel="manifest"]')
    expect(link?.getAttribute('href')).toBe('/manifest.webmanifest')
    expect(link?.getAttribute('crossorigin')).toBe('use-credentials')
  })

  it('has the Apple standalone meta tags and touch icon', () => {
    const meta = (name: string) => doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content')
    expect(meta('apple-mobile-web-app-capable')).toBe('yes')
    expect(meta('apple-mobile-web-app-title')).toBe('Records')
    expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe('/icons/apple-touch-icon.png')
  })

  it('opens standalone on the spike page, with 192 and 512 px icons', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/spike/cloudflare')
    expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512'])
    for (const icon of manifest.icons) expect(icon.src).toMatch(/^\/icons\/icon-\d+\.png$/)
  })
})
```

In `src/app/AppShell.test.tsx`, add the new route to the `it.each` table, so it reads:

```tsx
  it.each([
    ['/spike/scan', 'Spike: barcode scanning'],
    ['/spike/photo', 'Spike: cover photo preparation'],
    ['/spike/lookup', 'Spike: MusicBrainz lookup'],
    ['/spike/cloudflare', 'Spike: Cloudflare'],
  ])('lazy-loads the spike page at %s', async (path, heading) => {
```

and change `expect(spikes).toHaveLength(3)` to `expect(spikes).toHaveLength(4)`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web cloudflare pwa AppShell`
Expected: FAIL.
- `api.test.ts` and `CloudflareSpikePage.test.tsx` fail because `./api` and `./CloudflareSpikePage` can't be resolved.
- `pwa.test.ts` fails because `public/manifest.webmanifest` can't be resolved.
- `AppShell.test.tsx` fails on `/spike/cloudflare` (it renders "Page not found") and on `toHaveLength(4)`.

- [ ] **Step 3: Implement `src/features/cloudflare/api.ts`**

```ts
/** Thin client for the Cloudflare spike Worker (same origin, behind Cloudflare Access). */

export class SessionExpiredError extends Error {
  constructor() {
    super('Your sign-in has expired. Sign in again to continue.')
    this.name = 'SessionExpiredError'
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) {
    super(`Request failed (${status}: ${code})`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export type Me = { email: string; userId: string }

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // redirect: 'manual' — when the Access session has expired, Access answers with a redirect to its
  // sign-in page. Following it from fetch() would fail on CORS; 'manual' turns it into an
  // 'opaqueredirect' response we can recognise.
  const res = await fetch(path, { ...init, credentials: 'same-origin', redirect: 'manual' })
  if (res.type === 'opaqueredirect' || res.status === 401) throw new SessionExpiredError()
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new ApiError(res.status, body.error ?? 'http_error')
  }
  return res
}

export async function getMe(): Promise<Me> {
  return (await (await apiFetch('/api/me')).json()) as Me
}

/** SPIKE ONLY: creates a personal test item and returns its id. */
export async function createSpikeItem(): Promise<string> {
  const res = await apiFetch('/api/spike/items', { method: 'POST' })
  return ((await res.json()) as { id: string }).id
}

/** Uploads a prepared cover. Returns the stored object's ETag, used to bust the browser cache. */
export async function uploadCover(itemId: string, cover: Blob): Promise<{ etag: string }> {
  const res = await apiFetch(`/api/items/${encodeURIComponent(itemId)}/photo`, {
    method: 'PUT',
    headers: { 'Content-Type': cover.type },
    body: cover,
  })
  return (await res.json()) as { etag: string }
}

/** Image URL for an item's cover. `version` (the ETag) changes on every upload. */
export function coverUrl(itemId: string, version: string): string {
  return `/api/items/${encodeURIComponent(itemId)}/photo?v=${encodeURIComponent(version)}`
}
```

- [ ] **Step 4: Implement `src/pages/spike/CloudflareSpikePage.tsx`**

```tsx
import { useEffect, useState } from 'react'
import { coverUrl, createSpikeItem, getMe, SessionExpiredError, uploadCover } from '../../features/cloudflare/api'
import { prepareCoverImage } from '../../features/photos/prepareImage'

const ITEM_KEY = 'cf-spike-item-id'
const VERSION_KEY = 'cf-spike-photo-version'

function displayMode(): string {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const standalone = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
  return iosStandalone || standalone ? 'standalone (installed app)' : 'browser tab'
}

export function CloudflareSpikePage() {
  const [email, setEmail] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [itemId, setItemId] = useState<string | null>(() => localStorage.getItem(ITEM_KEY))
  const [version, setVersion] = useState<string | null>(() => localStorage.getItem(VERSION_KEY))
  const [busy, setBusy] = useState<string | null>(null)
  const [timings, setTimings] = useState<string | null>(null)

  function fail(e: unknown) {
    if (e instanceof SessionExpiredError) setExpired(true)
    else setError(e instanceof Error ? e.message : String(e))
  }

  useEffect(() => {
    getMe().then((me) => setEmail(me.email), fail)
  }, [])

  async function onCreateItem() {
    setError(null)
    setBusy('Creating test item…')
    try {
      const id = await createSpikeItem()
      localStorage.setItem(ITEM_KEY, id)
      localStorage.removeItem(VERSION_KEY)
      setItemId(id)
      setVersion(null)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  async function onFile(file: File | undefined) {
    if (!file || !itemId) return
    setError(null)
    setBusy('Preparing and uploading…')
    try {
      const started = performance.now()
      const cover = await prepareCoverImage(file)
      const prepared = performance.now()
      const { etag } = await uploadCover(itemId, cover)
      const uploaded = performance.now()
      localStorage.setItem(VERSION_KEY, etag)
      setVersion(etag)
      setTimings(
        `Prepared ${Math.round(cover.size / 1024)} KB in ${Math.round(prepared - started)} ms, ` +
          `uploaded in ${Math.round(uploaded - prepared)} ms`,
      )
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: Cloudflare</h1>
      <p>Display mode: {displayMode()}</p>
      {email && <p>Signed in as {email}</p>}
      {expired && (
        <div role="alert" className="space-y-2 rounded border-2 border-ink bg-paper-dark p-3">
          <p>Your sign-in has expired.</p>
          <button
            type="button"
            className="rounded border-2 border-ink bg-mustard px-3 py-1 font-display"
            onClick={() => window.location.reload()}
          >
            Sign in again
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <button
          type="button"
          className="rounded border-2 border-ink bg-mustard px-3 py-1 font-display"
          disabled={busy !== null}
          onClick={() => void onCreateItem()}
        >
          Create test item
        </button>
        {itemId && <p>Test item: {itemId}</p>}
      </div>
      <label className="block">
        <span className="font-display">Cover photo</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*,.heic,.heif"
          disabled={!itemId || busy !== null}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </label>
      {busy && <p aria-live="polite">{busy}</p>}
      {timings && <p>{timings}</p>}
      {itemId && version && (
        <img
          src={coverUrl(itemId, version)}
          alt="Uploaded cover, loaded back through the Worker"
          className="max-h-96 rounded border-2 border-ink"
        />
      )}
    </section>
  )
}
```

- [ ] **Step 5: Add the lazy route in `src/app/routes.tsx`**

Insert this entry after the `spike/lookup` route and before `{ path: '*', ... }`:

```tsx
      {
        path: 'spike/cloudflare',
        lazy: async () => ({ Component: (await import('../pages/spike/CloudflareSpikePage')).CloudflareSpikePage }),
      },
```

- [ ] **Step 6: Add the manifest, Apple meta tags and icons**

Replace `index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Music Collection Tracker</title>
    <!-- use-credentials: behind Cloudflare Access the manifest request must carry the Access cookie. -->
    <link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials" />
    <meta name="theme-color" content="#e0a93b" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Records" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Create `public/manifest.webmanifest` (colours are the theme's `paper` and `mustard`):

```json
{
  "name": "Music Collection Tracker",
  "short_name": "Records",
  "description": "Track your vinyl, CDs and tapes.",
  "start_url": "/spike/cloudflare",
  "scope": "/",
  "display": "standalone",
  "background_color": "#f4e9d8",
  "theme_color": "#e0a93b",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

Create `scripts/make-spike-icons.mjs`:

```js
// Writes the PWA icons for the Cloudflare spike: a black record with a maroon label on mustard.
// Run once with `node scripts/make-spike-icons.mjs`; the PNGs are committed. Node 22+ (zlib.crc32).
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const MUSTARD = [0xe0, 0xa9, 0x3b]
const INK = [0x2b, 0x1d, 0x14]
const MAROON = [0x7a, 0x2e, 0x2e]

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function colourAt(x, y, size) {
  const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / size
  if (r < 0.03) return MUSTARD
  if (r < 0.16) return MAROON
  if (r < 0.42) return INK
  return MUSTARD
}

function png(size) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: RGB
  const rows = Buffer.alloc(size * (1 + size * 3))
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3) // first byte of each row: filter 0
    for (let x = 0; x < size; x++) rows.set(colourAt(x, y, size), row + 1 + x * 3)
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

mkdirSync('public/icons', { recursive: true })
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(`public/icons/${name}`, png(size))
  console.log(`wrote public/icons/${name} (${size}x${size})`)
}
```

Run: `node scripts/make-spike-icons.mjs`
Expected:
```
wrote public/icons/icon-192.png (192x192)
wrote public/icons/icon-512.png (512x512)
wrote public/icons/apple-touch-icon.png (180x180)
```
Then run `file public/icons/*`. Expected: each file is `PNG image data, <n> x <n>, 8-bit/color RGB, non-interlaced`.

- [ ] **Step 7: Run the tests to verify they pass**

Run: `npx vitest run --project web cloudflare pwa AppShell`
Expected: PASS for all four files.

Then run each command and check its output:
- `npm test`: all test files and tests pass (web and worker projects).
- `npm run typecheck`: exit 0.
- `npm run lint`: exit 0.
- `npm run build`: `dist/` contains `index.html`, `manifest.webmanifest` and `icons/` with the three PNGs.
- `npx wrangler deploy --dry-run --config workers/api/wrangler.jsonc`: `Read 20 files from the assets directory` (about that many) and `--dry-run: exiting now.`

- [ ] **Step 8: Local smoke test with `wrangler dev`**

Run `npm run cf:migrate:local`, then `npm run cf:dev`, in a second terminal. When it says `Ready on http://localhost:8787`, run:
- `curl -s localhost:8787/api/health`. Expected: `{"ok":true}`.
- `curl -s localhost:8787/api/me`. Expected: `{"error":"access_not_configured"}`. The vars are empty until Task 6.
- `curl -sI localhost:8787/spike/cloudflare | head -2`. Expected: `200 OK` and `Content-Type: text/html` (SPA fallback).
- `curl -sI localhost:8787/manifest.webmanifest | grep -i content-type`. Expected: `application/manifest+json`.

Stop `wrangler dev` with Ctrl+C.

- [ ] **Step 9: Commit**

```bash
git add index.html public scripts src/features/cloudflare src/pages/spike/CloudflareSpikePage.tsx src/pages/spike/CloudflareSpikePage.test.tsx src/app/routes.tsx src/app/AppShell.test.tsx src/app/pwa.test.ts
git commit -F - <<'EOF'
feat(spike): /spike/cloudflare page and installable PWA manifest

Shows the Access identity, creates a test item, prepares a cover with
prepareCoverImage, uploads it and shows it back from R2. Manifest is linked
with crossorigin=use-credentials so it loads behind Access.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

---

### Task 6: Cloud setup, deploy, device tests and results

This task has **steps only the repo owner can do** (account, dashboard, phone), marked 👤.
- The agent writes the results doc and commits it, then stops and asks the owner to do Steps 2–7.
- The agent makes the config commit in Step 6 with the values the owner pastes.
- The agent opens the PR at the end.
- Dashboard labels were written from Cloudflare's docs on 2026-12-05 and may have moved. Record any difference in the results doc.

**Files:**
- Create: `docs/spikes/cloudflare-spike-results.md`
- Modify: `workers/api/wrangler.jsonc` (Step 3 adds `database_id`; Step 6 sets `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`)

**Interfaces:**
- Consumes: everything from Tasks 1–5.
  - npm scripts `cf:deploy` and `cf:migrate:remote`.
  - `/spike/cloudflare`.
  - `/api/me` and `/api/items/:id/photo`, which are the endpoints CPU is measured on.
- Produces:
  - the filled-in results doc, with a Decision section;
  - the PR from `spike/cloudflare` into `feat/phase-0-setup-and-spike`.

- [ ] **Step 1: Write `docs/spikes/cloudflare-spike-results.md` and commit it**

```markdown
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
```

```bash
git add docs/spikes/cloudflare-spike-results.md
git commit -F - <<'EOF'
docs(spike): Cloudflare spike results template

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
```

Then **stop and ask the owner** to do Steps 2–7 and send back the D1 `database_id`, the team domain and the AUD tag.

- [ ] **Step 2 👤: Log in to Cloudflare**

```bash
npx wrangler login
npx wrangler whoami
```

Expected: `whoami` shows your account name and account ID.

- [ ] **Step 3 👤: Create the D1 database and apply the migration**

```bash
npx wrangler d1 create music-collection-tracker-spike
```

The output includes a `database_id` UUID. Add it to the `d1_databases` entry in `workers/api/wrangler.jsonc`. It's not a secret.

```jsonc
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "music-collection-tracker-spike",
      "database_id": "<the UUID printed above>",
      "migrations_dir": "migrations"
    }
  ],
```

Then run `npm run cf:migrate:remote`.
Expected: a table showing `0001_spike_schema.sql │ ✅`.

- [ ] **Step 4 👤: Enable R2 and create the private bucket**
  1. In the dashboard, go to **R2 Object Storage** and enable R2. This needs a payment method on file, but nothing is charged within the free allowance.
  2. Run `npx wrangler r2 bucket create covers`.
  3. In the dashboard, open **R2** → `covers` → **Settings**. Leave **Public access** disabled (no `r2.dev` URL and no custom domain).

- [ ] **Step 4b 👤: Create the Zero Trust team and add the One-time PIN login method**
  1. **Zero Trust team.** In the dashboard, open **Zero Trust**. If asked, choose a team name and the **Free** plan. Your team domain is `https://<team-name>.cloudflareaccess.com`. It is shown under Zero Trust → **Settings** ("Team domain" / "Custom Pages").
  2. **Login method.** Zero Trust → **Settings** → **Authentication** → **Login methods** → **Add new** → **One-time PIN**.

  Doing this before the first deploy means Access can be switched on straight after it (Step 6), so the Worker is publicly reachable for as short a time as possible.

- [ ] **Step 5 👤: First deploy (before Access)**

Run `npm run cf:deploy`.
Expected: `Uploaded music-collection-tracker-spike` and a URL `https://music-collection-tracker-spike.<subdomain>.workers.dev`.

Check:
- `curl -s https://<url>/api/health` returns `{"ok":true}`.
- `curl -s https://<url>/api/me` returns `{"error":"access_not_configured"}`.

The Worker is publicly reachable only until Step 6. The API refuses everything except health while the vars are empty.

- [ ] **Step 6 👤 + agent: Turn on Cloudflare Access (one-time PIN) and point the Worker at it**
  1. **Protect the workers.dev URL.** Go to Workers & Pages → `music-collection-tracker-spike` → **Settings** → **Domains & Routes** → the `workers.dev` row → **Enable Cloudflare Access**. Then open **Manage Cloudflare Access**, which opens the Access application, and:
     - set the policy to **Allow**, *Include* → **Emails** → your email only, and remove any broader rule;
     - set the login methods to **One-time PIN** only;
     - set **Session Duration** to **15 minutes**, for the expiry test;
     - copy the **Application Audience (AUD) Tag**.
  2. **Check it is protected, right away.** Run `curl -sI https://<url>/api/me`. Expected: an Access redirect (302) or a 403, never a response from the app.
  3. **Global session timeout (for the expiry test).** Also set Zero Trust → **Settings** → **Authentication** → **Global session timeout** to **15 minutes**. The default global session is 24 h, and while it is valid Access silently re-issues app tokens through the team domain without asking for a PIN, so the expiry test would never trigger. Note that an iOS standalone (home-screen) app has its own cookie jar, separate from Safari: signing in in Safari does not sign in the installed app.
  4. **Agent:** put the two values in `workers/api/wrangler.jsonc` `vars` (see Q2) and commit:

     `ACCESS_TEAM_DOMAIN` must be exactly `https://<team-name>.cloudflareaccess.com`: with `https://` and no trailing slash. Otherwise the API fails closed with `access_not_configured`.

     ```jsonc
       "vars": {
         // Not secrets: the team domain is shown on the Access login redirect, the AUD is in every token.
         "ACCESS_TEAM_DOMAIN": "https://<team-name>.cloudflareaccess.com",
         "ACCESS_AUD": "<AUD tag>"
       },
     ```

     ```bash
     npm run test:worker
     git add workers/api/wrangler.jsonc
     git commit -F - <<'EOF'
     chore(spike): point the Worker at the D1 database and the Access app

     Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
     Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
     EOF
     ```

     Expected: all tests pass. The tests use their own env values.
  5. **👤 Redeploy:** run `npm run cf:deploy`. Then open the URL in a private window. Expected: the Access PIN page. After entering the PIN, `/spike/cloudflare` shows `Signed in as <your email>`.

- [ ] **Step 7 👤: Run the device tests and the CPU readout**

Fill in every table in `docs/spikes/cloudflare-spike-results.md`, following the steps written there:
- sections 1 and "PIN emails" on the iPhone;
- section 2 from the CI `worker` job and `npm run test:worker`;
- section 3 from Workers Logs;
- section 4 on the iPhone and in the R2 dashboard.

Then write the **Decision** section.

- [ ] **Step 8: Commit the results, push and open the PR**

```bash
git add docs/spikes/cloudflare-spike-results.md
git commit -F - <<'EOF'
docs(spike): record Cloudflare spike results and decision

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
git push -u origin spike/cloudflare
gh api repos/chuanseng-ng/music-collection-tracker/pulls \
  -f title='Cloudflare spike: Access PWA sign-in, atomic D1 batches, free-plan CPU, R2 covers' \
  -f head='spike/cloudflare' \
  -f base='feat/phase-0-setup-and-spike' \
  -f body="$(cat <<'EOF'
Spike for docs/cloudflare-migration.md section 6. Results and decision: docs/spikes/cloudflare-spike-results.md.

- One Worker (workers/api) serves dist/ as static assets and /api/* on workers.dev, behind Cloudflare Access (one-time PIN).
- Access JWT verified with jose (signature via team JWKS, aud, iss, expiry); /api/me.
- leaveHousehold / transferOwnership as single D1 batches with a batch_guard CHECK; tests inject failures at every position.
- Covers uploaded/viewed through the Worker into private R2 (type + 10 MB limits, unguessable keys, private caching).
- /spike/cloudflare page + installable manifest (crossorigin=use-credentials).
- Worker tests: Vitest node project with wrangler getPlatformProxy (vitest-pool-workers needs vitest 4).

Base is the Phase 0 branch; PR #2 itself is unchanged.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_013UW49VbEM1opFhH9oJyoEM
EOF
)"
```

Expected: the API returns JSON with `"html_url": "https://github.com/chuanseng-ng/music-collection-tracker/pull/<n>"`. `gh pr create` is blocked in this environment, so use `gh api` as shown.

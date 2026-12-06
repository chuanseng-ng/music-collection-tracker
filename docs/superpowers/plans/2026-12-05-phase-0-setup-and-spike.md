> **Superseded on 2026-12-06** by [the Phase 0 Cloudflare rework plan](2026-12-06-phase-0-cloudflare-rework.md) (PRD v0.3 moved the backend from Supabase to Cloudflare). Kept unchanged as history.

# Phase 0 – Setup & Spike Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the repo, tooling, retro app shell, local Supabase and CI. Then prove the three riskiest pieces work on real phones: barcode scanning, cover-photo preparation (HEIC, rotation, EXIF removal) and MusicBrainz lookup.

**Architecture:** A React + Vite + TypeScript single-page app, deployed to Cloudflare Pages, talks to Supabase (Postgres, Auth, Storage, Edge Functions). MusicBrainz is called only through a Supabase Edge Function, which sets the required User-Agent and throttles to ≤ 1 request/s. A tiny Cloudflare Worker on a daily cron keeps the free Supabase project from pausing.

**Tech Stack:** Node 22, Vite 8, React 19, TypeScript 7, React Router 8, Tailwind CSS 4, Vitest 5 + Testing Library + jsdom, zod 4, @supabase/supabase-js 2, Supabase CLI 3, zxing-wasm 3, heic2any, browser-image-compression 2, Wrangler 4, oxlint.

**Spec:** `docs/prd.md` (decisions log §0, edge cases §3, architecture §4, final settings §6).

## Global Constraints

- **Versions (pinned, checked 2026-12-05):** vite 8.4.1, react/react-dom 19.3.1, typescript 7.0.2, react-router 8.5.3, @tanstack/react-query 5.108.4, @supabase/supabase-js 2.120.0, supabase (CLI) 3.5.0, tailwindcss + @tailwindcss/vite 4.3.5, vitest 5.1.2, jsdom 31.0.1, @testing-library/react 16.3.3, @testing-library/jest-dom 8.0.0, @testing-library/user-event 14.6.14, zod 4.6.7, zxing-wasm 3.1.8, heic2any 0.0.4, browser-image-compression 2.0.2, wrangler 4.171.0, create-vite 9.4.0. Node **22** (`.nvmrc`).
- **Repo is public, MIT licence.** Never commit secrets. Only the Supabase anon/publishable key may reach the browser bundle. `.env.local`, `.env.*.local` and `supabase/.env` are git-ignored. Service-role keys live only in Supabase/Cloudflare/GitHub secret stores.
- **Git flow:** work on a feature branch, open a PR to `main`, never push to `main` directly.
- **UI language:** English. **Default currency:** SGD. Format dates and numbers with locale `en-SG`.
- **Visual style:** retro record shop. Only the colour tokens defined in Task 2 (`paper`, `paper-dark`, `ink`, `mustard`, `teal`, `maroon`, `orange`). Text colour pairs must pass WCAG AA (≥ 4.5:1); `orange` is decorative only, never a text background.
- **No third-party requests from the browser** except Supabase, Cover Art Archive images, and the app's own origin. No Google Fonts, no analytics, no CDN-hosted WASM (zxing WASM is bundled).
- **MusicBrainz:** every request goes through the Edge Function, with User-Agent `MusicCollectionTracker/0.1 ( https://github.com/chuanseng-ng/music-collection-tracker )`, at most 1 request per second.
- **Cover photos:** one per item, JPEG, longest side ≤ **1600 px**, target ≈ 300 KB (`maxSizeMB: 0.4`), **EXIF removed**. Input files ≤ 25 MB. Allowed inputs: JPEG, PNG, WebP, HEIC/HEIF.
- **TypeScript:** `verbatimModuleSyntax` and `erasableSyntaxOnly` are on, so use `import type` for types and **no `enum`s** (use string-literal unions).
- **Tests:** Vitest with `globals: false`, so import `describe/it/expect/vi` explicitly.
- **Edge Functions:** `supabase/functions/_shared/` is runtime-neutral (no `npm:`/`jsr:`/URL imports, no `Deno.*`), because the app and Vitest import it too. Deno-only helpers go in `supabase/functions/_deno/`. Each function keeps its logic in a testable `handler.ts` and a thin Deno `index.ts`. See `supabase/functions/README.md`.

---

## File structure (end of Phase 0)

```
.github/workflows/ci.yml                 CI: lint, typecheck, unit tests, build; deno check of Edge Functions
.nvmrc  .env.example  LICENSE  README.md
package.json  vite.config.ts  vitest.config.ts  tsconfig*.json  .oxlintrc.json  index.html
src/
  main.tsx                               React entry
  index.css                              Tailwind import + retro theme tokens + focus ring colour
  app/routes.tsx                         Route table (shared by app and tests; spike pages lazy-loaded)
  app/router.ts                          createBrowserRouter(routes)
  app/AppShell.tsx                       Header, nav, <Outlet/>
  app/AppShell.test.tsx
  pages/CollectionPage.tsx               Placeholder (Phase 1 fills it)
  pages/AddPage.tsx                      Placeholder (Phase 1 fills it)
  pages/NotFoundPage.tsx
  pages/spike/ScanSpikePage.tsx          Device test page for barcode scanning
  pages/spike/PhotoSpikePage.tsx         Device test page for image preparation
  pages/spike/LookupSpikePage.tsx        Test page for MusicBrainz lookup
  lib/env.ts  lib/env.test.ts            Validated env vars
  lib/supabase.ts                        Supabase client singleton
  features/scan/decoder.ts               Native BarcodeDetector / zxing-wasm wrapper
  features/scan/decoder.test.ts
  features/scan/BarcodeScanner.tsx       Camera scanner + photo + manual fallback
  features/scan/BarcodeScanner.test.tsx
  features/photos/prepareImage.ts        HEIC→JPEG, resize, strip EXIF
  features/photos/prepareImage.test.ts
  features/lookup/lookup.ts              Calls the Edge Function
  features/lookup/lookup.test.ts
  styles/contrast.test.ts                WCAG contrast check of theme tokens
  test/setup.ts                          jest-dom + cleanup
supabase/
  config.jsonc                           (generated by `supabase init`, then edited)
  migrations/20261205000000_ping.sql     ping() RPC for keep-alive
  functions/_shared/barcode.ts           GTIN validation (shared by client + function)
  functions/_shared/barcode.test.ts
  functions/_shared/musicbrainz.ts       Request parsing, URL building, response mapping
  functions/_shared/musicbrainz.test.ts
  functions/_shared/throttle.ts          Per-isolate ≥1.1 s throttle (Phase 1 replaces it)
  functions/_shared/throttle.test.ts
  functions/musicbrainz-lookup/handler.ts  Request logic (runtime-neutral, dependencies injected)
  functions/musicbrainz-lookup/handler.test.ts
  functions/musicbrainz-lookup/index.ts  Deno entry: Deno.serve(createLookupHandler(...))
  functions/README.md                    Where Edge Function code goes (_shared vs _deno)
workers/maintenance/
  tsconfig.json                          Worker typecheck (referenced from the root tsconfig.json)
  wrangler.toml                          Daily cron
  src/index.ts                           Keep-alive ping (Phase 1 adds trash purge)
  src/index.test.ts
docs/spikes/phase-0-results.md           Real-device results (filled in during Task 8)
```

---

### Task 1: Scaffold, licence, test harness and CI

**Files:**
- Create (via create-vite, then edited): `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `index.html`, `.oxlintrc.json`, `.gitignore`, `src/main.tsx`
- Create: `vitest.config.ts`, `src/test/setup.ts`, `src/app/smoke.test.ts`, `.nvmrc`, `.github/workflows/ci.yml`
- Modify: `README.md` (already on `main` from the initial commit; `LICENSE` is also already there and stays unchanged)
- Delete: `src/App.tsx`, `src/App.css`, `src/assets/`, `public/vite.svg` (whatever the template generated that isn't listed above)

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `typecheck`, `lint`, `test`, `test:watch`; Vitest config other tasks add tests to.

- [ ] **Step 1: Generate the template in a temp folder and copy it in** (the repo already has `docs/`, `README.md` and `LICENSE`, so don't scaffold into `.`; `cp -n` keeps the existing files)

```bash
npm create vite@9.4.0 app-tmp -- --template react-ts --no-interactive
cp -rn app-tmp/. .
rm -rf app-tmp src/App.tsx src/App.css src/assets public/vite.svg
```

- [ ] **Step 2: Install pinned dependencies**

```bash
npm install
npm install react-router@8.5.3 @tanstack/react-query@5.108.4 @supabase/supabase-js@2.120.0 zod@4.6.7 zxing-wasm@3.1.8 heic2any@0.0.4 browser-image-compression@2.0.2
npm install -D vitest@5.1.2 jsdom@31.0.1 @testing-library/react@16.3.3 @testing-library/jest-dom@8.0.0 @testing-library/user-event@14.6.14 tailwindcss@4.3.5 @tailwindcss/vite@4.3.5 supabase@3.5.0 wrangler@4.171.0
```

- [ ] **Step 3: Set the scripts in `package.json`** (replace the `"name"` and `"scripts"` blocks; keep the generated dependency lists)

```json
{
  "name": "music-collection-tracker",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "engines": { "node": ">=22" },
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "typecheck": "tsc -b",
    "lint": "oxlint",
    "test": "vitest run",
    "test:watch": "vitest",
    "preview": "vite preview"
  }
}
```

- [ ] **Step 4: Create `vitest.config.ts`**

```ts
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      globals: false,
      // Process only index.css so the contrast test can read it via ?raw; other CSS stays stubbed.
      css: { include: [/index\.css/] },
      setupFiles: ['./src/test/setup.ts'],
      include: [
        'src/**/*.test.{ts,tsx}',
        'supabase/functions/_shared/**/*.test.ts',
        'supabase/functions/*/handler.test.ts',
        'workers/**/*.test.ts',
      ],
      env: {
        // Dummy values so modules that read env can load in tests. Not secrets.
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'test-anon-key-not-a-secret-0000',
      },
    },
  }),
)
```

As built, this is the final file: `css.include` comes from Task 2 (contrast test) and the `handler.test.ts` glob from Task 6; add them then if you follow the tasks in order. Add `"vitest.config.ts"` next to `"vite.config.ts"` in `tsconfig.node.json` `include`, so `tsc -b` type-checks it.

- [ ] **Step 5: Create `src/test/setup.ts`**

```ts
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})
```

- [ ] **Step 6: Write the smoke test `src/app/smoke.test.ts`**

```ts
import { describe, expect, it } from 'vitest'

describe('test harness', () => {
  it('runs with jsdom and jest-dom matchers', () => {
    document.body.innerHTML = '<p>hello</p>'
    expect(document.querySelector('p')).toHaveTextContent('hello')
  })
})
```

- [ ] **Step 7: Run it**

Run: `npm test`
Expected: PASS, 1 test.

- [ ] **Step 8: Replace `src/main.tsx` with a temporary entry** (Task 2 replaces it with the router)

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <h1>Music Collection Tracker</h1>
  </StrictMode>,
)
```

Also delete the `import './index.css'` line if the template added one, and delete `src/index.css`; Task 2 recreates it.

- [ ] **Step 9: Set the page title in `index.html`**: replace the `<title>` contents with `Music Collection Tracker`, and remove the `<link rel="icon" … vite.svg>` line.

- [ ] **Step 10: Create `.nvmrc`**

```
22
```

- [ ] **Step 11: Check `LICENSE`.** It already exists from the initial commit on `main` (MIT, "Copyright (c) 2026 chuanseng-ng"). Run `head -3 LICENSE` and expect `MIT License`. Don't recreate it.

- [ ] **Step 12: Make sure `.gitignore` covers env files.** Append:

```
# env & secrets
.env
.env.local
.env.*.local
supabase/.env
supabase/.temp
.wrangler
```

- [ ] **Step 13: Replace `README.md`** (overwrites the short initial-commit version)

````markdown
# Music Collection Tracker

Track your vinyl, CDs, cassettes and more, alone or with family and friends.
Spec: [docs/prd.md](docs/prd.md) · Build plans: [docs/superpowers/plans](docs/superpowers/plans)

## Requirements
- Node 22 (`nvm use`)
- Docker (for the local Supabase stack)

## Local development
```bash
npm install
npx supabase start                 # starts local Postgres/Auth/Storage/Functions
npx supabase status -o env         # copy API_URL and the anon (or publishable) key
cp .env.example .env.local         # paste them into .env.local
npx supabase functions serve       # in a second terminal
npm run dev
```

## Checks
```bash
npm run lint && npm run typecheck && npm test && npm run build
```

## Licence
MIT
````

- [ ] **Step 14: Create `.github/workflows/ci.yml`**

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
      - run: npm test
      - run: npm run build
```

- [ ] **Step 15: Verify everything**

Run: `npm run lint && npm run typecheck && npm test && npm run build`
Expected: all succeed; `dist/` is created.

- [ ] **Step 16: Commit**

```bash
git add -A
git commit -m "chore: scaffold Vite React TS app with Vitest, CI and MIT licence"
```

---

### Task 2: Retro theme, app shell and routes

**Files:**
- Create: `src/index.css`, `src/styles/contrast.test.ts`, `src/app/AppShell.tsx`, `src/app/AppShell.test.tsx`, `src/app/routes.tsx`, `src/app/router.ts`, `src/pages/CollectionPage.tsx`, `src/pages/AddPage.tsx`, `src/pages/NotFoundPage.tsx`
- Modify: `vite.config.ts`, `src/main.tsx`

**Interfaces:**
- Produces: `routes: RouteObject[]` from `src/app/routes.tsx` (Phase 1 adds routes here). Tailwind colour utilities `bg-paper`, `bg-paper-dark`, `text-ink`, `bg-mustard`, `bg-teal`, `bg-maroon`, `text-orange`, and fonts `font-display`, `font-body`.

- [ ] **Step 1: Write the failing contrast test `src/styles/contrast.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

function readTokens(): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const m of css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[m[1]] = m[2]
  return tokens
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Every text/background pair the UI is allowed to use (contrast is symmetric).
const TEXT_PAIRS: Array<[text: string, background: string]> = [
  ['ink', 'paper'],
  ['ink', 'paper-dark'],
  ['ink', 'mustard'],
  ['paper', 'teal'],
  ['paper', 'maroon'],
  ['paper', 'ink'],
]

describe('theme colour contrast', () => {
  const tokens = readTokens()
  it.each(TEXT_PAIRS)('%s on %s meets WCAG AA (4.5:1)', (text, bg) => {
    expect(tokens[text], `missing --color-${text}`).toBeDefined()
    expect(tokens[bg], `missing --color-${bg}`).toBeDefined()
    expect(contrast(tokens[text], tokens[bg])).toBeGreaterThanOrEqual(4.5)
  })
})

// Focus ring (WCAG 1.4.11, 3:1). The ring colour is the --focus-ring custom property: a default on
// :root, overridable per surface with `.bg-<surface> { --focus-ring: var(--color-<token>) }`.
// The ring sits outside the element (outline-offset), so it is drawn on the surrounding surface.
// List every surface a focusable element can sit on; add a surface (and an override if needed)
// before placing focusable elements on teal, maroon or ink.
const RING_SURFACES = ['paper', 'paper-dark', 'mustard']

function focusRingColours(): { fallback: string | undefined; overrides: Record<string, string> } {
  const fallback = /:root\s*\{[^}]*--focus-ring:\s*var\(--color-([a-z-]+)\)/.exec(css)?.[1]
  const overrides: Record<string, string> = {}
  for (const m of css.matchAll(/\.bg-([a-z-]+)\s*\{[^}]*--focus-ring:\s*var\(--color-([a-z-]+)\)/g)) {
    overrides[m[1]] = m[2]
  }
  return { fallback, overrides }
}

describe('focus ring contrast', () => {
  const tokens = readTokens()
  const { fallback, overrides } = focusRingColours()

  it('draws :focus-visible with the --focus-ring colour', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:[^;}]*var\(--focus-ring\)/)
    expect(fallback, 'missing :root --focus-ring').toBeDefined()
  })

  it.each(RING_SURFACES)('focus ring on %s meets 3:1', (surface) => {
    const ring = overrides[surface] ?? fallback ?? ''
    expect(tokens[ring], `missing --color-${ring}`).toBeDefined()
    expect(tokens[surface], `missing --color-${surface}`).toBeDefined()
    expect(contrast(tokens[ring], tokens[surface])).toBeGreaterThanOrEqual(3)
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/styles/contrast.test.ts`
Expected: FAIL: Vite can't resolve `../index.css?raw`.

The test reads the CSS with Vite's `?raw` import (typed by `vite/client`), so the app config needs no Node types; don't add `"node"` to `tsconfig.app.json`. Vitest stubs CSS by default, so `vitest.config.ts` sets `test.css: { include: [/index\.css/] }`. The focus-ring checks (WCAG 1.4.11, 3:1) cover every surface a focusable element can sit on.

- [ ] **Step 3: Create `src/index.css`**

```css
@import "tailwindcss";

@theme {
  --color-paper: #f4e9d8;
  --color-paper-dark: #e8d8bf;
  --color-ink: #2b1d14;
  --color-mustard: #e0a93b;
  --color-teal: #2f6f6a;
  --color-maroon: #7a2e2e;
  --color-orange: #d9622b;

  --font-display: "Rockwell", "Roboto Slab", "Courier New", Georgia, serif;
  --font-body: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}

html {
  background: var(--color-paper);
  color: var(--color-ink);
  font-family: var(--font-body);
}

/* Focus ring colour per surface (WCAG 1.4.11, ≥3:1; checked in src/styles/contrast.test.ts).
   Teal on paper; ink on mustard (teal is only 2.75:1 there). Inherited by everything inside. */
:root {
  --focus-ring: var(--color-teal);
}

.bg-mustard {
  --focus-ring: var(--color-ink);
}

:focus-visible {
  outline: 3px solid var(--focus-ring);
  outline-offset: 2px;
}
```

- [ ] **Step 4: Run the contrast test**

Run: `npx vitest run src/styles/contrast.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Add the Tailwind plugin to `vite.config.ts`**

```ts
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})
```

- [ ] **Step 6: Write the failing shell test `src/app/AppShell.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from './routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
}

describe('AppShell', () => {
  it('shows the app name and main navigation', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: 'Music Collection Tracker' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Collection')
    expect(nav).toHaveTextContent('Add')
  })

  it('renders the collection page at /', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Your collection' })).toBeInTheDocument()
  })

  it('renders the add page at /add', () => {
    renderAt('/add')
    expect(screen.getByRole('heading', { level: 1, name: 'Add a record' })).toBeInTheDocument()
  })

  it('renders a not-found page for unknown paths', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })
})
```

- [ ] **Step 7: Run it to verify it fails**

Run: `npx vitest run src/app/AppShell.test.tsx`
Expected: FAIL: cannot resolve `./routes`.

- [ ] **Step 8: Create the pages**

`src/pages/CollectionPage.tsx`:
```tsx
export function CollectionPage() {
  return <h1 className="font-display text-3xl">Your collection</h1>
}
```

`src/pages/AddPage.tsx`:
```tsx
export function AddPage() {
  return <h1 className="font-display text-3xl">Add a record</h1>
}
```

`src/pages/NotFoundPage.tsx`:
```tsx
import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <section>
      <h1 className="font-display text-3xl">Page not found</h1>
      <p className="mt-2">
        That groove doesn't exist. <Link className="underline" to="/">Back to your collection</Link>
      </p>
    </section>
  )
}
```

- [ ] **Step 9: Create `src/app/AppShell.tsx`**

```tsx
import { NavLink, Outlet } from 'react-router'

function navClass({ isActive }: { isActive: boolean }): string {
  const base = 'rounded border-2 border-ink px-3 py-1 font-display'
  return isActive ? `${base} bg-ink text-paper` : `${base} bg-paper text-ink hover:bg-paper-dark`
}

export function AppShell() {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="border-b-4 border-ink bg-mustard">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <NavLink to="/" className="font-display text-2xl tracking-wide">
            Music Collection Tracker
          </NavLink>
          <nav aria-label="Main" className="flex gap-2">
            <NavLink to="/" end className={navClass}>
              Collection
            </NavLink>
            <NavLink to="/add" className={navClass}>
              Add
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
```

- [ ] **Step 10: Create `src/app/routes.tsx`**

```tsx
import type { RouteObject } from 'react-router'
import { AddPage } from '../pages/AddPage'
import { CollectionPage } from '../pages/CollectionPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { AppShell } from './AppShell'

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <CollectionPage /> },
      { path: 'add', element: <AddPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
```

- [ ] **Step 11: Create `src/app/router.ts`**

```ts
import { createBrowserRouter } from 'react-router'
import { routes } from './routes'

export const router = createBrowserRouter(routes)
```

- [ ] **Step 12: Replace `src/main.tsx`**

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './app/router'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
```

- [ ] **Step 13: Run the tests**

Run: `npm test`
Expected: PASS (smoke, contrast ×6, AppShell ×4).

- [ ] **Step 14: Check it visually.** Run `npm run dev`, open http://localhost:5173, and check the mustard header, cream page, ink text and that the nav highlights the current page. Delete `src/app/smoke.test.ts`; the real tests replace it.

- [ ] **Step 15: Commit**

```bash
git add -A
git commit -m "feat: retro theme tokens, app shell and routes"
```

> **Note for Cloudflare Pages:** no `_redirects` file is needed. Pages treats a project with no top-level `404.html` as a single-page app and serves `index.html` for unknown paths.

---

### Task 3: Local Supabase, env validation and client

**Files:**
- Create: `supabase/config.jsonc` (via `supabase init`), `supabase/migrations/20261205000000_ping.sql`, `.env.example`, `src/lib/env.ts`, `src/lib/env.test.ts`, `src/lib/supabase.ts`

**Interfaces:**
- Produces: `readEnv(source: Record<string, unknown>): AppEnv` where `AppEnv = { supabaseUrl: string; supabaseAnonKey: string }`. `supabase` (a `SupabaseClient`) exported from `src/lib/supabase.ts`; **every later module imports the client from here.** Postgres function `public.ping() returns text` (used by Task 7).

- [ ] **Step 1: Initialise Supabase**

```bash
npx supabase init
```
When asked about IDE settings, answer **No**. Supabase CLI 3.5 creates `supabase/config.jsonc` (older CLIs wrote `config.toml`; if you get that, use the TOML form below).

- [ ] **Step 2: Edit the Supabase config.** In `supabase/config.jsonc`, inside `"auth": { … }`, set:

```jsonc
"site_url": "http://localhost:5173",
"additional_redirect_urls": ["http://localhost:5173", "http://127.0.0.1:5173"],
```

and add to the top-level object (merge with any existing `"functions"` entry):

```jsonc
// Phase 0 only: the spike pages call this without a signed-in user.
// Phase 1 switches this to true and checks the user inside the function.
"functions": {
  "musicbrainz-lookup": { "verify_jwt": false }
}
```

If your CLI generated `supabase/config.toml` instead, the equivalent is:

```toml
[auth]
site_url = "http://localhost:5173"
additional_redirect_urls = ["http://localhost:5173", "http://127.0.0.1:5173"]

[functions.musicbrainz-lookup]
verify_jwt = false
```

- [ ] **Step 3: Write the failing test `src/lib/env.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { readEnv } from './env'

describe('readEnv', () => {
  it('returns typed values when env is valid', () => {
    expect(
      readEnv({
        VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
        VITE_SUPABASE_ANON_KEY: 'a-valid-looking-anon-key-123',
      }),
    ).toEqual({ supabaseUrl: 'http://127.0.0.1:54321', supabaseAnonKey: 'a-valid-looking-anon-key-123' })
  })

  it('names every missing variable in the error', () => {
    expect(() => readEnv({})).toThrow(/VITE_SUPABASE_URL.*VITE_SUPABASE_ANON_KEY/)
  })

  it('rejects a URL that is not a URL', () => {
    expect(() =>
      readEnv({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_ANON_KEY: 'a-valid-looking-anon-key-123' }),
    ).toThrow(/VITE_SUPABASE_URL/)
  })
})
```

- [ ] **Step 4: Run it to verify it fails**

Run: `npx vitest run src/lib/env.test.ts`
Expected: FAIL: cannot resolve `./env`.

- [ ] **Step 5: Create `src/lib/env.ts`**

```ts
import { z } from 'zod'

const EnvSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
})

export type AppEnv = { supabaseUrl: string; supabaseAnonKey: string }

export function readEnv(source: Record<string, unknown>): AppEnv {
  const parsed = EnvSchema.safeParse(source)
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ')
    throw new Error(
      `Missing or invalid environment variables: ${names}. Copy .env.example to .env.local and fill it in.`,
    )
  }
  return {
    supabaseUrl: parsed.data.VITE_SUPABASE_URL,
    supabaseAnonKey: parsed.data.VITE_SUPABASE_ANON_KEY,
  }
}
```

- [ ] **Step 6: Run the test**

Run: `npx vitest run src/lib/env.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 7: Create `src/lib/supabase.ts`**

```ts
import { createClient } from '@supabase/supabase-js'
import { readEnv } from './env'

const env = readEnv(import.meta.env)

export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey)
```

- [ ] **Step 8: Create `.env.example`**

```
# Local: values from `npx supabase status -o env` (API_URL and ANON_KEY, or PUBLISHABLE_KEY if shown).
# Cloud: Supabase dashboard → Project Settings → API. Never put a service-role/secret key here.
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=paste-the-anon-or-publishable-key-here
```

- [ ] **Step 9: Create `supabase/migrations/20261205000000_ping.sql`**

```sql
-- Cheap RPC used by the maintenance worker to keep the free-tier project active.
create or replace function public.ping()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select 'ok'::text
$$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
```

- [ ] **Step 10: Start Supabase and check the migration**

```bash
npx supabase start
npx supabase db reset
KEY=$(npx supabase status -o env | grep -E '^(PUBLISHABLE_KEY|ANON_KEY)=' | head -1 | cut -d= -f2- | tr -d '"')
curl -s -X POST "http://127.0.0.1:54321/rest/v1/rpc/ping" -H "apikey: $KEY" -H "Content-Type: application/json" -d '{}'
```
Expected: `"ok"`.

- [ ] **Step 11: Create `.env.local`** from `.env.example` with the local values (it's git-ignored). Run `npm run dev` and check the app loads without an env error in the console.

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "feat: local Supabase project, validated env and client, ping RPC"
```

---

### Task 4: Barcode validation, decoder and scanner (spike)

**Files:**
- Create: `supabase/functions/_shared/barcode.ts`, `supabase/functions/_shared/barcode.test.ts`, `src/features/scan/decoder.ts`, `src/features/scan/decoder.test.ts`, `src/features/scan/BarcodeScanner.tsx`, `src/features/scan/BarcodeScanner.test.tsx`, `src/pages/spike/ScanSpikePage.tsx`
- Modify: `src/app/routes.tsx`, `tsconfig.app.json`

**Interfaces:**
- Produces (`supabase/functions/_shared/barcode.ts`): `type BarcodeKind = 'EAN-13' | 'UPC-A' | 'EAN-8'`; `normalizeBarcode(raw: string): { code: string; kind: BarcodeKind } | null`; `barcodeSearchVariants(code: string): string[]`; `expandUpcE(code: string): string | null`; `normalizeDetected(text: string, format: string): string | null`.
- Produces (`src/features/scan/decoder.ts`): `type DecoderKind = 'native' | 'zxing'`; `type DetectorGlobal`; `pickDecoderKind(g: DetectorGlobal): Promise<DecoderKind>`; `createDecoder(kind: DecoderKind): Promise<BarcodeDecoder>` with `type DecodedSymbol = { text: string; format: string }` and `BarcodeDecoder = { decode(image: ImageData): Promise<DecodedSymbol[]> }`.
- Produces (`BarcodeScanner.tsx`): `<BarcodeScanner onDetected={(code: string) => void} />`. `code` is always a normalised, checksum-valid barcode.

- [ ] **Step 1: Let the app tsconfig see the shared folder.** In `tsconfig.app.json` change `"include": ["src"]` to:

```json
"include": ["src", "supabase/functions/_shared"]
```

- [ ] **Step 2: Write the failing test `supabase/functions/_shared/barcode.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { barcodeSearchVariants, normalizeBarcode } from './barcode.ts'

describe('normalizeBarcode', () => {
  it.each([
    ['4006381333931', '4006381333931', 'EAN-13'],
    ['036000291452', '036000291452', 'UPC-A'],
    ['96385074', '96385074', 'EAN-8'],
    ['0 36000 29145 2', '036000291452', 'UPC-A'],
    [' 4006381-333931 ', '4006381333931', 'EAN-13'],
  ])('accepts %s', (raw, code, kind) => {
    expect(normalizeBarcode(raw)).toEqual({ code, kind })
  })

  it.each([
    ['4006381333932', 'bad check digit'],
    ['12345', 'too short'],
    ['12345678901234', 'GTIN-14 not supported'],
    ['', 'empty'],
    ['abcdefghijklm', 'letters'],
  ])('rejects %s (%s)', (raw) => {
    expect(normalizeBarcode(raw)).toBeNull()
  })
})

describe('barcodeSearchVariants', () => {
  it('adds the EAN-13 form of a UPC-A code', () => {
    expect(barcodeSearchVariants('036000291452')).toEqual(['036000291452', '0036000291452'])
  })
  it('adds the UPC-A form of an EAN-13 starting with 0', () => {
    expect(barcodeSearchVariants('0036000291452')).toEqual(['0036000291452', '036000291452'])
  })
  it('returns EAN-13 codes not starting with 0 unchanged', () => {
    expect(barcodeSearchVariants('4006381333931')).toEqual(['4006381333931'])
  })
})
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npx vitest run supabase/functions/_shared/barcode.test.ts`
Expected: FAIL: cannot resolve `./barcode.ts`.

- [ ] **Step 4: Create `supabase/functions/_shared/barcode.ts`** (no Deno or DOM APIs: it runs in both the browser and the Edge Function)

```ts
export type BarcodeKind = 'EAN-13' | 'UPC-A' | 'EAN-8'

const KIND_BY_LENGTH: Record<number, BarcodeKind> = { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13' }

/** GTIN check digit: weights 3,1,3,1… starting from the rightmost data digit. */
function hasValidCheckDigit(digits: string): boolean {
  const nums = [...digits].map(Number)
  const check = nums.pop()
  let sum = 0
  let weight = 3
  for (let i = nums.length - 1; i >= 0; i--) {
    sum += nums[i] * weight
    weight = weight === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10 === check
}

/**
 * Strips spaces/dashes and validates EAN-13, UPC-A or EAN-8.
 * UPC-E (8 digits, compressed) is not supported: its check digit is computed on the
 * expanded form, so it would be rejected here and the user falls back to search/manual.
 */
export function normalizeBarcode(raw: string): { code: string; kind: BarcodeKind } | null {
  const code = raw.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(code)) return null
  const kind = KIND_BY_LENGTH[code.length]
  if (!kind || !hasValidCheckDigit(code)) return null
  return { code, kind }
}

/** MusicBrainz stores barcodes as printed; a UPC-A may be stored as its 13-digit EAN form or vice versa. */
export function barcodeSearchVariants(code: string): string[] {
  if (code.length === 12) return [code, `0${code}`]
  if (code.length === 13 && code.startsWith('0')) return [code, code.slice(1)]
  return [code]
}
```

- [ ] **Step 5: Run the test**

Run: `npx vitest run supabase/functions/_shared/barcode.test.ts`
Expected: PASS, 13 tests.

- [ ] **Step 6: Write the failing test `src/features/scan/decoder.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { pickDecoderKind } from './decoder'

describe('pickDecoderKind', () => {
  it('uses zxing when BarcodeDetector is missing (iOS Safari, Firefox)', async () => {
    expect(await pickDecoderKind({})).toBe('zxing')
  })

  it('uses the native detector when it supports EAN-13 and UPC-A', async () => {
    const BarcodeDetector = { getSupportedFormats: async () => ['qr_code', 'ean_13', 'upc_a', 'ean_8'] }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('native')
  })

  it('uses zxing when the native detector lacks retail formats', async () => {
    const BarcodeDetector = { getSupportedFormats: async () => ['qr_code'] }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('zxing')
  })

  it('uses zxing when getSupportedFormats throws', async () => {
    const BarcodeDetector = {
      getSupportedFormats: async () => {
        throw new Error('boom')
      },
    }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('zxing')
  })
})
```

- [ ] **Step 7: Run it to verify it fails**

Run: `npx vitest run src/features/scan/decoder.test.ts`
Expected: FAIL: cannot resolve `./decoder`.

- [ ] **Step 8: Create `src/features/scan/decoder.ts`**

```ts
export type DecoderKind = 'native' | 'zxing'

export interface BarcodeDecoder {
  decode(image: ImageData): Promise<string[]>
}

type NativeDetectorInstance = { detect(image: ImageData): Promise<Array<{ rawValue: string }>> }
type NativeDetectorCtor = {
  new (options: { formats: string[] }): NativeDetectorInstance
  getSupportedFormats(): Promise<string[]>
}

/** The subset of `globalThis` we look at. Kept minimal so tests can fake it. */
export type DetectorGlobal = { BarcodeDetector?: { getSupportedFormats(): Promise<string[]> } }

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

export async function pickDecoderKind(g: DetectorGlobal): Promise<DecoderKind> {
  if (!g.BarcodeDetector) return 'zxing'
  try {
    const formats = await g.BarcodeDetector.getSupportedFormats()
    return formats.includes('ean_13') && formats.includes('upc_a') ? 'native' : 'zxing'
  } catch {
    return 'zxing'
  }
}

export async function createDecoder(kind: DecoderKind): Promise<BarcodeDecoder> {
  if (kind === 'native') {
    const Ctor = (globalThis as unknown as { BarcodeDetector: NativeDetectorCtor }).BarcodeDetector
    const detector = new Ctor({ formats: NATIVE_FORMATS })
    return {
      async decode(image) {
        const results = await detector.detect(image)
        return results.map((r) => r.rawValue)
      },
    }
  }

  // Loaded lazily so the WASM is only fetched when needed. Bundled (no CDN).
  const { readBarcodes, prepareZXingModule } = await import('zxing-wasm/reader')
  const { default: wasmUrl } = await import('zxing-wasm/reader/zxing_reader.wasm?url')
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
    },
  })
  return {
    async decode(image) {
      const results = await readBarcodes(image, {
        formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      })
      return results.filter((r) => r.isValid).map((r) => r.text)
    },
  }
}
```

- [ ] **Step 9: Run the test**

Run: `npx vitest run src/features/scan/decoder.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 10: Write the failing scanner test `src/features/scan/BarcodeScanner.test.tsx`** (jsdom has no camera, so this covers the fallback path; the camera path is tested on devices in Task 8)

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BarcodeScanner } from './BarcodeScanner'

describe('BarcodeScanner without a camera', () => {
  it('explains the camera is unavailable and offers manual entry', async () => {
    render(<BarcodeScanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/camera isn't available/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Barcode digits')).toBeInTheDocument()
    expect(screen.getByLabelText('Photo of the barcode')).toBeInTheDocument()
  })

  it('calls onDetected with the normalised code for valid manual entry', async () => {
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await userEvent.type(await screen.findByLabelText('Barcode digits'), '0 36000 29145 2')
    await userEvent.click(screen.getByRole('button', { name: 'Use barcode' }))
    expect(onDetected).toHaveBeenCalledWith('036000291452')
  })

  it('shows an error and does not call onDetected for an invalid code', async () => {
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await userEvent.type(await screen.findByLabelText('Barcode digits'), '4006381333932')
    await userEvent.click(screen.getByRole('button', { name: 'Use barcode' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/doesn't look like a valid barcode/i)
    expect(onDetected).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 11: Run it to verify it fails**

Run: `npx vitest run src/features/scan/BarcodeScanner.test.tsx`
Expected: FAIL: cannot resolve `./BarcodeScanner`.

- [ ] **Step 12: Create `src/features/scan/BarcodeScanner.tsx`**

```tsx
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { normalizeBarcode } from '../../../supabase/functions/_shared/barcode.ts'
import { createDecoder, pickDecoderKind } from './decoder'
import type { BarcodeDecoder, DetectorGlobal } from './decoder'

type Status = 'starting' | 'scanning' | 'unavailable'

type Props = { onDetected: (code: string) => void }

function stopStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop()
}

function firstValid(codes: string[]): string | null {
  for (const raw of codes) {
    const hit = normalizeBarcode(raw)
    if (hit) return hit.code
  }
  return null
}

async function decodeImageFile(file: File, decoder: BarcodeDecoder): Promise<string | null> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0)
  return firstValid(await decoder.decode(ctx.getImageData(0, 0, canvas.width, canvas.height)))
}

export function BarcodeScanner({ onDetected }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<Status>('starting')
  const [manual, setManual] = useState('')
  const [error, setError] = useState<string | null>(null)
  const handleDetected = useEffectEvent((code: string) => onDetected(code))

  useEffect(() => {
    let cancelled = false
    let stream: MediaStream | undefined
    let timer: number | undefined

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('unavailable')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (cancelled) {
          stopStream(stream)
          return
        }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        const decoder = await createDecoder(await pickDecoderKind(globalThis as DetectorGlobal))
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('No 2D canvas')
        setStatus('scanning')

        const tick = async () => {
          if (cancelled) return
          if (video.videoWidth > 0) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            ctx.drawImage(video, 0, 0)
            const code = firstValid(await decoder.decode(ctx.getImageData(0, 0, canvas.width, canvas.height)))
            if (code) {
              cancelled = true
              if (stream) stopStream(stream)
              handleDetected(code)
              return
            }
          }
          timer = window.setTimeout(tick, 250)
        }
        void tick()
      } catch {
        if (!cancelled) setStatus('unavailable')
      }
    }

    void start()
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      if (stream) stopStream(stream)
    }
  }, [])

  function submitManual(e: FormEvent) {
    e.preventDefault()
    const hit = normalizeBarcode(manual)
    if (!hit) {
      setError("That doesn't look like a valid barcode. Check the digits, or search by artist and title instead.")
      return
    }
    setError(null)
    onDetected(hit.code)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      const decoder = await createDecoder(await pickDecoderKind(globalThis as DetectorGlobal))
      const code = await decodeImageFile(file, decoder)
      if (code) onDetected(code)
      else setError("Couldn't read a barcode in that photo. Try a closer, sharper shot, or type the digits.")
    } catch {
      setError("Couldn't read that photo. Try another one, or type the digits.")
    }
  }

  return (
    <div className="space-y-4">
      {status !== 'unavailable' && (
        <div className="overflow-hidden rounded border-4 border-ink bg-ink">
          <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
          <p className="bg-ink px-3 py-2 text-paper" aria-live="polite">
            {status === 'starting' ? 'Starting camera…' : 'Point the camera at the barcode'}
          </p>
        </div>
      )}
      {status === 'unavailable' && (
        <p className="rounded border-2 border-ink bg-paper-dark p-3">
          The camera isn't available (permission denied, or no camera). Take a photo of the barcode or type the digits.
        </p>
      )}

      <label className="block">
        <span className="font-display">Photo of the barcode</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*"
          aria-label="Photo of the barcode"
          onChange={(e) => void onPhoto(e.target.files?.[0])}
        />
      </label>

      <form onSubmit={submitManual} className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="font-display">Barcode digits</span>
          <input
            className="mt-1 block rounded border-2 border-ink bg-paper px-2 py-1"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Barcode digits"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
        </label>
        <button type="submit" className="rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper">
          Use barcode
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded border-2 border-maroon bg-paper p-2 text-maroon">
          {error}
        </p>
      )}
    </div>
  )
}
```

- [ ] **Step 13: Run the test**

Run: `npx vitest run src/features/scan/BarcodeScanner.test.tsx`
Expected: PASS, 3 tests.

- [ ] **Step 14: Create `src/pages/spike/ScanSpikePage.tsx`**

```tsx
import { useState } from 'react'
import { barcodeSearchVariants } from '../../../supabase/functions/_shared/barcode.ts'
import { BarcodeScanner } from '../../features/scan/BarcodeScanner'

export function ScanSpikePage() {
  const [code, setCode] = useState<string | null>(null)
  const [scanKey, setScanKey] = useState(0)
  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: barcode scanning</h1>
      {code ? (
        <div className="space-y-2 rounded border-2 border-ink bg-paper-dark p-3">
          <p>
            Detected: <strong>{code}</strong>
          </p>
          <p>Search variants: {barcodeSearchVariants(code).join(', ')}</p>
          <button
            className="rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper"
            onClick={() => {
              setCode(null)
              setScanKey((k) => k + 1)
            }}
          >
            Scan again
          </button>
        </div>
      ) : (
        <BarcodeScanner key={scanKey} onDetected={setCode} />
      )}
    </section>
  )
}
```

- [ ] **Step 15: Add the route** in `src/app/routes.tsx`, before the `'*'` route. Spike pages are lazy-loaded (react-router's `lazy`) so their libraries stay out of the main chunk:

```tsx
{
  path: 'spike/scan',
  lazy: async () => ({ Component: (await import('../pages/spike/ScanSpikePage')).ScanSpikePage }),
},
```

- [ ] **Step 16: Run all checks**

Run: `npm run lint && npm run typecheck && npm test`
Expected: all pass. If `typecheck` complains that `zxing-wasm/reader/zxing_reader.wasm?url` has no type, check `tsconfig.app.json` has `"types": ["vite/client"]` (the template sets it).

- [ ] **Step 17: Try it on desktop.** `npm run dev`, open `/spike/scan`, allow the webcam, and hold up any CD barcode. The detected code should show.

- [ ] **Step 18: Commit**

```bash
git add -A
git commit -m "feat(spike): barcode validation, native/zxing decoder and scanner page"
```

**As built / deviations (review fixes, see the repo for the final code):**
- `decode()` returns `{ text, format }[]` (format is the decoder's own name, e.g. `upc_e` or `UPC-E`), and the scanner normalises each read with `normalizeDetected(text, format)`, not `normalizeBarcode`.
- Full UPC-E support: the decoders also look for UPC-E; `expandUpcE` expands an 8-digit UPC-E (number system 0 or 1) to UPC-A and checks its check digit. `normalizeDetected` also accepts a UPC-E read that is already expanded (12/13 digits, validated by `normalizeBarcode`) and a bare 6-digit body (number system 0, check digit computed). An invalid 8-digit UPC-E is never reinterpreted as EAN-8.
- Scanner lifecycle: each scan tick has its own try/catch; the camera stream is stopped if start-up fails; after every `await` the effect re-checks cancellation; a `mountedRef` guards state updates after unmount; the decoder is created once and cached; `ImageBitmap`s are closed after use. `BarcodeScanner.lifecycle.test.tsx` covers these.

---

### Task 5: Cover image preparation (spike)

**Files:**
- Create: `src/features/photos/prepareImage.ts`, `src/features/photos/prepareImage.test.ts`, `src/pages/spike/PhotoSpikePage.tsx`
- Modify: `src/app/routes.tsx`

**Interfaces:**
- Produces: `COVER_MAX_PX = 1600`; `MAX_INPUT_BYTES = 25 * 1024 * 1024`; `validateImageInput(file: File): { ok: true } | { ok: false; reason: string }`; `isHeicHeader(bytes: Uint8Array): boolean`; `hasExif(bytes: Uint8Array): boolean`; `prepareCoverImage(file: File, deps?: PrepareDeps): Promise<File>` (returns `cover.jpg`, `image/jpeg`); `type PrepareDeps = { heicToJpeg(file: Blob): Promise<Blob>; compress(file: File, options: CompressOptions): Promise<Blob> }`.

- [ ] **Step 1: Write the failing test `src/features/photos/prepareImage.test.ts`**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressionLibUrl, COVER_MAX_PX, hasExif, isHeicHeader, prepareCoverImage, validateImageInput } from './prepareImage'
import type { PrepareDeps } from './prepareImage'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function heicHeader(brand = 'heic'): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii(brand), 0, 0, 0, 0])
}

function jpegWithExif(): Uint8Array<ArrayBuffer> {
  // SOI, APP1 (length 8 = 2 length bytes + "Exif\0\0"), SOS
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, ...ascii('Exif'), 0, 0, 0xff, 0xda, 0, 2])
}

function jpegWithoutExif(): Uint8Array<ArrayBuffer> {
  // SOI, APP0 JFIF (length 7 = 2 length bytes + "JFIF\0"), SOS
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x07, ...ascii('JFIF'), 0, 0xff, 0xda, 0, 2])
}

describe('validateImageInput', () => {
  it('accepts JPEG, PNG, WebP and HEIC', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']) {
      expect(validateImageInput(new File(['x'], 'a', { type }))).toEqual({ ok: true })
    }
  })
  it('accepts a .heic file with an empty MIME type (some iOS pickers)', () => {
    expect(validateImageInput(new File(['x'], 'IMG_0001.HEIC', { type: '' }))).toEqual({ ok: true })
  })
  it('rejects PDFs', () => {
    expect(validateImageInput(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toMatchObject({ ok: false })
  })
  it('rejects files over 25 MB', () => {
    const big = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' })
    expect(validateImageInput(big)).toEqual({ ok: false, reason: 'That photo is over 25 MB. Choose a smaller one.' })
  })
})

describe('isHeicHeader', () => {
  it('detects HEIC brands', () => {
    expect(isHeicHeader(heicHeader('heic'))).toBe(true)
    expect(isHeicHeader(heicHeader('mif1'))).toBe(true)
  })
  it('rejects JPEG bytes and short input', () => {
    expect(isHeicHeader(jpegWithExif())).toBe(false)
    expect(isHeicHeader(new Uint8Array([1, 2, 3]))).toBe(false)
  })
})

describe('hasExif', () => {
  it('finds an APP1 Exif segment', () => {
    expect(hasExif(jpegWithExif())).toBe(true)
  })
  it('returns false for JPEG without Exif and for non-JPEG', () => {
    expect(hasExif(jpegWithoutExif())).toBe(false)
    expect(hasExif(heicHeader())).toBe(false)
  })
})

describe('prepareCoverImage', () => {
  function fakeDeps(): PrepareDeps {
    return {
      heicToJpeg: vi.fn(async () => new Blob(['converted'], { type: 'image/jpeg' })),
      compress: vi.fn(async () => new Blob(['small'], { type: 'image/jpeg' })),
    }
  }

  it('compresses a JPEG with the cover settings and returns cover.jpg', async () => {
    const deps = fakeDeps()
    const out = await prepareCoverImage(new File([jpegWithExif()], 'x.jpg', { type: 'image/jpeg' }), deps)
    expect(deps.heicToJpeg).not.toHaveBeenCalled()
    expect(deps.compress).toHaveBeenCalledWith(expect.any(File), {
      maxWidthOrHeight: COVER_MAX_PX,
      maxSizeMB: 0.4,
      initialQuality: 0.82,
      fileType: 'image/jpeg',
      useWebWorker: true,
      preserveExif: false,
      libURL: expect.any(String),
    })
    expect(out.name).toBe('cover.jpg')
    expect(out.type).toBe('image/jpeg')
  })

  it('loads the compression worker script from our own bundle, never a CDN', async () => {
    const deps = fakeDeps()
    await prepareCoverImage(new File([jpegWithExif()], 'x.jpg', { type: 'image/jpeg' }), deps)
    const options = vi.mocked(deps.compress).mock.calls[0][1]
    expect(options.libURL).toBe(compressionLibUrl())
    expect(options.libURL).toMatch(/browser-image-compression/)
    expect(options.libURL).not.toMatch(/jsdelivr|unpkg|cdn/i)
    // Absolute and same-origin: importScripts() inside the library's blob: worker cannot resolve a relative path.
    expect(new URL(options.libURL).origin).toBe(window.location.origin)
  })

  it('converts HEIC (detected by bytes, even with empty MIME) before compressing', async () => {
    const deps = fakeDeps()
    await prepareCoverImage(new File([heicHeader()], 'IMG.HEIC', { type: '' }), deps)
    expect(deps.heicToJpeg).toHaveBeenCalledOnce()
    expect(deps.compress).toHaveBeenCalledOnce()
  })

  it('throws the validation reason for unsupported files', async () => {
    await expect(
      prepareCoverImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }), fakeDeps()),
    ).rejects.toThrow(/JPEG, PNG, WebP or HEIC/)
  })
})

describe('module import', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not touch the DOM until a cover is prepared (libURL is resolved lazily)', async () => {
    vi.resetModules()
    vi.stubGlobal('document', undefined)
    await expect(import('./prepareImage')).resolves.toHaveProperty('prepareCoverImage')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/features/photos/prepareImage.test.ts`
Expected: FAIL: cannot resolve `./prepareImage`.

- [ ] **Step 3: Create `src/features/photos/prepareImage.ts`**

```ts
// Self-hosted copy of the library's UMD build. With useWebWorker the library importScripts()
// this inside its blob: worker; without libURL it would fetch it from cdn.jsdelivr.net.
import compressionLibAsset from 'browser-image-compression/dist/browser-image-compression.js?url'

/**
 * Absolute URL of the bundled worker script. Absolute because a blob: worker cannot resolve a
 * root-relative URL; computed on use so importing this module never touches the DOM.
 */
export function compressionLibUrl(): string {
  return new URL(compressionLibAsset, document.baseURI).href
}

export const COVER_MAX_PX = 1600
export const MAX_INPUT_BYTES = 25 * 1024 * 1024

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'])

export type CompressOptions = {
  maxWidthOrHeight: number
  maxSizeMB: number
  initialQuality: number
  fileType: 'image/jpeg'
  useWebWorker: boolean
  preserveExif: false
  libURL: string
}

export type PrepareDeps = {
  heicToJpeg(file: Blob): Promise<Blob>
  compress(file: File, options: CompressOptions): Promise<Blob>
}

export function validateImageInput(file: File): { ok: true } | { ok: false; reason: string } {
  const typeOk = file.type ? ALLOWED_TYPES.has(file.type) : ALLOWED_EXTENSIONS.test(file.name)
  if (!typeOk) return { ok: false, reason: 'Please choose a JPEG, PNG, WebP or HEIC photo.' }
  if (file.size > MAX_INPUT_BYTES) return { ok: false, reason: 'That photo is over 25 MB. Choose a smaller one.' }
  return { ok: true }
}

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end))
}

/** ISO-BMFF: bytes 4–8 are "ftyp", bytes 8–12 the major brand. */
export function isHeicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  return asciiAt(bytes, 4, 8) === 'ftyp' && HEIC_BRANDS.has(asciiAt(bytes, 8, 12))
}

/** Walks JPEG segments until Start-of-Scan, looking for an APP1 "Exif" segment. */
export function hasExif(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false
  let i = 2
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return false
    const marker = bytes[i + 1]
    if (marker === 0xda) return false
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (marker === 0xe1 && asciiAt(bytes, i + 4, i + 8) === 'Exif') return true
    i += 2 + length
  }
  return false
}

const defaultDeps: PrepareDeps = {
  async heicToJpeg(file) {
    const { default: heic2any } = await import('heic2any')
    const result = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
    return Array.isArray(result) ? result[0] : result
  },
  async compress(file, options) {
    const { default: imageCompression } = await import('browser-image-compression')
    return imageCompression(file, options)
  },
}

/**
 * HEIC→JPEG if needed, then resize to ≤1600 px and re-encode as JPEG (fixes rotation,
 * drops EXIF/GPS). Always returns a File named cover.jpg.
 */
export async function prepareCoverImage(file: File, deps: PrepareDeps = defaultDeps): Promise<File> {
  const check = validateImageInput(file)
  if (!check.ok) throw new Error(check.reason)

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const heic = file.type === 'image/heic' || file.type === 'image/heif' || isHeicHeader(head)
  const source: Blob = heic ? await deps.heicToJpeg(file) : file

  const compressed = await deps.compress(new File([source], 'cover.jpg', { type: source.type || 'image/jpeg' }), {
    maxWidthOrHeight: COVER_MAX_PX,
    maxSizeMB: 0.4,
    initialQuality: 0.82,
    fileType: 'image/jpeg',
    useWebWorker: true,
    preserveExif: false,
    libURL: compressionLibUrl(),
  })
  return new File([compressed], 'cover.jpg', { type: 'image/jpeg' })
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run src/features/photos/prepareImage.test.ts`
Expected: PASS, 13 tests.

With `useWebWorker: true`, browser-image-compression runs in a `blob:` worker that `importScripts()` its own UMD build, by default from `cdn.jsdelivr.net`. That would break "no third-party requests", so `libURL` points at the copy Vite bundles (`?url` import), made absolute because a `blob:` worker can't resolve a root-relative URL. `compressionLibUrl()` resolves it when a cover is prepared, not at import, so importing the module never touches `document`. After `npm run build`, `dist/assets/` holds a `browser-image-compression-*.js` asset; the jsdelivr string left in the library code is only its unused default.

- [ ] **Step 5: Create `src/pages/spike/PhotoSpikePage.tsx`** (shows before/after so EXIF removal and rotation can be checked on real phones)

```tsx
import { useEffect, useState } from 'react'
import { hasExif, prepareCoverImage } from '../../features/photos/prepareImage'

type Report = {
  inName: string
  inType: string
  inKb: number
  inExif: boolean
  outKb: number
  outExif: boolean
  outWidth: number
  outHeight: number
  ms: number
  url: string
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

export function PhotoSpikePage() {
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(
    () => () => {
      if (report) URL.revokeObjectURL(report.url)
    },
    [report],
  )

  async function onFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      const started = performance.now()
      const out = await prepareCoverImage(file)
      const ms = Math.round(performance.now() - started)
      const bitmap = await createImageBitmap(out)
      setReport({
        inName: file.name,
        inType: file.type || '(empty)',
        inKb: Math.round(file.size / 1024),
        inExif: hasExif(await bytesOf(file)),
        outKb: Math.round(out.size / 1024),
        outExif: hasExif(await bytesOf(out)),
        outWidth: bitmap.width,
        outHeight: bitmap.height,
        ms,
        url: URL.createObjectURL(out),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: cover photo preparation</h1>
      <label className="block">
        <span className="font-display">Choose or take a photo</span>
        <input
          className="mt-1 block"
          type="file"
          accept="image/*,.heic,.heif"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </label>
      {busy && <p aria-live="polite">Preparing…</p>}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      {report && (
        <div className="grid gap-4 md:grid-cols-2">
          <dl className="grid grid-cols-2 gap-x-3 rounded border-2 border-ink bg-paper-dark p-3">
            <dt>Input</dt>
            <dd>
              {report.inName} ({report.inType}), {report.inKb} KB
            </dd>
            <dt>Input had EXIF</dt>
            <dd>{report.inExif ? 'yes' : 'no / not JPEG'}</dd>
            <dt>Output</dt>
            <dd>
              {report.outWidth}×{report.outHeight}, {report.outKb} KB
            </dd>
            <dt>Output has EXIF</dt>
            <dd>{report.outExif ? 'YES (bug!)' : 'no'}</dd>
            <dt>Time</dt>
            <dd>{report.ms} ms</dd>
          </dl>
          <img src={report.url} alt="Prepared cover preview" className="max-h-96 rounded border-2 border-ink" />
        </div>
      )}
    </section>
  )
}
```

- [ ] **Step 6: Add the route** in `src/app/routes.tsx`, lazy like the scan page: `{ path: 'spike/photo', lazy: async () => ({ Component: (await import('../pages/spike/PhotoSpikePage')).PhotoSpikePage }) },` before `'*'`.

- [ ] **Step 7: Run all checks**

Run: `npm run lint && npm run typecheck && npm test`
Expected: all pass. If `typecheck` reports heic2any has no types, create `src/types/heic2any.d.ts`:

```ts
declare module 'heic2any' {
  export default function heic2any(options: {
    blob: Blob
    toType?: string
    quality?: number
    multiple?: boolean
  }): Promise<Blob | Blob[]>
}
```

- [ ] **Step 8: Try it on desktop**: open `/spike/photo`, pick a large phone JPEG. The output should be ≤ 1600 px, roughly 300 KB, with "Output has EXIF: no".

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat(spike): cover image preparation (HEIC, resize, EXIF strip) and test page"
```

---

### Task 6: MusicBrainz lookup (shared parser, Edge Function, client, spike page)

**Files:**
- Create: `supabase/functions/_shared/musicbrainz.ts`, `supabase/functions/_shared/musicbrainz.test.ts`, `supabase/functions/_shared/throttle.ts`, `supabase/functions/_shared/throttle.test.ts`, `supabase/functions/musicbrainz-lookup/handler.ts`, `supabase/functions/musicbrainz-lookup/handler.test.ts`, `supabase/functions/musicbrainz-lookup/index.ts`, `supabase/functions/README.md`, `src/features/lookup/lookup.ts`, `src/features/lookup/lookup.test.ts`, `src/pages/spike/LookupSpikePage.tsx`
- Modify: `src/app/routes.tsx`, `vitest.config.ts`, `tsconfig.app.json`, `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `normalizeBarcode`, `barcodeSearchVariants` from `_shared/barcode.ts`; `supabase` from `src/lib/supabase.ts`.
- Produces (`_shared/musicbrainz.ts`):
  - `MB_BASE`, `MB_USER_AGENT`
  - `type ItemFormat = 'vinyl_12' | 'vinyl_10' | 'vinyl_7' | 'vinyl' | 'cd' | 'sacd' | 'cassette' | 'minidisc' | 'eight_track' | 'bluray_audio' | 'other'`
  - `type LookupRequest = { kind: 'barcode'; barcode: string } | { kind: 'text'; artist: string; title: string }`
  - `parseLookupRequest(body: unknown): { ok: true; value: LookupRequest } | { ok: false; error: string }`
  - `buildSearchUrl(req: LookupRequest): string`
  - `mapFormat(mbFormat: string | null | undefined): ItemFormat`
  - `summarizeMedia(media: Array<{ format?: string | null }>): string`
  - `mapSearchResponse(json: unknown): ReleaseCandidate[]`
  - `interface ReleaseCandidate { mbid: string; title: string; artistCredit: string; artists: Array<{ mbid: string; name: string; sortName: string }>; year: number | null; country: string | null; label: string | null; catalogNumber: string | null; barcode: string | null; format: ItemFormat; formatQty: number; formatSummary: string; releaseType: string | null; coverUrl: string; score: number }`
- Produces (`_shared/throttle.ts`): `createThrottle(minIntervalMs, deps?): () => Promise<void>` (slots reserved synchronously, so concurrent callers queue).
- Produces (`musicbrainz-lookup/handler.ts`): `interface LookupHandlerDeps { fetch: typeof fetch; throttle(): Promise<void> }`; `createLookupHandler(deps): (req: Request) => Promise<Response>`.
- Produces (`src/features/lookup/lookup.ts`): `type LookupInput = { barcode: string } | { artist?: string; title?: string }`; `lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]>` (throws `Error` with a user-readable message: the function's `{ error }` for 4xx and 503, otherwise a generic one).

- [ ] **Step 1: Write the failing test `supabase/functions/_shared/musicbrainz.test.ts`**

```ts
import { describe, expect, it } from 'vitest'
import { buildSearchUrl, mapFormat, mapSearchResponse, parseLookupRequest, summarizeMedia } from './musicbrainz.ts'

const SAMPLE = {
  releases: [
    {
      id: 'f2a9d4f8-0000-4000-8000-000000000001',
      score: 100,
      title: 'Rumours',
      date: '1977-02-04',
      country: 'US',
      barcode: '075992731317',
      'artist-credit': [
        { name: 'Fleetwood Mac', joinphrase: '', artist: { id: 'a-1', name: 'Fleetwood Mac', 'sort-name': 'Fleetwood Mac' } },
      ],
      'label-info': [{ 'catalog-number': 'BSK 3010', label: { name: 'Warner Bros. Records' } }],
      media: [{ format: '12" Vinyl' }],
      'release-group': { 'primary-type': 'Album' },
    },
    {
      id: 'f2a9d4f8-0000-4000-8000-000000000002',
      score: 80,
      title: 'Collab',
      date: '2001',
      'artist-credit': [
        { name: 'The Beatles', joinphrase: ' & ', artist: { id: 'a-2', name: 'The Beatles', 'sort-name': 'Beatles, The' } },
        { name: 'Björk', joinphrase: '', artist: { id: 'a-3', name: 'Björk', 'sort-name': 'Björk' } },
      ],
      media: [{ format: 'CD' }, { format: 'CD' }, { format: 'DVD-Video' }],
    },
  ],
}

describe('parseLookupRequest', () => {
  it('accepts a valid barcode and normalises it', () => {
    expect(parseLookupRequest({ barcode: '0 36000 29145 2' })).toEqual({
      ok: true,
      value: { kind: 'barcode', barcode: '036000291452' },
    })
  })
  it('rejects an invalid barcode', () => {
    expect(parseLookupRequest({ barcode: '123' })).toEqual({ ok: false, error: 'Invalid barcode' })
  })
  it('accepts artist and/or title, trimmed', () => {
    expect(parseLookupRequest({ artist: '  Björk ', title: '' })).toEqual({
      ok: true,
      value: { kind: 'text', artist: 'Björk', title: '' },
    })
  })
  it('rejects an empty request, non-objects and over-long text', () => {
    expect(parseLookupRequest({})).toMatchObject({ ok: false })
    expect(parseLookupRequest(null)).toMatchObject({ ok: false })
    expect(parseLookupRequest({ title: 'x'.repeat(201) })).toMatchObject({ ok: false })
  })
})

describe('buildSearchUrl', () => {
  it('searches all barcode variants', () => {
    const url = new URL(buildSearchUrl({ kind: 'barcode', barcode: '036000291452' }))
    expect(url.origin + url.pathname).toBe('https://musicbrainz.org/ws/2/release')
    expect(url.searchParams.get('query')).toBe('barcode:(036000291452 OR 0036000291452)')
    expect(url.searchParams.get('fmt')).toBe('json')
    expect(url.searchParams.get('limit')).toBe('15')
  })
  it('builds a quoted artist/title query and escapes quotes', () => {
    const url = new URL(buildSearchUrl({ kind: 'text', artist: "Guns N' Roses", title: 'Say "Hi"' }))
    expect(url.searchParams.get('query')).toBe('artist:"Guns N\' Roses" AND release:"Say \\"Hi\\""')
  })
  it('omits empty parts', () => {
    const url = new URL(buildSearchUrl({ kind: 'text', artist: '', title: 'Rumours' }))
    expect(url.searchParams.get('query')).toBe('release:"Rumours"')
  })
})

describe('mapFormat', () => {
  it.each([
    ['12" Vinyl', 'vinyl_12'],
    ['10" Vinyl', 'vinyl_10'],
    ['7" Vinyl', 'vinyl_7'],
    ['Vinyl', 'vinyl'],
    ['CD', 'cd'],
    ['Enhanced CD', 'cd'],
    ['Hybrid SACD', 'sacd'],
    ['SACD', 'sacd'],
    ['Cassette', 'cassette'],
    ['MiniDisc', 'minidisc'],
    ['8-Track Cartridge', 'eight_track'],
    ['Blu-ray', 'bluray_audio'],
    ['Digital Media', 'other'],
    [undefined, 'other'],
  ])('%s → %s', (mb, ours) => {
    expect(mapFormat(mb)).toBe(ours)
  })
})

describe('summarizeMedia', () => {
  it('counts repeated formats in order', () => {
    expect(summarizeMedia([{ format: '12" Vinyl' }, { format: '12" Vinyl' }])).toBe('2×12" Vinyl')
    expect(summarizeMedia([{ format: 'CD' }, { format: 'CD' }, { format: 'DVD-Video' }])).toBe('2×CD + DVD-Video')
    expect(summarizeMedia([{ format: null }])).toBe('Unknown format')
    expect(summarizeMedia([])).toBe('Unknown format')
  })
})

describe('mapSearchResponse', () => {
  const [rumours, collab] = mapSearchResponse(SAMPLE)

  it('maps the main fields', () => {
    expect(rumours).toEqual({
      mbid: 'f2a9d4f8-0000-4000-8000-000000000001',
      title: 'Rumours',
      artistCredit: 'Fleetwood Mac',
      artists: [{ mbid: 'a-1', name: 'Fleetwood Mac', sortName: 'Fleetwood Mac' }],
      year: 1977,
      country: 'US',
      label: 'Warner Bros. Records',
      catalogNumber: 'BSK 3010',
      barcode: '075992731317',
      format: 'vinyl_12',
      formatQty: 1,
      formatSummary: '12" Vinyl',
      releaseType: 'Album',
      coverUrl: 'https://coverartarchive.org/release/f2a9d4f8-0000-4000-8000-000000000001/front-250',
      score: 100,
    })
  })

  it('joins multi-artist credits and keeps sort names', () => {
    expect(collab.artistCredit).toBe('The Beatles & Björk')
    expect(collab.artists.map((a) => a.sortName)).toEqual(['Beatles, The', 'Björk'])
  })

  it('handles missing optional fields', () => {
    expect(collab).toMatchObject({
      year: 2001,
      country: null,
      label: null,
      catalogNumber: null,
      barcode: null,
      format: 'cd',
      formatQty: 3,
      formatSummary: '2×CD + DVD-Video',
      releaseType: null,
    })
  })

  it('returns [] for unexpected payloads', () => {
    expect(mapSearchResponse(null)).toEqual([])
    expect(mapSearchResponse({ releases: 'nope' })).toEqual([])
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run supabase/functions/_shared/musicbrainz.test.ts`
Expected: FAIL: cannot resolve `./musicbrainz.ts`.

- [ ] **Step 3: Create `supabase/functions/_shared/musicbrainz.ts`**

```ts
import { barcodeSearchVariants, normalizeBarcode } from './barcode.ts'

export const MB_BASE = 'https://musicbrainz.org/ws/2'
export const MB_USER_AGENT =
  'MusicCollectionTracker/0.1 ( https://github.com/chuanseng-ng/music-collection-tracker )'
const MAX_TEXT = 200

export type ItemFormat =
  | 'vinyl_12'
  | 'vinyl_10'
  | 'vinyl_7'
  | 'vinyl'
  | 'cd'
  | 'sacd'
  | 'cassette'
  | 'minidisc'
  | 'eight_track'
  | 'bluray_audio'
  | 'other'

export type LookupRequest =
  | { kind: 'barcode'; barcode: string }
  | { kind: 'text'; artist: string; title: string }

export interface ReleaseCandidate {
  mbid: string
  title: string
  artistCredit: string
  artists: Array<{ mbid: string; name: string; sortName: string }>
  year: number | null
  country: string | null
  label: string | null
  catalogNumber: string | null
  barcode: string | null
  format: ItemFormat
  formatQty: number
  formatSummary: string
  releaseType: string | null
  coverUrl: string
  score: number
}

interface MbArtistCredit {
  name: string
  joinphrase?: string
  artist: { id: string; name: string; 'sort-name'?: string }
}
interface MbRelease {
  id: string
  title: string
  score?: number
  date?: string
  country?: string | null
  barcode?: string | null
  'artist-credit'?: MbArtistCredit[]
  'label-info'?: Array<{ 'catalog-number'?: string | null; label?: { name: string } | null }>
  media?: Array<{ format?: string | null }>
  'release-group'?: { 'primary-type'?: string | null }
}

export function parseLookupRequest(
  body: unknown,
): { ok: true; value: LookupRequest } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'Expected a JSON object' }
  const b = body as Record<string, unknown>
  if (typeof b.barcode === 'string') {
    const hit = normalizeBarcode(b.barcode)
    return hit ? { ok: true, value: { kind: 'barcode', barcode: hit.code } } : { ok: false, error: 'Invalid barcode' }
  }
  const artist = typeof b.artist === 'string' ? b.artist.trim() : ''
  const title = typeof b.title === 'string' ? b.title.trim() : ''
  if (!artist && !title) return { ok: false, error: 'Provide a barcode, or an artist and/or title' }
  if (artist.length > MAX_TEXT || title.length > MAX_TEXT) return { ok: false, error: 'Search text is too long' }
  return { ok: true, value: { kind: 'text', artist, title } }
}

function quote(text: string): string {
  return `"${text.replace(/[\\"]/g, '\\$&')}"`
}

export function buildSearchUrl(req: LookupRequest): string {
  const query =
    req.kind === 'barcode'
      ? `barcode:(${barcodeSearchVariants(req.barcode).join(' OR ')})`
      : [req.artist && `artist:${quote(req.artist)}`, req.title && `release:${quote(req.title)}`]
          .filter(Boolean)
          .join(' AND ')
  const params = new URLSearchParams({ query, fmt: 'json', limit: '15' })
  return `${MB_BASE}/release?${params.toString()}`
}

export function mapFormat(mbFormat: string | null | undefined): ItemFormat {
  if (!mbFormat) return 'other'
  const f = mbFormat.toLowerCase()
  if (f.includes('12"')) return 'vinyl_12'
  if (f.includes('10"')) return 'vinyl_10'
  if (f.includes('7"')) return 'vinyl_7'
  if (f.includes('vinyl')) return 'vinyl'
  if (f.includes('sacd')) return 'sacd'
  if (/\bcd\b/.test(f)) return 'cd'
  if (f.includes('cassette')) return 'cassette'
  if (f.includes('minidisc')) return 'minidisc'
  if (f.includes('8-track')) return 'eight_track'
  if (f.includes('blu-ray')) return 'bluray_audio'
  return 'other'
}

export function summarizeMedia(media: Array<{ format?: string | null }>): string {
  if (media.length === 0) return 'Unknown format'
  const counts = new Map<string, number>()
  for (const m of media) {
    const name = m.format ?? 'Unknown format'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${n}×${name}` : name)).join(' + ')
}

function parseYear(date: string | undefined): number | null {
  const year = date ? Number.parseInt(date.slice(0, 4), 10) : Number.NaN
  return Number.isFinite(year) ? year : null
}

function mapRelease(r: MbRelease): ReleaseCandidate {
  const credits = r['artist-credit'] ?? []
  const media = r.media ?? []
  const labelInfo = r['label-info']?.[0]
  return {
    mbid: r.id,
    title: r.title,
    artistCredit: credits.map((c) => c.name + (c.joinphrase ?? '')).join(''),
    artists: credits.map((c) => ({
      mbid: c.artist.id,
      name: c.artist.name,
      sortName: c.artist['sort-name'] ?? c.artist.name,
    })),
    year: parseYear(r.date),
    country: r.country ?? null,
    label: labelInfo?.label?.name ?? null,
    catalogNumber: labelInfo?.['catalog-number'] ?? null,
    barcode: r.barcode ? r.barcode : null,
    format: mapFormat(media[0]?.format),
    formatQty: Math.max(media.length, 1),
    formatSummary: summarizeMedia(media),
    releaseType: r['release-group']?.['primary-type'] ?? null,
    coverUrl: `https://coverartarchive.org/release/${r.id}/front-250`,
    score: r.score ?? 0,
  }
}

export function mapSearchResponse(json: unknown): ReleaseCandidate[] {
  if (typeof json !== 'object' || json === null) return []
  const releases = (json as { releases?: unknown }).releases
  if (!Array.isArray(releases)) return []
  return (releases as MbRelease[]).map(mapRelease)
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run supabase/functions/_shared/musicbrainz.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Create the Edge Function.** The request logic lives in a runtime-neutral `handler.ts` (dependencies injected, so Vitest can test it); `index.ts` only wires it to `Deno.serve`. The throttle is its own module, `_shared/throttle.ts` (tested in `throttle.test.ts`), which reserves each slot synchronously so concurrent requests queue ≥1.1 s apart within an isolate. Every MusicBrainz request has a 10 s timeout, a non-JSON reply becomes 502, and anything unexpected becomes a 500 JSON reply that still carries the CORS headers.

`supabase/functions/musicbrainz-lookup/handler.ts`:

```ts
import { buildSearchUrl, mapSearchResponse, MB_USER_AGENT, parseLookupRequest } from '../_shared/musicbrainz.ts'

// Runtime-neutral (no Deno globals) so it can be unit-tested under Vitest; index.ts wires it to Deno.serve.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

export interface LookupHandlerDeps {
  fetch: typeof fetch
  /** Resolves when the next MusicBrainz call may go out (≥1.1 s apart). */
  throttle(): Promise<void>
}

async function lookup(req: Request, deps: LookupHandlerDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const parsed = parseLookupRequest(body)
  if (!parsed.ok) return json({ error: parsed.error }, 400)

  await deps.throttle()
  let res: Response
  try {
    res = await deps.fetch(buildSearchUrl(parsed.value), {
      headers: { 'User-Agent': MB_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    return json({ error: "Couldn't reach MusicBrainz. Try again, or enter the details manually." }, 502)
  }
  if (res.status === 503) return json({ error: 'MusicBrainz is busy. Try again in a moment.' }, 503)
  if (!res.ok) return json({ error: `MusicBrainz error ${res.status}` }, 502)

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    return json({ error: 'MusicBrainz returned an unexpected response.' }, 502)
  }
  return json({ candidates: mapSearchResponse(payload) })
}

export function createLookupHandler(deps: LookupHandlerDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await lookup(req, deps)
    } catch (error) {
      // Without this the runtime answers 500 with no CORS headers, which the browser reports as a network error.
      console.error('musicbrainz-lookup failed', error)
      return json({ error: 'Something went wrong looking that up.' }, 500)
    }
  }
}
```

`supabase/functions/musicbrainz-lookup/index.ts`:

```ts
import { createThrottle } from '../_shared/throttle.ts'
import { createLookupHandler } from './handler.ts'

// Per-isolate throttle (≥1.1 s between calls). Phase 1 replaces this with a
// database-backed throttle that holds across isolates, plus a release cache.
const throttle = createThrottle(1100)

// fetch is wrapped so it is never called with `deps` as its receiver.
Deno.serve(createLookupHandler({ fetch: (input, init) => fetch(input, init), throttle }))
```

`supabase/functions/_shared/throttle.ts`:

```ts
export interface ThrottleDeps {
  now(): number
  sleep(ms: number): Promise<void>
}

const realDeps: ThrottleDeps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Returns a function that resolves once the caller's slot (≥ minIntervalMs after the previous one) arrives. */
export function createThrottle(minIntervalMs: number, deps: ThrottleDeps = realDeps): () => Promise<void> {
  let last = Number.NEGATIVE_INFINITY
  return async () => {
    // Reserve the slot synchronously so concurrent callers queue behind each other.
    const slot = Math.max(deps.now(), last + minIntervalMs)
    last = slot
    await deps.sleep(slot - deps.now())
  }
}
```

Add `handler.test.ts` next to the handler (it fakes `fetch` and `throttle`: preflight, 405, 400, User-Agent and timeout signal, 502/503/bad JSON, and the 500 with CORS headers). Add `'supabase/functions/*/handler.test.ts'` to `vitest.config.ts` `include`, and `"supabase/functions/*/handler*.ts"` to `tsconfig.app.json` `include`. `index.ts` uses Deno globals, so it stays out of the browser typecheck; CI checks it with Deno instead. Add this job to `.github/workflows/ci.yml`:

```yaml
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

Imports between function files are relative and keep the `.ts` extension, so they resolve under both Deno and Vite. `supabase/functions/README.md` records the `_shared` (runtime-neutral) vs `_deno` (Deno-only) rule.

- [ ] **Step 6: Write the failing client test `src/features/lookup/lookup.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke } } }))

const { lookupReleases } = await import('./lookup')

describe('lookupReleases', () => {
  beforeEach(() => invoke.mockReset())

  it('calls the musicbrainz-lookup function with the input as body', async () => {
    invoke.mockResolvedValue({ data: { candidates: [{ mbid: 'x' }] }, error: null })
    await expect(lookupReleases({ barcode: '036000291452' })).resolves.toEqual([{ mbid: 'x' }])
    expect(invoke).toHaveBeenCalledWith('musicbrainz-lookup', { body: { barcode: '036000291452' } })
  })

  it('returns [] when the function returns no candidates', async () => {
    invoke.mockResolvedValue({ data: {}, error: null })
    await expect(lookupReleases({ title: 'x' })).resolves.toEqual([])
  })

  it('throws a readable error when the function fails', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('FunctionsHttpError') })
    await expect(lookupReleases({ title: 'x' })).rejects.toThrow(
      'Lookup failed. Check your connection, or enter the details manually.',
    )
  })

  it('surfaces the server message on a 400 response', async () => {
    const context = new Response(JSON.stringify({ error: 'Invalid barcode' }), { status: 400 })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('FunctionsHttpError'), { context }) })
    await expect(lookupReleases({ barcode: '123' })).rejects.toThrow('Invalid barcode')
  })

  it.each([
    [503, 'MusicBrainz is busy. Try again in a moment.'],
    [405, 'Method not allowed'],
    [429, 'Too many lookups'],
  ])('surfaces the server message on a %i response', async (status, message) => {
    const context = new Response(JSON.stringify({ error: message }), { status })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('FunctionsHttpError'), { context }) })
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(message)
  })

  it.each([500, 502])('uses the generic message on a %i response', async (status) => {
    const context = new Response(JSON.stringify({ error: 'MusicBrainz error 500' }), { status })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('FunctionsHttpError'), { context }) })
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(
      'Lookup failed. Check your connection, or enter the details manually.',
    )
  })
})
```

- [ ] **Step 7: Run it to verify it fails**

Run: `npx vitest run src/features/lookup/lookup.test.ts`
Expected: FAIL: cannot resolve `./lookup`.

- [ ] **Step 8: Create `src/features/lookup/lookup.ts`**

```ts
import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { supabase } from '../../lib/supabase'

export type LookupInput = { barcode: string } | { artist?: string; title?: string }

// The Edge Function's `{ error }` is user-facing for client errors (4xx) and "busy" (503).
// Other failures (500, 502…) fall back to the generic message.
function hasUserFacingMessage(status: number): boolean {
  return (status >= 400 && status < 500) || status === 503
}

// supabase-js puts the failed Response on `error.context` for non-2xx replies.
async function serverMessage(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context
  if (!(context instanceof Response) || !hasUserFacingMessage(context.status)) return null
  try {
    const body: unknown = await context.json()
    const message = (body as { error?: unknown } | null)?.error
    return typeof message === 'string' && message ? message : null
  } catch {
    return null
  }
}

export async function lookupReleases(input: LookupInput): Promise<ReleaseCandidate[]> {
  const { data, error } = await supabase.functions.invoke<{ candidates?: ReleaseCandidate[] }>(
    'musicbrainz-lookup',
    { body: input },
  )
  if (error) {
    throw new Error(
      (await serverMessage(error)) ?? 'Lookup failed. Check your connection, or enter the details manually.',
    )
  }
  return data?.candidates ?? []
}
```

- [ ] **Step 9: Run the test**

Run: `npx vitest run src/features/lookup/lookup.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 10: Create `src/pages/spike/LookupSpikePage.tsx`**

```tsx
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { ReleaseCandidate } from '../../../supabase/functions/_shared/musicbrainz.ts'
import { lookupReleases } from '../../features/lookup/lookup'
import type { LookupInput } from '../../features/lookup/lookup'

const inputClass = 'mt-1 block rounded border-2 border-ink bg-paper px-2 py-1'
const buttonClass = 'rounded border-2 border-ink bg-teal px-3 py-1 font-display text-paper'

export function LookupSpikePage() {
  const [barcode, setBarcode] = useState('')
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [results, setResults] = useState<ReleaseCandidate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(input: LookupInput) {
    setBusy(true)
    setError(null)
    try {
      setResults(await lookupReleases(input))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  function byBarcode(e: FormEvent) {
    e.preventDefault()
    void run({ barcode })
  }

  function byText(e: FormEvent) {
    e.preventDefault()
    void run({ artist, title })
  }

  return (
    <section className="space-y-4">
      <h1 className="font-display text-3xl">Spike: MusicBrainz lookup</h1>
      <form onSubmit={byBarcode} className="flex flex-wrap items-end gap-2">
        <label>
          Barcode
          <input className={inputClass} value={barcode} onChange={(e) => setBarcode(e.target.value)} />
        </label>
        <button className={buttonClass}>Look up barcode</button>
      </form>
      <form onSubmit={byText} className="flex flex-wrap items-end gap-2">
        <label>
          Artist
          <input className={inputClass} value={artist} onChange={(e) => setArtist(e.target.value)} />
        </label>
        <label>
          Title
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <button className={buttonClass}>Search</button>
      </form>
      {busy && <p aria-live="polite">Searching MusicBrainz…</p>}
      {error && (
        <p role="alert" className="text-maroon">
          {error}
        </p>
      )}
      {results && results.length === 0 && <p>No matches.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {results?.map((r) => (
          <li key={r.mbid} className="flex gap-3 rounded border-2 border-ink bg-paper-dark p-2">
            <img
              src={r.coverUrl}
              alt={`${r.title} by ${r.artistCredit}, front cover`}
              width={80}
              height={80}
              loading="lazy"
              className="h-20 w-20 bg-ink object-cover"
              onError={(e) => {
                e.currentTarget.style.visibility = 'hidden'
              }}
            />
            <div className="text-sm">
              <p className="font-display text-base">{r.title}</p>
              <p>{r.artistCredit}</p>
              <p>{[r.year, r.country, r.formatSummary].filter(Boolean).join(' · ')}</p>
              <p>{[r.label, r.catalogNumber].filter(Boolean).join(' · ')}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
```

- [ ] **Step 11: Add the route**, lazy like the others: `{ path: 'spike/lookup', lazy: async () => ({ Component: (await import('../pages/spike/LookupSpikePage')).LookupSpikePage }) },` before `'*'`. `src/app/AppShell.test.tsx` checks each spike route renders (`findByRole`) and has `lazy`, not `element`. As built, the root route also has `HydrateFallback: RouteLoading` (`src/app/RouteLoading.tsx`), so a direct load of a spike URL shows "Loading…" instead of a blank page. A test checks this.

- [ ] **Step 12: Try it locally**

```bash
npx supabase functions serve      # terminal 1
npm run dev                       # terminal 2
```
Open `/spike/lookup`. Search artist `Fleetwood Mac` and title `Rumours`, and expect several candidates with covers. Look up barcode `075992731317`. Send two searches quickly: the second should take about 1 s longer (throttle).

- [ ] **Step 13: Run all checks and commit**

```bash
npm run lint && npm run typecheck && npm test
git add -A
git commit -m "feat(spike): MusicBrainz lookup edge function, shared parser and test page"
```

---

### Task 7: Maintenance worker (keep-alive)

**Files:**
- Create: `workers/maintenance/wrangler.toml`, `workers/maintenance/tsconfig.json`, `workers/maintenance/src/index.ts`, `workers/maintenance/src/index.test.ts`
- Modify: `tsconfig.json` (as built: adds `{ "path": "./workers/maintenance/tsconfig.json" }` to `references`, so `tsc -b` type-checks the worker with its own config: ES2023 + DOM libs, no Node types, `include: ["src"]`)

**Interfaces:**
- Consumes: `public.ping()` RPC (Task 3).
- Produces: `interface MaintenanceEnv { SUPABASE_URL: string; SUPABASE_ANON_KEY: string }`; `buildPingRequest(env: MaintenanceEnv): Request`; `runMaintenance(env: MaintenanceEnv, fetcher?: typeof fetch): Promise<{ ping: 'ok' | 'failed' }>`. Phase 1 adds a trash purge to `runMaintenance`.

- [ ] **Step 1: Write the failing test `workers/maintenance/src/index.test.ts`**

```ts
import { describe, expect, it, vi } from 'vitest'
import { buildPingRequest, runMaintenance } from './index'

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_ANON_KEY: 'anon-key-123' }

describe('buildPingRequest', () => {
  it('POSTs to the ping RPC with the apikey header only', async () => {
    const req = buildPingRequest(env)
    expect(req.method).toBe('POST')
    expect(req.url).toBe('https://abc.supabase.co/rest/v1/rpc/ping')
    expect(req.headers.get('apikey')).toBe('anon-key-123')
    expect(req.headers.get('authorization')).toBeNull()
    expect(await req.text()).toBe('{}')
  })
})

describe('runMaintenance', () => {
  it('reports ok when the ping succeeds', async () => {
    const fetcher = vi.fn(async () => new Response('"ok"', { status: 200 }))
    await expect(runMaintenance(env, fetcher)).resolves.toEqual({ ping: 'ok' })
  })

  it('reports failed (and does not throw) on HTTP or network errors', async () => {
    await expect(runMaintenance(env, vi.fn(async () => new Response('', { status: 500 })))).resolves.toEqual({
      ping: 'failed',
    })
    const offline = vi.fn(async () => {
      throw new Error('offline')
    })
    await expect(runMaintenance(env, offline)).resolves.toEqual({ ping: 'failed' })
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run workers/maintenance/src/index.test.ts`
Expected: FAIL: cannot resolve `./index`.

- [ ] **Step 3: Create `workers/maintenance/src/index.ts`**

```ts
export interface MaintenanceEnv {
  SUPABASE_URL: string
  SUPABASE_ANON_KEY: string
}

// Minimal shape of the Workers runtime type we use (avoids a types dependency).
type ExecutionContextLike = { waitUntil(promise: Promise<unknown>): void }

export function buildPingRequest(env: MaintenanceEnv): Request {
  return new Request(`${env.SUPABASE_URL}/rest/v1/rpc/ping`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  })
}

export async function runMaintenance(
  env: MaintenanceEnv,
  fetcher: typeof fetch = fetch,
): Promise<{ ping: 'ok' | 'failed' }> {
  try {
    const res = await fetcher(buildPingRequest(env))
    return { ping: res.ok ? 'ok' : 'failed' }
  } catch {
    return { ping: 'failed' }
  }
}

export default {
  async scheduled(_controller: unknown, env: MaintenanceEnv, ctx: ExecutionContextLike): Promise<void> {
    ctx.waitUntil(
      runMaintenance(env).then((result) => {
        console.log(JSON.stringify({ job: 'maintenance', ...result }))
      }),
    )
  },
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run workers/maintenance/src/index.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Create `workers/maintenance/wrangler.toml`**

```toml
name = "music-collection-tracker-maintenance"
main = "src/index.ts"
compatibility_date = "2026-12-01"

[triggers]
# Daily at 03:17 UTC (11:17 SGT). Daily activity keeps the free project from pausing.
crons = ["17 3 * * *"]

[observability]
enabled = true

# SUPABASE_URL and SUPABASE_ANON_KEY are set with `wrangler secret put` (Task 8), never committed.
```

- [ ] **Step 6: Run all checks and commit**

```bash
npm run lint && npm run typecheck && npm test
git add -A
git commit -m "feat: maintenance worker with daily Supabase keep-alive ping"
```

---

### Task 8: Cloud setup, deploy and real-device spike results

This task has **steps only the repo owner can do** (accounts and secrets), marked 👤. The agent prepares the commands and the results doc, then stops and asks the owner to do the 👤 steps.

**Files:**
- Create: `docs/spikes/phase-0-results.md`

- [ ] **Step 1 👤: Create the Supabase cloud project.** Dashboard → New project → name `music-collection-tracker`, region **Southeast Asia (Singapore)**, strong DB password saved in a password manager. Then, locally:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --remote                         # CLI 3.5 targets the local DB unless --remote is given
npx supabase functions deploy musicbrainz-lookup --no-verify-jwt
```

- [ ] **Step 2 👤: Set the Supabase auth URLs.** Dashboard → Authentication → URL Configuration: Site URL `https://music-collection-tracker.pages.dev`. Redirect URLs: `https://music-collection-tracker.pages.dev/**`, `https://*.music-collection-tracker.pages.dev/**` (PR previews), `http://localhost:5173/**`.

- [ ] **Step 3 👤: Create the Cloudflare Pages project.** Dashboard → Workers & Pages → Create → Pages → Connect to Git → `chuanseng-ng/music-collection-tracker`. Build command `npm run build`, output directory `dist`. Environment variables (Production **and** Preview): `NODE_VERSION=22`, `VITE_SUPABASE_URL=<cloud URL>`, `VITE_SUPABASE_ANON_KEY=<cloud anon or publishable key>`. If the name `music-collection-tracker` is taken on pages.dev, use the name Cloudflare offers and update Step 2's URLs to match.

- [ ] **Step 4 👤: Deploy the maintenance worker**

```bash
cd workers/maintenance
npx wrangler login
npx wrangler secret put SUPABASE_URL          # paste the cloud URL
npx wrangler secret put SUPABASE_ANON_KEY     # paste the anon/publishable key
npx wrangler deploy
```
Check: Cloudflare dashboard → the worker → Settings → Triggers shows the cron. After the next run (or a manual trigger), the logs show `{"job":"maintenance","ping":"ok"}`.

- [ ] **Step 5: Create `docs/spikes/phase-0-results.md`** for the owner to fill in on real devices

```markdown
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
```

- [ ] **Step 6: Commit, push the branch and open the PR**

```bash
git add -A
git commit -m "docs: phase 0 device test results template"
git push -u origin <branch-name>
gh pr create --base main --title "Phase 0: setup and spikes" \
  --body "Implements docs/superpowers/plans/2026-12-05-phase-0-setup-and-spike.md. Device results: docs/spikes/phase-0-results.md."
```

- [ ] **Step 7 👤: Run the device tests** on the PR preview URL and fill in `docs/spikes/phase-0-results.md`. Any failure becomes a fix task in this PR, or a change to the Phase 1 plan, **before** Phase 1 starts.

**Phase 0 is done when:** CI is green; the preview deploy loads; all three spike pages work on at least one iPhone and one Android phone (or the failures and their fixes are recorded); the maintenance worker log shows `ping: ok`; and the owner has merged the PR.

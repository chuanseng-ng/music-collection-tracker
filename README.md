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
Deploys are manual: `npm ci`, then `npm run cf:deploy`. Whenever there are new migrations, run
`npm run cf:migrate:remote` first, before `npm run cf:deploy`. Pass `--config workers/api/wrangler.jsonc` to any other
`wrangler` command. Never edit the Worker's variables in the dashboard: `wrangler deploy` overwrites them from
`workers/api/wrangler.jsonc`. First-time setup: Task 4 of
[the Phase 0 Cloudflare rework plan](docs/superpowers/plans/2026-12-06-phase-0-cloudflare-rework.md).

## Licence
MIT

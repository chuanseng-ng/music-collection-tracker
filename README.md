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

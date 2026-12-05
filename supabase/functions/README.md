# Supabase Edge Functions

Each function lives in its own folder with an `index.ts` entry that calls `Deno.serve`.
CI type-checks every entry with `deno check --node-modules-dir=auto supabase/functions/*/index.ts`.
The flag matters: the root `package.json` makes Deno resolve `npm:` imports from `node_modules/`, which the CI job
doesn't install, so without it any `npm:` import fails with "Could not find … in a node_modules folder".

## Where code goes

| Folder | Runs in | Rules |
| --- | --- | --- |
| `_shared/` | Deno **and** the browser/Vitest (`tsc -b`, `src/` imports it) | Runtime-neutral only: no `npm:`/`jsr:`/URL imports, no `Deno.*`, no Node built-ins. Web-standard APIs (`fetch`, `Request`, `URL`, `AbortSignal`) are fine. |
| `_deno/` | Deno only | Deno-only helpers (e.g. a service-role Supabase client via `npm:`/`jsr:`). Never imported from `src/` or `_shared/`. |
| `<function>/handler.ts` | Deno and Vitest | The request logic, runtime-neutral, with its dependencies (fetch, throttle, DB) passed in so it can be unit-tested. |
| `<function>/index.ts` | Deno only | Thin entry: builds the real dependencies and calls `Deno.serve`. |

All imports are relative and keep their `.ts` extension, so the same files resolve under Deno and
under Vite/`tsc` (`allowImportingTsExtensions`).

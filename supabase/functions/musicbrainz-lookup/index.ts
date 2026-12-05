import { createThrottle } from '../_shared/throttle.ts'
import { createLookupHandler } from './handler.ts'

// Per-isolate throttle (≥1.1 s between calls). Phase 1 replaces this with a
// database-backed throttle that holds across isolates, plus a release cache.
const throttle = createThrottle(1100)

// fetch is wrapped so it is never called with `deps` as its receiver.
Deno.serve(createLookupHandler({ fetch: (input, init) => fetch(input, init), throttle }))

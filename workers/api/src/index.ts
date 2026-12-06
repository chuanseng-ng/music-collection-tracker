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

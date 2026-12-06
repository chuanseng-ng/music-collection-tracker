import type { LookupDeps } from '../src/lookup/handler'

/** For tests that never call /api/lookup: any MusicBrainz call fails the test. */
export const unusedLookup: LookupDeps = {
  fetch: async () => {
    throw new Error('unexpected MusicBrainz call')
  },
  throttle: async () => {},
}

import type { LookupDeps } from '../src/lookup/handler'

/**
 * For tests that never call /api/lookup. A MusicBrainz call through this makes the handler answer 502
 * (the throw is caught there, it does not escape), so a test that did reach it would fail on the
 * status it asserts. Don't rely on it: assert the status if a test might hit /api/lookup.
 */
export const unusedLookup: LookupDeps = {
  fetch: async () => {
    throw new Error('unexpected MusicBrainz call')
  },
  throttle: async () => {},
}

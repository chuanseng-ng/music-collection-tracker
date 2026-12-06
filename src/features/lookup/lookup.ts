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

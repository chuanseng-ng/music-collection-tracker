import { json } from '../http'
import { buildSearchUrl, mapSearchResponse, MB_USER_AGENT, parseLookupRequest } from '../shared/musicbrainz'

// Runtime-neutral: fetch and the throttle are passed in, so this is unit-tested without the network.

export type LookupDeps = {
  fetch: typeof fetch
  /** Resolves when the next MusicBrainz call may go out (≥1.1 s apart). */
  throttle(): Promise<void>
}

/** A refusal: `error` is a stable code, `message` is shown to the person as is. */
function refuse(status: number, error: string, message: string): Response {
  return json({ error, message }, status)
}

/**
 * GET /api/lookup?barcode=… or ?artist=…&title=… → { candidates }. Searches MusicBrainz with the
 * app's User-Agent, after the throttle, with a 10 s timeout.
 */
export async function lookupReleases(params: URLSearchParams, deps: LookupDeps): Promise<Response> {
  const parsed = parseLookupRequest(Object.fromEntries(params))
  if (!parsed.ok) return refuse(400, 'invalid_lookup', parsed.error)

  await deps.throttle()
  let res: Response
  try {
    res = await deps.fetch(buildSearchUrl(parsed.value), {
      headers: { 'User-Agent': MB_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    return refuse(502, 'musicbrainz_unreachable', "Couldn't reach MusicBrainz. Try again, or enter the details manually.")
  }
  if (!res.ok) {
    await res.body?.cancel()
    if (res.status === 503) return refuse(503, 'musicbrainz_busy', 'MusicBrainz is busy. Try again in a moment.')
    return refuse(502, 'musicbrainz_error', `MusicBrainz error ${res.status}`)
  }

  let payload: unknown
  try {
    payload = await res.json()
  } catch {
    return refuse(502, 'musicbrainz_bad_response', 'MusicBrainz returned an unexpected response.')
  }
  return json({ candidates: mapSearchResponse(payload) })
}

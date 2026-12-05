import { createThrottle } from '../_shared/throttle.ts'
import { buildSearchUrl, mapSearchResponse, MB_USER_AGENT, parseLookupRequest } from '../_shared/musicbrainz.ts'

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

// Per-isolate throttle (≥1.1 s between calls). Phase 1 replaces this with a
// database-backed throttle that holds across isolates, plus a release cache.
const throttle = createThrottle(1100)

Deno.serve(async (req) => {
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

  await throttle()
  let res: Response
  try {
    res = await fetch(buildSearchUrl(parsed.value), {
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
})

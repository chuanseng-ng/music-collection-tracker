import { buildSearchUrl, mapSearchResponse, MB_USER_AGENT, parseLookupRequest } from '../_shared/musicbrainz.ts'

// Runtime-neutral (no Deno globals) so it can be unit-tested under Vitest; index.ts wires it to Deno.serve.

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

export interface LookupHandlerDeps {
  fetch: typeof fetch
  /** Resolves when the next MusicBrainz call may go out (≥1.1 s apart). */
  throttle(): Promise<void>
}

async function lookup(req: Request, deps: LookupHandlerDeps): Promise<Response> {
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

  await deps.throttle()
  let res: Response
  try {
    res = await deps.fetch(buildSearchUrl(parsed.value), {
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
}

export function createLookupHandler(deps: LookupHandlerDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await lookup(req, deps)
    } catch (error) {
      // Without this the runtime answers 500 with no CORS headers, which the browser reports as a network error.
      console.error('musicbrainz-lookup failed', error)
      return json({ error: 'Something went wrong looking that up.' }, 500)
    }
  }
}

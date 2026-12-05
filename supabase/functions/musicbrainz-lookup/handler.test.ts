import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MB_USER_AGENT } from '../_shared/musicbrainz.ts'
import { createLookupHandler } from './handler.ts'
import type { LookupHandlerDeps } from './handler.ts'

const CORS_ORIGIN = 'Access-Control-Allow-Origin'

function post(body: unknown): Request {
  return new Request('http://localhost/musicbrainz-lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

function deps(overrides: Partial<LookupHandlerDeps> = {}): LookupHandlerDeps {
  return {
    fetch: vi.fn(async () => Response.json({ releases: [] })),
    throttle: vi.fn(async () => {}),
    ...overrides,
  }
}

describe('musicbrainz-lookup handler', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('answers the CORS preflight', async () => {
    const res = await createLookupHandler(deps())(new Request('http://localhost/', { method: 'OPTIONS' }))
    expect(res.status).toBe(200)
    expect(res.headers.get(CORS_ORIGIN)).toBe('*')
  })

  it('rejects other methods with 405', async () => {
    const res = await createLookupHandler(deps())(new Request('http://localhost/', { method: 'GET' }))
    expect(res.status).toBe(405)
    await expect(res.json()).resolves.toEqual({ error: 'Method not allowed' })
  })

  it('rejects invalid JSON and invalid requests with 400', async () => {
    const handler = createLookupHandler(deps())
    expect((await handler(post('{nope'))).status).toBe(400)
    const res = await handler(post({ barcode: '123' }))
    expect(res.status).toBe(400)
    expect(res.headers.get(CORS_ORIGIN)).toBe('*')
  })

  it('throttles, then queries MusicBrainz with the User-Agent and a timeout', async () => {
    const d = deps()
    const res = await createLookupHandler(d)(post({ barcode: '036000291452' }))
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ candidates: [] })
    expect(d.throttle).toHaveBeenCalledOnce()
    const [url, init] = vi.mocked(d.fetch).mock.calls[0]
    expect(String(url)).toContain('musicbrainz.org/ws/2/release')
    expect(init?.headers).toMatchObject({ 'User-Agent': MB_USER_AGENT })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('maps network failure to 502, MusicBrainz 503 to 503 and bad JSON to 502', async () => {
    const unreachable = await createLookupHandler(
      deps({ fetch: vi.fn(async () => Promise.reject(new TypeError('network'))) }),
    )(post({ barcode: '036000291452' }))
    expect(unreachable.status).toBe(502)

    const busy = await createLookupHandler(deps({ fetch: vi.fn(async () => new Response('', { status: 503 })) }))(
      post({ barcode: '036000291452' }),
    )
    expect(busy.status).toBe(503)
    await expect(busy.json()).resolves.toEqual({ error: 'MusicBrainz is busy. Try again in a moment.' })

    const garbled = await createLookupHandler(deps({ fetch: vi.fn(async () => new Response('<html>')) }))(
      post({ barcode: '036000291452' }),
    )
    expect(garbled.status).toBe(502)
  })

  it('turns an unexpected error into a 500 that still carries CORS headers', async () => {
    const d = deps({ throttle: vi.fn(async () => Promise.reject(new Error('boom'))) })
    const res = await createLookupHandler(d)(post({ barcode: '036000291452' }))
    expect(res.status).toBe(500)
    expect(res.headers.get(CORS_ORIGIN)).toBe('*')
    expect(res.headers.get('Content-Type')).toBe('application/json')
    await expect(res.json()).resolves.toEqual({ error: 'Something went wrong looking that up.' })
    expect(console.error).toHaveBeenCalledOnce()
  })
})

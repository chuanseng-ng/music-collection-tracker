import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import type { LookupDeps } from '../src/lookup/handler'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { startHarness, type Harness } from './harness'

let h: Harness
let tokens: TokenFactory
let env: Env
let lookup: LookupDeps
let worker: Worker

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.settle()
  await h.reset()
  lookup = {
    fetch: vi.fn(async () => Response.json({ releases: [{ id: 'mbid-1', title: 'Rumours' }] })),
    throttle: vi.fn(async () => {}),
  }
  worker = createWorker({ accessKeys: () => tokens.keys, lookup })
})
afterEach(() => vi.restoreAllMocks())

async function call(path: string, init: { method?: string; signedIn?: boolean } = {}): Promise<Response> {
  const headers = new Headers()
  if (init.signedIn ?? true) headers.set('Cf-Access-Jwt-Assertion', await tokens.sign())
  return worker.fetch(new Request(`https://spike.test${path}`, { method: init.method ?? 'GET', headers }), env, h.ctx)
}

describe('GET /api/lookup', () => {
  it('returns MusicBrainz candidates for a signed-in caller', async () => {
    const res = await call('/api/lookup?barcode=036000291452')
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    const body = (await res.json()) as { candidates: Array<{ mbid: string }> }
    expect(body.candidates.map((c) => c.mbid)).toEqual(['mbid-1'])
    expect(lookup.throttle).toHaveBeenCalledOnce()
  })

  it('passes artist and title through', async () => {
    await call(`/api/lookup?artist=${encodeURIComponent('Björk')}&title=Post`)
    const [url] = vi.mocked(lookup.fetch).mock.calls[0]
    expect(new URL(String(url)).searchParams.get('query')).toBe('artist:"Björk" AND release:"Post"')
  })

  it('is behind Access: 401 without a token, and MusicBrainz is never called', async () => {
    const res = await call('/api/lookup?barcode=036000291452', { signedIn: false })
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthenticated' })
    expect(lookup.fetch).not.toHaveBeenCalled()
  })

  it('fails closed while Access is not configured', async () => {
    const res = await worker.fetch(
      new Request('https://spike.test/api/lookup?barcode=036000291452', {
        headers: { 'Cf-Access-Jwt-Assertion': await tokens.sign() },
      }),
      { ...env, ACCESS_AUD: '' },
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'access_not_configured' })
    expect(lookup.fetch).not.toHaveBeenCalled()
  })

  it('answers a bad request with 400 and a readable message', async () => {
    const res = await call('/api/lookup?barcode=123')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_lookup', message: 'Invalid barcode' })
  })

  it('is GET only, and sends no CORS headers (same origin)', async () => {
    const post = await call('/api/lookup?barcode=036000291452', { method: 'POST' })
    expect(post.status).toBe(405)
    const options = await call('/api/lookup', { method: 'OPTIONS' })
    expect(options.status).toBe(405)
    const ok = await call('/api/lookup?barcode=036000291452')
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('turns an unexpected error into JSON 500 internal, logging the path but not the query', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(lookup.throttle).mockRejectedValue(new Error('boom'))
    const res = await call('/api/lookup?barcode=036000291452')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'internal' })
    expect(error).toHaveBeenCalledWith('unhandled', { path: '/api/lookup', message: 'boom' })
  })
})

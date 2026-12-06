import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { startHarness, type Harness } from './harness'
import { unusedLookup } from './lookupDeps'

let h: Harness
let tokens: TokenFactory
let worker: Worker
let env: Env

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  worker = createWorker({ accessKeys: () => tokens.keys, lookup: unusedLookup })
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.settle()
  await h.reset()
})
afterEach(() => vi.restoreAllMocks())

async function post(extra: Record<string, string>, useEnv: Env = env): Promise<Response> {
  const headers = new Headers({ 'Cf-Access-Jwt-Assertion': await tokens.sign(), ...extra })
  const res = await worker.fetch(new Request('https://spike.test/api/spike/items', { method: 'POST', headers }), useEnv, h.ctx)
  await h.settle()
  return res
}

describe('unexpected errors (H1)', () => {
  it('returns JSON 500 internal when D1 throws, and logs the path and message but no token or email', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const token = await tokens.sign({ email: 'secret.person@example.com' })
    const broken = {
      ...env,
      DB: {
        prepare: () => {
          throw new Error('D1 is down')
        },
      } as unknown as D1Database,
    }
    const res = await worker.fetch(
      new Request('https://spike.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }),
      broken,
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(res.headers.get('Content-Type')).toContain('application/json')
    expect(await res.json()).toEqual({ error: 'internal' })
    expect(error).toHaveBeenCalledWith('unhandled', { path: '/api/me', message: 'D1 is down' })
    const logged = JSON.stringify(error.mock.calls)
    expect(logged).not.toContain(token)
    expect(logged).not.toContain('secret.person')
  })

  it('returns JSON 500 internal when R2 throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const item = (await (await post({})).json()) as { id: string }
    const broken = {
      ...env,
      COVERS: {
        put: async () => {
          throw new Error('R2 is down')
        },
      } as unknown as R2Bucket,
    }
    const headers = new Headers({
      'Cf-Access-Jwt-Assertion': await tokens.sign(),
      'Content-Type': 'image/jpeg',
    })
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])
    const res = await worker.fetch(
      new Request(`https://spike.test/api/items/${item.id}/photo`, { method: 'PUT', headers, body }),
      broken,
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'internal' })
  })
})

describe('same-origin check for writes (H2)', () => {
  it('rejects Sec-Fetch-Site: cross-site and same-site with 403 forbidden_origin', async () => {
    for (const site of ['cross-site', 'same-site']) {
      const res = await post({ 'Sec-Fetch-Site': site })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'forbidden_origin' })
    }
  })

  it('rejects a mismatched Origin when Sec-Fetch-Site is absent', async () => {
    const res = await post({ Origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'forbidden_origin' })
  })

  it('does not create anything when rejected', async () => {
    await post({ 'Sec-Fetch-Site': 'cross-site' })
    const count = await h.env.DB.prepare('SELECT COUNT(*) AS n FROM items').first<{ n: number }>()
    expect(count?.n).toBe(0)
  })

  it('allows same-origin, none, a matching Origin, and requests with neither header', async () => {
    expect((await post({ 'Sec-Fetch-Site': 'same-origin' })).status).toBe(201)
    expect((await post({ 'Sec-Fetch-Site': 'none' })).status).toBe(201)
    expect((await post({ Origin: 'https://spike.test' })).status).toBe(201)
    expect((await post({})).status).toBe(201)
  })

  it('does not restrict GET requests', async () => {
    const headers = { 'Cf-Access-Jwt-Assertion': await tokens.sign(), 'Sec-Fetch-Site': 'cross-site' }
    const res = await worker.fetch(new Request('https://spike.test/api/me', { headers }), env, h.ctx)
    expect(res.status).toBe(200)
  })
})

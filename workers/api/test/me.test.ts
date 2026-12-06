import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

async function getMe(token?: string, useEnv: Env = env): Promise<Response> {
  const headers = token ? { 'Cf-Access-Jwt-Assertion': token } : undefined
  return worker.fetch(new Request('https://spike.test/api/me', { headers }), useEnv, h.ctx)
}

describe('GET /api/me', () => {
  it('returns the verified email and creates the users row once', async () => {
    const token = await tokens.sign({ email: 'owner@example.com' })
    const first = await getMe(token)
    expect(first.status).toBe(200)
    expect(first.headers.get('Cache-Control')).toBe('no-store')
    const body = (await first.json()) as { email: string; userId: string }
    expect(body.email).toBe('owner@example.com')
    expect(body.userId).toMatch(/^[0-9a-f-]{36}$/)

    const second = (await (await getMe(token)).json()) as { userId: string }
    expect(second.userId).toBe(body.userId)
    const count = await h.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>()
    expect(count?.n).toBe(1)
  })

  it('returns 401 JSON without an Access token', async () => {
    const res = await getMe()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'unauthenticated' })
  })

  it('returns 401 JSON for an expired token', async () => {
    const res = await getMe(await tokens.sign({ expiresIn: Math.floor(Date.now() / 1000) - 60 }))
    expect(res.status).toBe(401)
  })

  it('returns 500 access_not_configured while the Access vars are empty', async () => {
    const res = await getMe(await tokens.sign(), { ...env, ACCESS_AUD: '' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'access_not_configured' })
  })

  it('does not try to build the Access key set while unconfigured', async () => {
    const accessKeys = vi.fn(() => tokens.keys)
    const unconfigured = createWorker({ accessKeys, lookup: unusedLookup })
    const res = await unconfigured.fetch(
      new Request('https://spike.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': await tokens.sign() } }),
      { ...env, ACCESS_TEAM_DOMAIN: '' },
      h.ctx,
    )
    expect(res.status).toBe(500)
    expect(accessKeys).not.toHaveBeenCalled()
  })

  it('returns 405 for the wrong method, before checking auth', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/me', { method: 'POST' }), env, h.ctx)
    expect(res.status).toBe(405)
  })
})

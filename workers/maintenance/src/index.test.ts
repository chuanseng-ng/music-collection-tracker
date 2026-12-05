import { describe, expect, it, vi } from 'vitest'
import { buildPingRequest, runMaintenance } from './index'

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_ANON_KEY: 'anon-key-123' }

describe('buildPingRequest', () => {
  it('POSTs to the ping RPC with the apikey header only', async () => {
    const req = buildPingRequest(env)
    expect(req.method).toBe('POST')
    expect(req.url).toBe('https://abc.supabase.co/rest/v1/rpc/ping')
    expect(req.headers.get('apikey')).toBe('anon-key-123')
    expect(req.headers.get('authorization')).toBeNull()
    expect(await req.text()).toBe('{}')
  })
})

describe('runMaintenance', () => {
  it('reports ok when the ping succeeds', async () => {
    const fetcher = vi.fn(async () => new Response('"ok"', { status: 200 }))
    await expect(runMaintenance(env, fetcher)).resolves.toEqual({ ping: 'ok' })
  })

  it('reports failed (and does not throw) on HTTP or network errors', async () => {
    await expect(runMaintenance(env, vi.fn(async () => new Response('', { status: 500 })))).resolves.toEqual({
      ping: 'failed',
    })
    const offline = vi.fn(async () => {
      throw new Error('offline')
    })
    await expect(runMaintenance(env, offline)).resolves.toEqual({ ping: 'failed' })
  })
})

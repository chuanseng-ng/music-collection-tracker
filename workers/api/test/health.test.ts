import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import worker from '../src/index'
import { startHarness, type Harness } from './harness'

let h: Harness

beforeAll(async () => {
  h = await startHarness()
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.reset()
})

describe('worker scaffold', () => {
  it('answers GET /api/health', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/health'), h.env, h.ctx)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('returns JSON 404 for unknown /api paths', async () => {
    const res = await worker.fetch(new Request('https://spike.test/api/nope'), h.env, h.ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
  })

  it('has the initial schema in local D1', async () => {
    const { results } = await h.env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'households', 'household_members', 'items', 'batch_guard') ORDER BY name",
    ).all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual(['batch_guard', 'household_members', 'households', 'items', 'users'])
  })

  it('has a local R2 bucket bound as COVERS', async () => {
    await h.env.COVERS.put('covers/probe/x.jpg', new Uint8Array([1, 2, 3]))
    const obj = await h.env.COVERS.get('covers/probe/x.jpg')
    expect(obj?.size).toBe(3)
  })
})

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import { leaveHousehold } from '../src/households'
import { MAX_PHOTO_BYTES, sniffPhotoType } from '../src/photos'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { addHousehold, addMember } from './fixtures'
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
afterEach(() => {
  vi.restoreAllMocks()
})

const OWNER = 'owner@example.com'
const PARTNER = 'partner@example.com'
const STRANGER = 'stranger@example.com'

function jpeg(size = 64): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return bytes
}

function png(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
}

async function call(
  email: string | null,
  method: string,
  path: string,
  body?: Uint8Array<ArrayBuffer>,
  type?: string,
): Promise<Response> {
  const headers = new Headers()
  if (email) headers.set('Cf-Access-Jwt-Assertion', await tokens.sign({ email }))
  if (type) headers.set('Content-Type', type)
  const res = await worker.fetch(new Request(`https://spike.test${path}`, { method, headers, body }), env, h.ctx)
  await h.settle()
  return res
}

async function userIdOf(email: string): Promise<string> {
  return ((await (await call(email, 'GET', '/api/me')).json()) as { userId: string }).userId
}

async function createItem(email: string): Promise<string> {
  const res = await call(email, 'POST', '/api/spike/items')
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}

async function storedKeys(): Promise<string[]> {
  return (await h.env.COVERS.list()).objects.map((o) => o.key)
}

describe('POST /api/spike/items (spike-only seed)', () => {
  it("creates a personal item owned by the caller", async () => {
    const id = await createItem(OWNER)
    const row = await h.env.DB.prepare('SELECT owner_user_id, household_id FROM items WHERE id = ?1')
      .bind(id)
      .first<{ owner_user_id: string; household_id: string | null }>()
    expect(row).toEqual({ owner_user_id: await userIdOf(OWNER), household_id: null })
  })
})

describe('PUT then GET /api/items/:id/photo', () => {
  it('stores the cover privately under an unguessable key and serves it back with private caching', async () => {
    const id = await createItem(OWNER)
    const put = await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    expect(put.status).toBe(201)
    const putBody = (await put.json()) as { etag: string }
    expect(putBody.etag).toMatch(/^"/)

    const keys = await storedKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(new RegExp(`^covers/${id}/[0-9a-f-]{36}\\.jpg$`))
    expect(JSON.stringify(putBody)).not.toContain(keys[0])

    const get = await call(OWNER, 'GET', `/api/items/${id}/photo`)
    expect(get.status).toBe(200)
    expect(get.headers.get('Content-Type')).toBe('image/jpeg')
    expect(get.headers.get('Cache-Control')).toBe('private, max-age=86400')
    expect(get.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(get.headers.get('Content-Disposition')).toBe('inline')
    expect(get.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox")
    expect(get.headers.get('ETag')).toBe(putBody.etag)
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(jpeg())
  })

  it('replacing a photo deletes the old object', async () => {
    const id = await createItem(OWNER)
    await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    const [first] = await storedKeys()
    expect((await call(OWNER, 'PUT', `/api/items/${id}/photo`, png(), 'image/png')).status).toBe(201)
    const keys = await storedKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).not.toBe(first)
    expect(keys[0]).toMatch(/\.png$/)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).headers.get('Content-Type')).toBe('image/png')
  })

  it('a member of the household holding the item can view and upload; a stranger gets 404 for both', async () => {
    const id = await createItem(OWNER)
    const ownerId = await userIdOf(OWNER)
    const partnerId = await userIdOf(PARTNER)
    await userIdOf(STRANGER)
    await addHousehold(h.env.DB, 'h1', ownerId)
    await addMember(h.env.DB, 'h1', partnerId, '2026-02-01T00:00:00.000Z')
    await h.env.DB.prepare("UPDATE items SET household_id = 'h1' WHERE id = ?1").bind(id).run()

    expect((await call(PARTNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(201)
    expect((await call(PARTNER, 'GET', `/api/items/${id}/photo`)).status).toBe(200)

    const strangerGet = await call(STRANGER, 'GET', `/api/items/${id}/photo`)
    expect(strangerGet.status).toBe(404)
    expect(await strangerGet.json()).toEqual({ error: 'not_found' })
    const before = await storedKeys()
    expect((await call(STRANGER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(404)
    expect(await storedKeys()).toEqual(before)
  })

  it("a stranger cannot see someone's personal item photo", async () => {
    const id = await createItem(OWNER)
    await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    expect((await call(STRANGER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
  })

  it('rejects a file over 10 MB with 413 and stores nothing', async () => {
    const id = await createItem(OWNER)
    const res = await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(MAX_PHOTO_BYTES + 1), 'image/jpeg')
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'too_large' })
    expect(await storedKeys()).toEqual([])
  })

  it('accepts a file of exactly 10 MB', async () => {
    const id = await createItem(OWNER)
    expect((await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(MAX_PHOTO_BYTES), 'image/jpeg')).status).toBe(201)
  })

  it.each([
    ['a PDF', new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]), 'application/pdf'],
    ['a GIF', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0, 0, 0, 0, 0, 0, 0, 0]), 'image/gif'],
    ['PNG bytes labelled as JPEG', png(), 'image/jpeg'],
    ['an empty body', new Uint8Array(0), 'image/jpeg'],
  ])('rejects %s with 415 and stores nothing', async (_name, body, type) => {
    const id = await createItem(OWNER)
    const res = await call(OWNER, 'PUT', `/api/items/${id}/photo`, body, type)
    expect(res.status).toBe(415)
    expect(await res.json()).toEqual({ error: 'unsupported_type' })
    expect(await storedKeys()).toEqual([])
  })

  it('returns 404 for an item with no photo, and for an unknown item', async () => {
    const id = await createItem(OWNER)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
    expect((await call(OWNER, 'GET', '/api/items/does-not-exist/photo')).status).toBe(404)
  })

  it('returns 401 without an Access token', async () => {
    const id = await createItem(OWNER)
    expect((await call(null, 'GET', `/api/items/${id}/photo`)).status).toBe(401)
    expect((await call(null, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(401)
  })
})

describe('household membership changes (F1)', () => {
  it('a member who leaves loses access to their item left in the household; current members keep it', async () => {
    const ownerId = await userIdOf(OWNER)
    const partnerId = await userIdOf(PARTNER)
    await addHousehold(h.env.DB, 'h1', ownerId)
    await addMember(h.env.DB, 'h1', partnerId, '2026-02-01T00:00:00.000Z')
    const id = await createItem(PARTNER)
    await h.env.DB.prepare("UPDATE items SET household_id = 'h1' WHERE id = ?1").bind(id).run()
    expect((await call(PARTNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')).status).toBe(201)

    expect(await leaveHousehold(h.env.DB, 'h1', partnerId)).toEqual({ kind: 'left' })

    expect((await call(PARTNER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
    const before = await storedKeys()
    expect((await call(PARTNER, 'PUT', `/api/items/${id}/photo`, png(), 'image/png')).status).toBe(404)
    expect(await storedKeys()).toEqual(before)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).status).toBe(200)
  })
})

describe('trashed items (M1)', () => {
  it('answer 404 on GET and PUT', async () => {
    const id = await createItem(OWNER)
    await call(OWNER, 'PUT', `/api/items/${id}/photo`, jpeg(), 'image/jpeg')
    await h.env.DB.prepare("UPDATE items SET deleted_at = '2026-03-01T00:00:00.000Z' WHERE id = ?1").bind(id).run()
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).status).toBe(404)
    expect((await call(OWNER, 'PUT', `/api/items/${id}/photo`, png(), 'image/png')).status).toBe(404)
  })
})

describe('streamed size limit (F2)', () => {
  async function callStream(headers: Record<string, string>, stream: ReadableStream<Uint8Array>): Promise<Response> {
    const id = await createItem(OWNER)
    const h2 = new Headers({ 'Content-Type': 'image/jpeg', 'Cf-Access-Jwt-Assertion': await tokens.sign({ email: OWNER }), ...headers })
    const req = new Request(`https://spike.test/api/items/${id}/photo`, { method: 'PUT', headers: h2, body: stream, duplex: 'half' } as RequestInit)
    const res = await worker.fetch(req, env, h.ctx)
    await h.settle()
    return res
  }

  function chunks(total: number, onPull?: () => void): ReadableStream<Uint8Array> {
    const chunk = 1024 * 1024
    let sent = 0
    return new ReadableStream({
      pull(controller) {
        onPull?.()
        if (sent >= total) return controller.close()
        const size = Math.min(chunk, total - sent)
        const bytes = new Uint8Array(size)
        if (sent === 0) bytes.set([0xff, 0xd8, 0xff, 0xe0])
        sent += size
        controller.enqueue(bytes)
      },
    }, { highWaterMark: 0 })
  }

  it('an oversized Content-Length gives 413 without reading the body', async () => {
    let pulls = 0
    const res = await callStream({ 'Content-Length': String(MAX_PHOTO_BYTES + 1) }, chunks(1024, () => pulls++))
    expect(res.status).toBe(413)
    expect(pulls).toBe(0)
    expect(await storedKeys()).toEqual([])
  })

  it('a streamed body over the limit with no Content-Length gives 413 and stores nothing', async () => {
    const res = await callStream({}, chunks(MAX_PHOTO_BYTES + 1))
    expect(res.status).toBe(413)
    expect(await res.json()).toEqual({ error: 'too_large' })
    expect(await storedKeys()).toEqual([])
  })

  describe.each([
    ['no Content-Length', {}],
    ['an invalid Content-Length', { 'Content-Length': 'abc' }],
  ])('a stream that never ends (%s)', (_name, headers) => {
    it('is cancelled shortly after the limit, gives 413 and stores nothing', async () => {
      let pulls = 0
      let cancelled = false
      const endless = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            pulls++
            const bytes = new Uint8Array(1024 * 1024)
            if (pulls === 1) bytes.set([0xff, 0xd8, 0xff, 0xe0])
            controller.enqueue(bytes)
          },
          cancel() {
            cancelled = true
          },
        },
        { highWaterMark: 0 },
      )
      const res = await callStream(headers, endless)
      expect(res.status).toBe(413)
      expect(cancelled).toBe(true)
      expect(pulls).toBeGreaterThan(10)
      expect(pulls).toBeLessThanOrEqual(13)
      expect(await storedKeys()).toEqual([])
    }, 5000)
  })

  it('a valid streamed body under the limit succeeds', async () => {
    const res = await callStream({}, chunks(3 * 1024 * 1024))
    expect(res.status).toBe(201)
    expect(await storedKeys()).toHaveLength(1)
  })
})

describe('races and failures during upload (M1, M2)', () => {
  /** Runs `during` right after the R2 put of the upload under test, before its D1 update. */
  function envWithHook(during: () => Promise<void>): Env {
    const real = h.env.COVERS
    let fired = false
    const covers = {
      put: async (...args: Parameters<R2Bucket['put']>) => {
        const stored = await real.put(...args)
        if (!fired) {
          fired = true
          await during()
        }
        return stored
      },
      get: real.get.bind(real),
      delete: real.delete.bind(real),
      list: real.list.bind(real),
    } as unknown as R2Bucket
    return { ...env, COVERS: covers }
  }

  async function putWith(e: Env, email: string, id: string, body: Uint8Array<ArrayBuffer>, type: string) {
    const headers = new Headers({ 'Content-Type': type, 'Cf-Access-Jwt-Assertion': await tokens.sign({ email }) })
    return worker.fetch(new Request(`https://spike.test/api/items/${id}/photo`, { method: 'PUT', headers, body }), e, h.ctx)
  }

  it('two concurrent uploads: the loser gets 409 and only the winner object remains', async () => {
    const id = await createItem(OWNER)
    let winnerStatus = 0
    const e = envWithHook(async () => {
      winnerStatus = (await putWith(env, OWNER, id, png(), 'image/png')).status
    })
    const loser = await putWith(e, OWNER, id, jpeg(), 'image/jpeg')
    await h.settle()
    expect(winnerStatus).toBe(201)
    expect(loser.status).toBe(409)
    expect(await loser.json()).toEqual({ error: 'conflict' })
    const keys = await storedKeys()
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatch(/\.png$/)
    expect((await call(OWNER, 'GET', `/api/items/${id}/photo`)).headers.get('Content-Type')).toBe('image/png')
  })

  it('an item trashed mid-upload gives 409 and the new object is deleted', async () => {
    const id = await createItem(OWNER)
    const e = envWithHook(async () => {
      await h.env.DB.prepare("UPDATE items SET deleted_at = '2026-03-01T00:00:00.000Z' WHERE id = ?1").bind(id).run()
    })
    const res = await putWith(e, OWNER, id, jpeg(), 'image/jpeg')
    await h.settle()
    expect(res.status).toBe(409)
    expect(await storedKeys()).toEqual([])
  })

  it('a failing D1 update deletes the new object and surfaces as a JSON 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const id = await createItem(OWNER)
    await h.env.DB.exec('CREATE TRIGGER boom BEFORE UPDATE OF photo_key ON items BEGIN SELECT RAISE(ABORT, \'boom\'); END')
    try {
      const res = await putWith(env, OWNER, id, jpeg(), 'image/jpeg')
      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({ error: 'internal' })
      await h.settle()
      expect(await storedKeys()).toEqual([])
    } finally {
      await h.env.DB.exec('DROP TRIGGER boom')
    }
  })
})

describe('sniffPhotoType', () => {
  it('recognises JPEG, PNG and WebP signatures', () => {
    const webp = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))))
    expect(sniffPhotoType(jpeg())).toBe('image/jpeg')
    expect(sniffPhotoType(png())).toBe('image/png')
    expect(sniffPhotoType(webp)).toBe('image/webp')
    expect(sniffPhotoType(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

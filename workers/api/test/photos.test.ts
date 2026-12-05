import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createWorker, type Worker } from '../src/app'
import type { Env } from '../src/env'
import { MAX_PHOTO_BYTES, sniffPhotoType } from '../src/photos'
import { AUD, createTokenFactory, TEAM_DOMAIN, type TokenFactory } from './accessTokens'
import { addHousehold, addMember } from './fixtures'
import { startHarness, type Harness } from './harness'

let h: Harness
let tokens: TokenFactory
let worker: Worker
let env: Env

beforeAll(async () => {
  h = await startHarness()
  tokens = await createTokenFactory()
  worker = createWorker({ accessKeys: () => tokens.keys })
  env = { ...h.env, ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD }
})
afterAll(async () => {
  await h?.dispose()
})
beforeEach(async () => {
  await h.settle()
  await h.reset()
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

describe('sniffPhotoType', () => {
  it('recognises JPEG, PNG and WebP signatures', () => {
    const webp = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))))
    expect(sniffPhotoType(jpeg())).toBe('image/jpeg')
    expect(sniffPhotoType(png())).toBe('image/png')
    expect(sniffPhotoType(webp)).toBe('image/webp')
    expect(sniffPhotoType(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})

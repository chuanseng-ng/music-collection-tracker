import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, coverUrl, createSpikeItem, getMe, SessionExpiredError, uploadCover } from './api'

const fetchMock = vi.fn<typeof fetch>()

function stubFetch(response: Response | Partial<Response>) {
  fetchMock.mockResolvedValue(response as Response)
  vi.stubGlobal('fetch', fetchMock)
}

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('worker api client', () => {
  it('getMe returns the signed-in identity, sending same-origin credentials and not following redirects', async () => {
    stubFetch(Response.json({ email: 'owner@example.com', userId: 'u1' }))
    expect(await getMe()).toEqual({ email: 'owner@example.com', userId: 'u1' })
    expect(fetchMock).toHaveBeenCalledWith('/api/me', { credentials: 'same-origin', redirect: 'manual' })
  })

  it('treats an Access redirect (opaqueredirect) as an expired session', async () => {
    stubFetch({ type: 'opaqueredirect', status: 0, ok: false })
    await expect(getMe()).rejects.toBeInstanceOf(SessionExpiredError)
  })

  it('maps a 401 from the Worker to ApiError(401, unauthenticated): the token was rejected, not expired', async () => {
    stubFetch(Response.json({ error: 'unauthenticated' }, { status: 401 }))
    const error = await getMe().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).not.toBeInstanceOf(SessionExpiredError)
    expect(error).toMatchObject({ status: 401, code: 'unauthenticated' })
  })

  it('surfaces other errors with the Worker error code', async () => {
    stubFetch(Response.json({ error: 'too_large' }, { status: 413 }))
    const error = await uploadCover('i1', new Blob(['x'], { type: 'image/jpeg' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 413, code: 'too_large' })
  })

  it('carries the Worker message as userMessage, or null when there is none', async () => {
    stubFetch(Response.json({ error: 'invalid_lookup', message: 'Invalid barcode' }, { status: 400 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({
      status: 400,
      code: 'invalid_lookup',
      userMessage: 'Invalid barcode',
    })
    stubFetch(Response.json({ error: 'too_large' }, { status: 413 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({ code: 'too_large', userMessage: null })
  })

  it('falls back to http_error when the error body is not JSON', async () => {
    stubFetch(new Response('<html>', { status: 502 }))
    expect(await getMe().catch((e: unknown) => e)).toMatchObject({ status: 502, code: 'http_error', userMessage: null })
  })

  it('createSpikeItem POSTs and returns the new id', async () => {
    stubFetch(Response.json({ id: 'item-1' }, { status: 201 }))
    expect(await createSpikeItem()).toBe('item-1')
    expect(fetchMock).toHaveBeenCalledWith('/api/spike/items', {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('uploadCover PUTs the raw image with its content type and returns the ETag', async () => {
    stubFetch(Response.json({ etag: '"abc"' }, { status: 201 }))
    const cover = new Blob(['jpeg-bytes'], { type: 'image/jpeg' })
    expect(await uploadCover('item 1', cover)).toEqual({ etag: '"abc"' })
    expect(fetchMock).toHaveBeenCalledWith('/api/items/item%201/photo', {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: cover,
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('coverUrl encodes the item id and the version', () => {
    expect(coverUrl('item 1', '"abc"')).toBe('/api/items/item%201/photo?v=%22abc%22')
  })
})

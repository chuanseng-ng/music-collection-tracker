import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionExpiredError } from '../cloudflare/api'
import { lookupPath, lookupReleases } from './lookup'

const fetchMock = vi.fn<typeof fetch>()
const GENERIC = 'Lookup failed. Check your connection, or enter the details manually.'

function stubFetch(response: Response | Partial<Response>) {
  fetchMock.mockResolvedValue(response as Response)
  vi.stubGlobal('fetch', fetchMock)
}

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('lookupPath', () => {
  it('puts a barcode in the query', () => {
    expect(lookupPath({ barcode: '036000291452' })).toBe('/api/lookup?barcode=036000291452')
  })
  it('encodes artist and title, and leaves out empty ones', () => {
    expect(lookupPath({ artist: 'Björk', title: 'Post & More' })).toBe(
      '/api/lookup?artist=Bj%C3%B6rk&title=Post+%26+More',
    )
    expect(lookupPath({ artist: '', title: 'Rumours' })).toBe('/api/lookup?title=Rumours')
  })
})

describe('lookupReleases', () => {
  it('GETs /api/lookup on the same origin, without following redirects, and returns the candidates', async () => {
    stubFetch(Response.json({ candidates: [{ mbid: 'x' }] }))
    await expect(lookupReleases({ barcode: '036000291452' })).resolves.toEqual([{ mbid: 'x' }])
    expect(fetchMock).toHaveBeenCalledWith('/api/lookup?barcode=036000291452', {
      credentials: 'same-origin',
      redirect: 'manual',
    })
  })

  it('returns [] when the Worker sends no candidates', async () => {
    stubFetch(Response.json({}))
    await expect(lookupReleases({ title: 'x' })).resolves.toEqual([])
  })

  it.each([
    [400, 'Invalid barcode'],
    [503, 'MusicBrainz is busy. Try again in a moment.'],
  ])('surfaces the Worker message on a %i response', async (status, message) => {
    stubFetch(Response.json({ error: 'some_code', message }, { status }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(message)
  })

  it.each([500, 502])('uses the generic message on a %i response', async (status) => {
    stubFetch(Response.json({ error: 'musicbrainz_error', message: 'MusicBrainz error 500' }, { status }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(GENERIC)
  })

  it('tells the owner the sign-in was rejected on a 401 unauthenticated', async () => {
    stubFetch(Response.json({ error: 'unauthenticated' }, { status: 401 }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(
      'The server rejected your sign-in (check Access settings).',
    )
  })

  it('tells the owner the sign-in settings are missing on a 500 access_not_configured', async () => {
    stubFetch(Response.json({ error: 'access_not_configured' }, { status: 500 }))
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(
      "The server's sign-in settings are missing (Access team domain or AUD not set).",
    )
  })

  it('uses the generic message when the network fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toThrow(GENERIC)
  })

  it('passes an expired Access session through as SessionExpiredError', async () => {
    stubFetch({ type: 'opaqueredirect', status: 0, ok: false })
    await expect(lookupReleases({ barcode: '036000291452' })).rejects.toBeInstanceOf(SessionExpiredError)
  })
})

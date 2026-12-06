import { describe, expect, it, vi } from 'vitest'
import { lookupReleases, type LookupDeps } from '../src/lookup/handler'
import { MB_USER_AGENT } from '../src/shared/musicbrainz'

function deps(overrides: Partial<LookupDeps> = {}): LookupDeps {
  return {
    fetch: vi.fn(async () => Response.json({ releases: [] })),
    throttle: vi.fn(async () => {}),
    ...overrides,
  }
}

function query(params: Record<string, string>): URLSearchParams {
  return new URLSearchParams(params)
}

describe('lookupReleases', () => {
  it('throttles, then queries MusicBrainz with the User-Agent and a timeout', async () => {
    const d = deps()
    const res = await lookupReleases(query({ barcode: '036000291452' }), d)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    await expect(res.json()).resolves.toEqual({ candidates: [] })
    expect(d.throttle).toHaveBeenCalledOnce()
    const [url, init] = vi.mocked(d.fetch).mock.calls[0]
    expect(String(url)).toContain('musicbrainz.org/ws/2/release')
    expect(new URL(String(url)).searchParams.get('query')).toBe('barcode:(036000291452 OR 0036000291452)')
    expect(init?.headers).toMatchObject({ 'User-Agent': MB_USER_AGENT })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('searches by artist and title', async () => {
    const d = deps()
    await lookupReleases(query({ artist: ' Björk ', title: 'Homogenic' }), d)
    const [url] = vi.mocked(d.fetch).mock.calls[0]
    expect(new URL(String(url)).searchParams.get('query')).toBe('artist:"Björk" AND release:"Homogenic"')
  })

  it('maps the MusicBrainz releases to candidates', async () => {
    const release = { id: 'mbid-1', title: 'Rumours', 'artist-credit': [], media: [{ format: 'CD' }] }
    const res = await lookupReleases(
      query({ title: 'Rumours' }),
      deps({ fetch: vi.fn(async () => Response.json({ releases: [release] })) }),
    )
    const body = (await res.json()) as { candidates: Array<{ mbid: string; format: string }> }
    expect(body.candidates).toHaveLength(1)
    expect(body.candidates[0]).toMatchObject({ mbid: 'mbid-1', format: 'cd' })
  })

  it('rejects an invalid or empty request with 400 and a readable message, without calling MusicBrainz', async () => {
    const d = deps()
    const bad = await lookupReleases(query({ barcode: '123' }), d)
    expect(bad.status).toBe(400)
    await expect(bad.json()).resolves.toEqual({ error: 'invalid_lookup', message: 'Invalid barcode' })
    const empty = await lookupReleases(query({}), d)
    expect(empty.status).toBe(400)
    await expect(empty.json()).resolves.toEqual({
      error: 'invalid_lookup',
      message: 'Provide a barcode, or an artist and/or title',
    })
    expect(d.throttle).not.toHaveBeenCalled()
    expect(d.fetch).not.toHaveBeenCalled()
  })

  it('maps network failure to 502, MusicBrainz 503 to 503, other errors and bad JSON to 502', async () => {
    const unreachable = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => Promise.reject(new TypeError('network'))) }),
    )
    expect(unreachable.status).toBe(502)
    await expect(unreachable.json()).resolves.toEqual({
      error: 'musicbrainz_unreachable',
      message: "Couldn't reach MusicBrainz. Try again, or enter the details manually.",
    })

    const busy = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('', { status: 503 })) }),
    )
    expect(busy.status).toBe(503)
    await expect(busy.json()).resolves.toEqual({
      error: 'musicbrainz_busy',
      message: 'MusicBrainz is busy. Try again in a moment.',
    })

    const failed = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('', { status: 500 })) }),
    )
    expect(failed.status).toBe(502)
    await expect(failed.json()).resolves.toEqual({ error: 'musicbrainz_error', message: 'MusicBrainz error 500' })

    const garbled = await lookupReleases(
      query({ barcode: '036000291452' }),
      deps({ fetch: vi.fn(async () => new Response('<html>')) }),
    )
    expect(garbled.status).toBe(502)
    await expect(garbled.json()).resolves.toEqual({
      error: 'musicbrainz_bad_response',
      message: 'MusicBrainz returned an unexpected response.',
    })
  })

  it('lets an unexpected error propagate, so the Worker answers its JSON 500', async () => {
    const d = deps({ throttle: vi.fn(async () => Promise.reject(new Error('boom'))) })
    await expect(lookupReleases(query({ barcode: '036000291452' }), d)).rejects.toThrow('boom')
  })
})

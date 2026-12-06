import { describe, expect, it } from 'vitest'
import { buildSearchUrl, mapFormat, mapSearchResponse, parseLookupRequest, summarizeMedia } from '../src/shared/musicbrainz'

const SAMPLE = {
  releases: [
    {
      id: 'f2a9d4f8-0000-4000-8000-000000000001',
      score: 100,
      title: 'Rumours',
      date: '1977-02-04',
      country: 'US',
      barcode: '075992731317',
      'artist-credit': [
        { name: 'Fleetwood Mac', joinphrase: '', artist: { id: 'a-1', name: 'Fleetwood Mac', 'sort-name': 'Fleetwood Mac' } },
      ],
      'label-info': [{ 'catalog-number': 'BSK 3010', label: { name: 'Warner Bros. Records' } }],
      media: [{ format: '12" Vinyl' }],
      'release-group': { 'primary-type': 'Album' },
    },
    {
      id: 'f2a9d4f8-0000-4000-8000-000000000002',
      score: 80,
      title: 'Collab',
      date: '2001',
      'artist-credit': [
        { name: 'The Beatles', joinphrase: ' & ', artist: { id: 'a-2', name: 'The Beatles', 'sort-name': 'Beatles, The' } },
        { name: 'Björk', joinphrase: '', artist: { id: 'a-3', name: 'Björk', 'sort-name': 'Björk' } },
      ],
      media: [{ format: 'CD' }, { format: 'CD' }, { format: 'DVD-Video' }],
    },
  ],
}

describe('parseLookupRequest', () => {
  it('accepts a valid barcode and normalises it', () => {
    expect(parseLookupRequest({ barcode: '0 36000 29145 2' })).toEqual({
      ok: true,
      value: { kind: 'barcode', barcode: '036000291452' },
    })
  })
  it('rejects an invalid barcode', () => {
    expect(parseLookupRequest({ barcode: '123' })).toEqual({ ok: false, error: 'Invalid barcode' })
  })
  it('accepts artist and/or title, trimmed', () => {
    expect(parseLookupRequest({ artist: '  Björk ', title: '' })).toEqual({
      ok: true,
      value: { kind: 'text', artist: 'Björk', title: '' },
    })
  })
  it('rejects an empty request, non-objects and over-long text', () => {
    expect(parseLookupRequest({})).toMatchObject({ ok: false })
    expect(parseLookupRequest(null)).toMatchObject({ ok: false })
    expect(parseLookupRequest({ title: 'x'.repeat(201) })).toMatchObject({ ok: false })
  })
})

describe('buildSearchUrl', () => {
  it('searches all barcode variants', () => {
    const url = new URL(buildSearchUrl({ kind: 'barcode', barcode: '036000291452' }))
    expect(url.origin + url.pathname).toBe('https://musicbrainz.org/ws/2/release')
    expect(url.searchParams.get('query')).toBe('barcode:(036000291452 OR 0036000291452)')
    expect(url.searchParams.get('fmt')).toBe('json')
    expect(url.searchParams.get('limit')).toBe('15')
  })
  it('builds a quoted artist/title query and escapes quotes', () => {
    const url = new URL(buildSearchUrl({ kind: 'text', artist: "Guns N' Roses", title: 'Say "Hi"' }))
    expect(url.searchParams.get('query')).toBe('artist:"Guns N\' Roses" AND release:"Say \\"Hi\\""')
  })
  it('escapes backslashes', () => {
    const url = new URL(buildSearchUrl({ kind: 'text', artist: 'AC\\DC', title: '' }))
    expect(url.searchParams.get('query')).toBe('artist:"AC\\\\DC"')
  })
  it('omits empty parts', () => {
    const url = new URL(buildSearchUrl({ kind: 'text', artist: '', title: 'Rumours' }))
    expect(url.searchParams.get('query')).toBe('release:"Rumours"')
  })
})

describe('mapFormat', () => {
  it.each([
    ['12" Vinyl', 'vinyl_12'],
    ['10" Vinyl', 'vinyl_10'],
    ['7" Vinyl', 'vinyl_7'],
    ['Vinyl', 'vinyl'],
    ['CD', 'cd'],
    ['Enhanced CD', 'cd'],
    ['Hybrid SACD', 'sacd'],
    ['SACD', 'sacd'],
    ['Cassette', 'cassette'],
    ['MiniDisc', 'minidisc'],
    ['8-Track Cartridge', 'eight_track'],
    ['Blu-ray', 'bluray_audio'],
    ['Digital Media', 'other'],
    [undefined, 'other'],
  ])('%s → %s', (mb, ours) => {
    expect(mapFormat(mb)).toBe(ours)
  })
})

describe('summarizeMedia', () => {
  it('counts repeated formats in order', () => {
    expect(summarizeMedia([{ format: '12" Vinyl' }, { format: '12" Vinyl' }])).toBe('2×12" Vinyl')
    expect(summarizeMedia([{ format: 'CD' }, { format: 'CD' }, { format: 'DVD-Video' }])).toBe('2×CD + DVD-Video')
    expect(summarizeMedia([{ format: null }])).toBe('Unknown format')
    expect(summarizeMedia([])).toBe('Unknown format')
  })
})

describe('mapSearchResponse', () => {
  const [rumours, collab] = mapSearchResponse(SAMPLE)

  it('maps the main fields', () => {
    expect(rumours).toEqual({
      mbid: 'f2a9d4f8-0000-4000-8000-000000000001',
      title: 'Rumours',
      artistCredit: 'Fleetwood Mac',
      artists: [{ mbid: 'a-1', name: 'Fleetwood Mac', sortName: 'Fleetwood Mac' }],
      year: 1977,
      country: 'US',
      label: 'Warner Bros. Records',
      catalogNumber: 'BSK 3010',
      barcode: '075992731317',
      format: 'vinyl_12',
      formatQty: 1,
      formatSummary: '12" Vinyl',
      releaseType: 'Album',
      coverUrl: 'https://coverartarchive.org/release/f2a9d4f8-0000-4000-8000-000000000001/front-250',
      score: 100,
    })
  })

  it('joins multi-artist credits and keeps sort names', () => {
    expect(collab.artistCredit).toBe('The Beatles & Björk')
    expect(collab.artists.map((a) => a.sortName)).toEqual(['Beatles, The', 'Björk'])
  })

  it('handles missing optional fields', () => {
    expect(collab).toMatchObject({
      year: 2001,
      country: null,
      label: null,
      catalogNumber: null,
      barcode: null,
      format: 'cd',
      formatQty: 3,
      formatSummary: '2×CD + DVD-Video',
      releaseType: null,
    })
  })

  it('returns [] for unexpected payloads', () => {
    expect(mapSearchResponse(null)).toEqual([])
    expect(mapSearchResponse({ releases: 'nope' })).toEqual([])
  })
})

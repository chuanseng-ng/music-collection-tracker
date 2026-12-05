import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke } } }))

const { lookupReleases } = await import('./lookup')

describe('lookupReleases', () => {
  beforeEach(() => invoke.mockReset())

  it('calls the musicbrainz-lookup function with the input as body', async () => {
    invoke.mockResolvedValue({ data: { candidates: [{ mbid: 'x' }] }, error: null })
    await expect(lookupReleases({ barcode: '036000291452' })).resolves.toEqual([{ mbid: 'x' }])
    expect(invoke).toHaveBeenCalledWith('musicbrainz-lookup', { body: { barcode: '036000291452' } })
  })

  it('returns [] when the function returns no candidates', async () => {
    invoke.mockResolvedValue({ data: {}, error: null })
    await expect(lookupReleases({ title: 'x' })).resolves.toEqual([])
  })

  it('throws a readable error when the function fails', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('FunctionsHttpError') })
    await expect(lookupReleases({ title: 'x' })).rejects.toThrow(
      'Lookup failed. Check your connection, or enter the details manually.',
    )
  })

  it('surfaces the server message on a 400 response', async () => {
    const context = new Response(JSON.stringify({ error: 'Invalid barcode' }), { status: 400 })
    invoke.mockResolvedValue({ data: null, error: Object.assign(new Error('FunctionsHttpError'), { context }) })
    await expect(lookupReleases({ barcode: '123' })).rejects.toThrow('Invalid barcode')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressionLibUrl, COVER_MAX_PX, hasExif, isHeicHeader, prepareCoverImage, validateImageInput } from './prepareImage'
import type { PrepareDeps } from './prepareImage'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function heicHeader(brand = 'heic'): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0, 0, 0, 0x18, ...ascii('ftyp'), ...ascii(brand), 0, 0, 0, 0])
}

function jpegWithExif(): Uint8Array<ArrayBuffer> {
  // SOI, APP1 (length 8 = 2 length bytes + "Exif\0\0"), SOS
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, ...ascii('Exif'), 0, 0, 0xff, 0xda, 0, 2])
}

function jpegWithoutExif(): Uint8Array<ArrayBuffer> {
  // SOI, APP0 JFIF (length 7 = 2 length bytes + "JFIF\0"), SOS
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x07, ...ascii('JFIF'), 0, 0xff, 0xda, 0, 2])
}

describe('validateImageInput', () => {
  it('accepts JPEG, PNG, WebP and HEIC', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']) {
      expect(validateImageInput(new File(['x'], 'a', { type }))).toEqual({ ok: true })
    }
  })
  it('accepts a .heic file with an empty MIME type (some iOS pickers)', () => {
    expect(validateImageInput(new File(['x'], 'IMG_0001.HEIC', { type: '' }))).toEqual({ ok: true })
  })
  it('rejects PDFs', () => {
    expect(validateImageInput(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).toMatchObject({ ok: false })
  })
  it('rejects files over 25 MB', () => {
    const big = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' })
    expect(validateImageInput(big)).toEqual({ ok: false, reason: 'That photo is over 25 MB. Choose a smaller one.' })
  })
})

describe('isHeicHeader', () => {
  it('detects HEIC brands', () => {
    expect(isHeicHeader(heicHeader('heic'))).toBe(true)
    expect(isHeicHeader(heicHeader('mif1'))).toBe(true)
  })
  it('rejects JPEG bytes and short input', () => {
    expect(isHeicHeader(jpegWithExif())).toBe(false)
    expect(isHeicHeader(new Uint8Array([1, 2, 3]))).toBe(false)
  })
})

describe('hasExif', () => {
  it('finds an APP1 Exif segment', () => {
    expect(hasExif(jpegWithExif())).toBe(true)
  })
  it('returns false for JPEG without Exif and for non-JPEG', () => {
    expect(hasExif(jpegWithoutExif())).toBe(false)
    expect(hasExif(heicHeader())).toBe(false)
  })
})

describe('prepareCoverImage', () => {
  function fakeDeps(): PrepareDeps {
    return {
      heicToJpeg: vi.fn(async () => new Blob(['converted'], { type: 'image/jpeg' })),
      compress: vi.fn(async () => new Blob(['small'], { type: 'image/jpeg' })),
    }
  }

  it('compresses a JPEG with the cover settings and returns cover.jpg', async () => {
    const deps = fakeDeps()
    const out = await prepareCoverImage(new File([jpegWithExif()], 'x.jpg', { type: 'image/jpeg' }), deps)
    expect(deps.heicToJpeg).not.toHaveBeenCalled()
    expect(deps.compress).toHaveBeenCalledWith(expect.any(File), {
      maxWidthOrHeight: COVER_MAX_PX,
      maxSizeMB: 0.4,
      initialQuality: 0.82,
      fileType: 'image/jpeg',
      useWebWorker: true,
      preserveExif: false,
      libURL: expect.any(String),
    })
    expect(out.name).toBe('cover.jpg')
    expect(out.type).toBe('image/jpeg')
  })

  it('loads the compression worker script from our own bundle, never a CDN', async () => {
    const deps = fakeDeps()
    await prepareCoverImage(new File([jpegWithExif()], 'x.jpg', { type: 'image/jpeg' }), deps)
    const options = vi.mocked(deps.compress).mock.calls[0][1]
    expect(options.libURL).toBe(compressionLibUrl())
    expect(options.libURL).toMatch(/browser-image-compression/)
    expect(options.libURL).not.toMatch(/jsdelivr|unpkg|cdn/i)
    // Absolute and same-origin: importScripts() inside the library's blob: worker cannot resolve a relative path.
    expect(new URL(options.libURL).origin).toBe(window.location.origin)
  })

  it('converts HEIC (detected by bytes, even with empty MIME) before compressing', async () => {
    const deps = fakeDeps()
    await prepareCoverImage(new File([heicHeader()], 'IMG.HEIC', { type: '' }), deps)
    expect(deps.heicToJpeg).toHaveBeenCalledOnce()
    expect(deps.compress).toHaveBeenCalledOnce()
  })

  it('throws the validation reason for unsupported files', async () => {
    await expect(
      prepareCoverImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }), fakeDeps()),
    ).rejects.toThrow(/JPEG, PNG, WebP or HEIC/)
  })
})

describe('module import', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not touch the DOM until a cover is prepared (libURL is resolved lazily)', async () => {
    vi.resetModules()
    vi.stubGlobal('document', undefined)
    await expect(import('./prepareImage')).resolves.toHaveProperty('prepareCoverImage')
  })
})

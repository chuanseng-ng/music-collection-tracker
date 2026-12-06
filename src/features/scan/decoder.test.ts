import { describe, expect, it } from 'vitest'
import { pickDecoderKind } from './decoder'

describe('pickDecoderKind', () => {
  it('uses zxing when BarcodeDetector is missing (iOS Safari, Firefox)', async () => {
    expect(await pickDecoderKind({})).toBe('zxing')
  })

  it('uses the native detector when it supports EAN-13 and UPC-A', async () => {
    const BarcodeDetector = { getSupportedFormats: async () => ['qr_code', 'ean_13', 'upc_a', 'ean_8'] }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('native')
  })

  it('uses zxing when the native detector lacks retail formats', async () => {
    const BarcodeDetector = { getSupportedFormats: async () => ['qr_code'] }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('zxing')
  })

  it('uses zxing when getSupportedFormats throws', async () => {
    const BarcodeDetector = {
      getSupportedFormats: async () => {
        throw new Error('boom')
      },
    }
    expect(await pickDecoderKind({ BarcodeDetector })).toBe('zxing')
  })
})

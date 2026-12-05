import { describe, expect, it } from 'vitest'
import { barcodeSearchVariants, normalizeBarcode } from './barcode.ts'

describe('normalizeBarcode', () => {
  it.each([
    ['4006381333931', '4006381333931', 'EAN-13'],
    ['036000291452', '036000291452', 'UPC-A'],
    ['96385074', '96385074', 'EAN-8'],
    ['0 36000 29145 2', '036000291452', 'UPC-A'],
    [' 4006381-333931 ', '4006381333931', 'EAN-13'],
  ])('accepts %s', (raw, code, kind) => {
    expect(normalizeBarcode(raw)).toEqual({ code, kind })
  })

  it.each([
    ['4006381333932', 'bad check digit'],
    ['12345', 'too short'],
    ['12345678901234', 'GTIN-14 not supported'],
    ['', 'empty'],
    ['abcdefghijklm', 'letters'],
  ])('rejects %s (%s)', (raw) => {
    expect(normalizeBarcode(raw)).toBeNull()
  })
})

describe('barcodeSearchVariants', () => {
  it('adds the EAN-13 form of a UPC-A code', () => {
    expect(barcodeSearchVariants('036000291452')).toEqual(['036000291452', '0036000291452'])
  })
  it('adds the UPC-A form of an EAN-13 starting with 0', () => {
    expect(barcodeSearchVariants('0036000291452')).toEqual(['0036000291452', '036000291452'])
  })
  it('returns EAN-13 codes not starting with 0 unchanged', () => {
    expect(barcodeSearchVariants('4006381333931')).toEqual(['4006381333931'])
  })
})

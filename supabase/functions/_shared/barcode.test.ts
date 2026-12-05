import { describe, expect, it } from 'vitest'
import { barcodeSearchVariants, expandUpcE, normalizeBarcode, normalizeDetected } from './barcode.ts'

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

describe('expandUpcE', () => {
  it.each([
    ['01234505', '012000003455', 'd6=0'],
    ['01234514', '012100003454', 'd6=1'],
    ['01234523', '012200003453', 'd6=2'],
    ['01234531', '012300000451', 'd6=3'],
    ['01234543', '012340000053', 'd6=4'],
    ['01234558', '012345000058', 'd6=5'],
    ['01234565', '012345000065', 'd6=6'],
    ['01234572', '012345000072', 'd6=7'],
    ['01234589', '012345000089', 'd6=8'],
    ['01234596', '012345000096', 'd6=9'],
    ['11234502', '112000003452', 'number system 1'],
  ])('expands %s to %s (%s)', (e, a) => {
    expect(expandUpcE(e)).toBe(a)
  })

  it.each([
    ['01234566', 'bad check digit'],
    ['21234565', 'number system 2'],
    ['0123456', 'too short'],
    ['012345650', 'too long'],
    ['0123456a', 'letters'],
  ])('rejects %s (%s)', (raw) => {
    expect(expandUpcE(raw)).toBeNull()
  })
})

describe('normalizeDetected', () => {
  it('expands UPC-E in any format spelling', () => {
    expect(normalizeDetected('01234565', 'upc_e')).toBe('012345000065')
    expect(normalizeDetected('01234565', 'UPCE')).toBe('012345000065')
    expect(normalizeDetected('01234565', 'UPC-E')).toBe('012345000065')
  })
  it('treats other 8-digit codes as EAN-8', () => {
    expect(normalizeDetected('96385074', 'ean_8')).toBe('96385074')
  })
  it('validates other formats with normalizeBarcode', () => {
    expect(normalizeDetected('4006381333931', 'ean_13')).toBe('4006381333931')
    expect(normalizeDetected('4006381333932', 'ean_13')).toBeNull()
  })
  it('returns null for an invalid UPC-E', () => {
    expect(normalizeDetected('01234566', 'upc_e')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { barcodeSearchVariants, expandUpcE, normalizeBarcode, normalizeDetected } from '../src/shared/barcode'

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
  it('does not reinterpret an invalid 8-digit UPC-E as EAN-8', () => {
    // Number system 2 is not UPC-E, but 21234569 has a valid EAN-8 check digit.
    expect(normalizeBarcode('21234569')).toEqual({ code: '21234569', kind: 'EAN-8' })
    expect(normalizeDetected('21234569', 'upc_e')).toBeNull()
  })
  it('accepts a UPC-E read the decoder already expanded to UPC-A or EAN-13', () => {
    expect(normalizeDetected('012345000065', 'upc_e')).toBe('012345000065')
    expect(normalizeDetected('0 12345 00006 5', 'UPC-E')).toBe('012345000065')
    expect(normalizeDetected('0012345000065', 'upc_e')).toBe('0012345000065')
    expect(normalizeDetected('012345000066', 'upc_e')).toBeNull()
  })
  it('expands a bare 6-digit UPC-E body as number system 0 with a computed check digit', () => {
    expect(normalizeDetected('123456', 'upc_e')).toBe('012345000065')
    expect(normalizeDetected('123455', 'upc_e')).toBe('012345000058')
    expect(normalizeDetected('123450', 'upc_e')).toBe('012000003455')
  })
  it('rejects other UPC-E lengths', () => {
    expect(normalizeDetected('1234565', 'upc_e')).toBeNull()
    expect(normalizeDetected('12345', 'upc_e')).toBeNull()
  })
})

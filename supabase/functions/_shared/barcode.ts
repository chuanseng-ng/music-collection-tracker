export type BarcodeKind = 'EAN-13' | 'UPC-A' | 'EAN-8'

const KIND_BY_LENGTH: Record<number, BarcodeKind> = { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13' }

/** GTIN check digit: weights 3,1,3,1… starting from the rightmost data digit. */
function hasValidCheckDigit(digits: string): boolean {
  const nums = [...digits].map(Number)
  const check = nums.pop()
  let sum = 0
  let weight = 3
  for (let i = nums.length - 1; i >= 0; i--) {
    sum += nums[i] * weight
    weight = weight === 3 ? 1 : 3
  }
  return (10 - (sum % 10)) % 10 === check
}

/**
 * Strips spaces/dashes and validates EAN-13, UPC-A or EAN-8.
 * UPC-E (8 digits, compressed) is not supported: its check digit is computed on the
 * expanded form, so it would be rejected here and the user falls back to search/manual.
 */
export function normalizeBarcode(raw: string): { code: string; kind: BarcodeKind } | null {
  const code = raw.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(code)) return null
  const kind = KIND_BY_LENGTH[code.length]
  if (!kind || !hasValidCheckDigit(code)) return null
  return { code, kind }
}

/** MusicBrainz stores barcodes as printed; a UPC-A may be stored as its 13-digit EAN form or vice versa. */
export function barcodeSearchVariants(code: string): string[] {
  if (code.length === 12) return [code, `0${code}`]
  if (code.length === 13 && code.startsWith('0')) return [code, code.slice(1)]
  return [code]
}

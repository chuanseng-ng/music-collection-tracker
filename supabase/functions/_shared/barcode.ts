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
 * An 8-digit code here is always treated as EAN-8. A scanned UPC-E must be expanded first
 * with `expandUpcE` (see `normalizeDetected`), because its check digit covers the expanded form.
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

/** Expands an 8-digit UPC-E (number system 0 or 1) to its 12-digit UPC-A form, or null if invalid. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null
  const system = code[0]
  const d = code.slice(1, 7)
  const check = code[7]
  let body: string
  switch (d[5]) {
    case '0':
    case '1':
    case '2':
      body = `${d[0]}${d[1]}${d[5]}00` + `00${d[2]}${d[3]}${d[4]}`
      break
    case '3':
      body = `${d.slice(0, 3)}00` + `000${d[3]}${d[4]}`
      break
    case '4':
      body = `${d.slice(0, 4)}0` + `0000${d[4]}`
      break
    default:
      body = d.slice(0, 5) + `0000${d[5]}`
  }
  const upcA = `${system}${body}${check}`
  return hasValidCheckDigit(upcA) ? upcA : null
}

/**
 * Turns a decoded value plus its reported format into a normalised, checksum-valid code.
 * UPC-E reads are expanded to UPC-A; everything else goes through `normalizeBarcode`.
 */
export function normalizeDetected(text: string, format: string): string | null {
  const f = format.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (f === 'UPCE') return expandUpcE(text.replace(/[\s-]/g, ''))
  return normalizeBarcode(text)?.code ?? null
}

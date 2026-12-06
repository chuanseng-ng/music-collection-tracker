export type BarcodeKind = 'EAN-13' | 'UPC-A' | 'EAN-8'

const KIND_BY_LENGTH: Record<number, BarcodeKind> = { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13' }

/** GTIN check digit for the data digits (all but the check): weights 3,1,3,1… from the right. */
function computeCheckDigit(data: string): string {
  let sum = 0
  let weight = 3
  for (let i = data.length - 1; i >= 0; i--) {
    sum += Number(data[i]) * weight
    weight = weight === 3 ? 1 : 3
  }
  return String((10 - (sum % 10)) % 10)
}

function hasValidCheckDigit(digits: string): boolean {
  return computeCheckDigit(digits.slice(0, -1)) === digits.slice(-1)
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

/** The 11 data digits of the UPC-A that a UPC-E number system + 6-digit body expands to. */
function expandUpcEData(system: string, d: string): string {
  switch (d[5]) {
    case '0':
    case '1':
    case '2':
      return `${system}${d[0]}${d[1]}${d[5]}00` + `00${d[2]}${d[3]}${d[4]}`
    case '3':
      return `${system}${d.slice(0, 3)}00` + `000${d[3]}${d[4]}`
    case '4':
      return `${system}${d.slice(0, 4)}0` + `0000${d[4]}`
    default:
      return `${system}${d.slice(0, 5)}` + `0000${d[5]}`
  }
}

/** Expands an 8-digit UPC-E (number system 0 or 1) to its 12-digit UPC-A form, or null if invalid. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null
  const upcA = expandUpcEData(code[0], code.slice(1, 7)) + code[7]
  return hasValidCheckDigit(upcA) ? upcA : null
}

/**
 * Turns a decoded value plus its reported format into a normalised, checksum-valid code.
 * UPC-E reads are expanded to UPC-A; everything else goes through `normalizeBarcode`.
 *
 * Decoders differ in what they return for UPC-E, so a UPC-E read accepts:
 * - 8 digits (number system + 6-digit body + check): expanded with `expandUpcE`. Never
 *   reinterpreted as EAN-8 when invalid.
 * - 6 digits (body only): number system 0 assumed, check digit computed.
 * - 12 or 13 digits (already expanded to UPC-A / EAN-13): validated with `normalizeBarcode`.
 */
export function normalizeDetected(text: string, format: string): string | null {
  const f = format.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (f !== 'UPCE') return normalizeBarcode(text)?.code ?? null

  const digits = text.replace(/[\s-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  switch (digits.length) {
    case 8:
      return expandUpcE(digits)
    case 6: {
      const data = expandUpcEData('0', digits)
      return data + computeCheckDigit(data)
    }
    case 12:
    case 13:
      return normalizeBarcode(digits)?.code ?? null
    default:
      return null
  }
}

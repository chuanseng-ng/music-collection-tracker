export type DecoderKind = 'native' | 'zxing'

export interface BarcodeDecoder {
  decode(image: ImageData): Promise<string[]>
}

type NativeDetectorInstance = { detect(image: ImageData): Promise<Array<{ rawValue: string }>> }
type NativeDetectorCtor = {
  new (options: { formats: string[] }): NativeDetectorInstance
  getSupportedFormats(): Promise<string[]>
}

/** The subset of `globalThis` we look at. Kept minimal so tests can fake it. */
export type DetectorGlobal = { BarcodeDetector?: { getSupportedFormats(): Promise<string[]> } }

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

export async function pickDecoderKind(g: DetectorGlobal): Promise<DecoderKind> {
  if (!g.BarcodeDetector) return 'zxing'
  try {
    const formats = await g.BarcodeDetector.getSupportedFormats()
    return formats.includes('ean_13') && formats.includes('upc_a') ? 'native' : 'zxing'
  } catch {
    return 'zxing'
  }
}

export async function createDecoder(kind: DecoderKind): Promise<BarcodeDecoder> {
  if (kind === 'native') {
    const Ctor = (globalThis as unknown as { BarcodeDetector: NativeDetectorCtor }).BarcodeDetector
    const detector = new Ctor({ formats: NATIVE_FORMATS })
    return {
      async decode(image) {
        const results = await detector.detect(image)
        return results.map((r) => r.rawValue)
      },
    }
  }

  // Loaded lazily so the WASM is only fetched when needed. Bundled (no CDN).
  const { readBarcodes, prepareZXingModule } = await import('zxing-wasm/reader')
  const { default: wasmUrl } = await import('zxing-wasm/reader/zxing_reader.wasm?url')
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
    },
  })
  return {
    async decode(image) {
      const results = await readBarcodes(image, {
        formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      })
      return results.filter((r) => r.isValid).map((r) => r.text)
    },
  }
}

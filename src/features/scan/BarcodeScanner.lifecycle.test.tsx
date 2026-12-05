import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const decode = vi.fn<() => Promise<Array<{ text: string; format: string }>>>()
const createDecoder = vi.fn(async () => ({ decode }))

vi.mock('./decoder', () => ({
  pickDecoderKind: async () => 'zxing',
  createDecoder: () => createDecoder(),
}))

import { BarcodeScanner } from './BarcodeScanner'

function fakeStream() {
  const stop = vi.fn()
  const stream = { getTracks: () => [{ stop }, { stop }] } as unknown as MediaStream
  return { stream, stop }
}

describe('BarcodeScanner camera lifecycle', () => {
  let stop: ReturnType<typeof vi.fn>
  let getUserMedia: ReturnType<typeof vi.fn>

  beforeEach(() => {
    decode.mockReset()
    createDecoder.mockClear()
    const f = fakeStream()
    stop = f.stop
    getUserMedia = vi.fn(async () => f.stream)
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { value: 4, configurable: true })
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { value: 4, configurable: true })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage: vi.fn(),
          getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(64), width: 4, height: 4 })),
        }) as unknown as CanvasRenderingContext2D,
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'mediaDevices')
  })

  it('stops the camera tracks on unmount', async () => {
    decode.mockResolvedValue([])
    const { unmount } = render(<BarcodeScanner onDetected={vi.fn()} />)
    await screen.findByText('Point the camera at the barcode')
    expect(stop).not.toHaveBeenCalled()
    unmount()
    expect(stop).toHaveBeenCalled()
  })

  it('stops the tracks and shows the fallback when decoding throws', async () => {
    decode.mockRejectedValue(new Error('boom'))
    render(<BarcodeScanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/camera isn't available/i)).toBeInTheDocument()
    expect(stop).toHaveBeenCalled()
    expect(screen.getByLabelText('Barcode digits')).toBeInTheDocument()
  })

  it('calls onDetected once with the normalised code and stops the tracks', async () => {
    decode.mockResolvedValue([{ text: '4006381333931', format: 'EAN13' }])
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('4006381333931'))
    expect(onDetected).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalled()
  })

  it('expands a UPC-E read from the camera', async () => {
    decode.mockResolvedValue([{ text: '01234565', format: 'UPC-E' }])
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('012345000065'))
  })

  it('does not report a detection that resolves after unmount', async () => {
    let resolve!: (v: Array<{ text: string; format: string }>) => void
    decode.mockReturnValue(new Promise((r) => (resolve = r)))
    const onDetected = vi.fn()
    const { unmount } = render(<BarcodeScanner onDetected={onDetected} />)
    await waitFor(() => expect(decode).toHaveBeenCalled())
    unmount()
    await act(async () => resolve([{ text: '4006381333931', format: 'EAN13' }]))
    expect(onDetected).not.toHaveBeenCalled()
  })

  it('stops the stream and falls back when the video cannot play', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('no play'))
    render(<BarcodeScanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/camera isn't available/i)).toBeInTheDocument()
    expect(stop).toHaveBeenCalled()
  })

  it('shows reading status for a photo and reuses one decoder', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close }))
    decode.mockResolvedValue([{ text: '4006381333931', format: 'EAN13' }])
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    const input = await screen.findByLabelText('Photo of the barcode')
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    await userEvent.upload(input, file)
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith('4006381333931'))
    await userEvent.upload(input, file)
    await waitFor(() => expect(onDetected).toHaveBeenCalledTimes(2))
    expect(createDecoder).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(2)
    vi.unstubAllGlobals()
  })
})

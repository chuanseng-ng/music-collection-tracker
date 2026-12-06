import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BarcodeScanner } from './BarcodeScanner'

describe('BarcodeScanner without a camera', () => {
  it('explains the camera is unavailable and offers manual entry', async () => {
    render(<BarcodeScanner onDetected={vi.fn()} />)
    expect(await screen.findByText(/camera isn't available/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Barcode digits')).toBeInTheDocument()
    expect(screen.getByLabelText('Photo of the barcode')).toBeInTheDocument()
  })

  it('calls onDetected with the normalised code for valid manual entry', async () => {
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await userEvent.type(await screen.findByLabelText('Barcode digits'), '0 36000 29145 2')
    await userEvent.click(screen.getByRole('button', { name: 'Use barcode' }))
    expect(onDetected).toHaveBeenCalledWith('036000291452')
  })

  it('shows an error and does not call onDetected for an invalid code', async () => {
    const onDetected = vi.fn()
    render(<BarcodeScanner onDetected={onDetected} />)
    await userEvent.type(await screen.findByLabelText('Barcode digits'), '4006381333932')
    await userEvent.click(screen.getByRole('button', { name: 'Use barcode' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/doesn't look like a valid barcode/i)
    expect(onDetected).not.toHaveBeenCalled()
  })
})

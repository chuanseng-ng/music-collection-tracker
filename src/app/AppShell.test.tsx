import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from './routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
}

describe('AppShell', () => {
  it('shows the app name and main navigation', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: 'Music Collection Tracker' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Collection')
    expect(nav).toHaveTextContent('Add')
  })

  it('renders the collection page at /', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Your collection' })).toBeInTheDocument()
  })

  it('renders the add page at /add', () => {
    renderAt('/add')
    expect(screen.getByRole('heading', { level: 1, name: 'Add a record' })).toBeInTheDocument()
  })

  it.each([
    ['/spike/scan', 'Spike: barcode scanning'],
    ['/spike/photo', 'Spike: cover photo preparation'],
    ['/spike/lookup', 'Spike: MusicBrainz lookup'],
    ['/spike/cloudflare', 'Spike: Cloudflare'],
  ])('lazy-loads the spike page at %s', async (path, heading) => {
    renderAt(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  })

  it('shows a loading message, not a blank page, while a lazy route loads on first visit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      renderAt('/spike/scan')
      expect(screen.getByRole('status')).toHaveTextContent('Loading…')
      expect(await screen.findByRole('heading', { level: 1, name: 'Spike: barcode scanning' })).toBeInTheDocument()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('keeps the spike pages out of the main chunk (lazy routes)', () => {
    const spikes = (routes[0].children ?? []).filter((r) => r.path?.startsWith('spike/'))
    expect(spikes).toHaveLength(4)
    for (const route of spikes) {
      expect(route.lazy, route.path).toBeTypeOf('function')
      expect(route.element, route.path).toBeUndefined()
    }
  })

  it('renders a not-found page for unknown paths', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })
})

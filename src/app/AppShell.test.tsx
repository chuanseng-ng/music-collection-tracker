import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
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

  it('renders a not-found page for unknown paths', () => {
    renderAt('/nope')
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })
})

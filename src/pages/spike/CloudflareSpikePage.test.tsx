import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareCoverImage } from '../../features/photos/prepareImage'
import { CloudflareSpikePage } from './CloudflareSpikePage'

vi.mock('../../features/photos/prepareImage', () => ({ prepareCoverImage: vi.fn() }))

type Handler = (init?: RequestInit) => Response
const fetchMock = vi.fn<typeof fetch>()

/** Routes mocked fetch calls by "METHOD path". Unknown calls fail the test. */
function mockApi(handlers: Record<string, Handler>) {
  fetchMock.mockImplementation(async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${String(input)}`
    const handler = handlers[key]
    if (!handler) throw new Error(`unexpected fetch: ${key}`)
    return handler(init)
  })
  vi.stubGlobal('fetch', fetchMock)
}

const signedIn = { 'GET /api/me': () => Response.json({ email: 'owner@example.com', userId: 'u1' }) }

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

describe('CloudflareSpikePage', () => {
  it('shows who is signed in, from /api/me', async () => {
    mockApi(signedIn)
    render(<CloudflareSpikePage />)
    expect(await screen.findByText('Signed in as owner@example.com')).toBeInTheDocument()
    expect(screen.getByText('Display mode: browser tab')).toBeInTheDocument()
  })

  it('offers "Sign in again" when Access redirects an expired session', async () => {
    fetchMock.mockResolvedValue({ type: 'opaqueredirect', status: 0, ok: false } as Response)
    vi.stubGlobal('fetch', fetchMock)
    render(<CloudflareSpikePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Your sign-in has expired.')
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument()
  })

  it('explains a rejected token (401 from the Worker) without the "Sign in again" loop', async () => {
    mockApi({ 'GET /api/me': () => Response.json({ error: 'unauthenticated' }, { status: 401 }) })
    render(<CloudflareSpikePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server rejected your sign-in (check Access settings). See Workers Logs: access_auth_failed',
    )
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument()
  })

  it('shows a 401 that is not from the Worker (e.g. from Access itself) as a plain error', async () => {
    mockApi({ 'GET /api/me': () => new Response('Unauthorized', { status: 401 }) })
    render(<CloudflareSpikePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed (401: http_error)')
  })

  it('lets the same photo be picked again after a failed upload', async () => {
    localStorage.setItem('cf-spike-item-id', 'item-1')
    vi.mocked(prepareCoverImage).mockResolvedValue(new File(['jpeg'], 'cover.jpg', { type: 'image/jpeg' }))
    let calls = 0
    mockApi({
      ...signedIn,
      'PUT /api/items/item-1/photo': () =>
        ++calls === 1
          ? Response.json({ error: 'too_large' }, { status: 413 })
          : Response.json({ etag: '"v1"' }, { status: 201 }),
    })
    render(<CloudflareSpikePage />)
    const input = screen.getByLabelText('Cover photo') as HTMLInputElement
    await userEvent.upload(input, new File(['raw'], 'a.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('too_large')
    expect(input.value).toBe('')
  })

  it('creates a test item and remembers it', async () => {
    mockApi({ ...signedIn, 'POST /api/spike/items': () => Response.json({ id: 'item-1' }, { status: 201 }) })
    render(<CloudflareSpikePage />)
    await userEvent.click(screen.getByRole('button', { name: 'Create test item' }))
    expect(await screen.findByText('Test item: item-1')).toBeInTheDocument()
    expect(localStorage.getItem('cf-spike-item-id')).toBe('item-1')
  })

  it('prepares the chosen photo, uploads it, then shows it from the Worker', async () => {
    localStorage.setItem('cf-spike-item-id', 'item-1')
    const prepared = new File(['jpeg'], 'cover.jpg', { type: 'image/jpeg' })
    vi.mocked(prepareCoverImage).mockResolvedValue(prepared)
    let uploadedBody: unknown = null
    mockApi({
      ...signedIn,
      'PUT /api/items/item-1/photo': (init) => {
        uploadedBody = init?.body
        return Response.json({ etag: '"v1"' }, { status: 201 })
      },
    })
    render(<CloudflareSpikePage />)

    const original = new File(['raw'], 'IMG_0001.HEIC', { type: 'image/heic' })
    await userEvent.upload(screen.getByLabelText('Cover photo'), original)

    const img = await screen.findByRole('img', { name: 'Uploaded cover, loaded back through the Worker' })
    expect(img).toHaveAttribute('src', '/api/items/item-1/photo?v=%22v1%22')
    expect(prepareCoverImage).toHaveBeenCalledWith(original)
    expect(uploadedBody).toBe(prepared)
    expect(localStorage.getItem('cf-spike-photo-version')).toBe('"v1"')
  })

  it('shows the Worker error when an upload is refused', async () => {
    localStorage.setItem('cf-spike-item-id', 'item-1')
    vi.mocked(prepareCoverImage).mockResolvedValue(new File(['jpeg'], 'cover.jpg', { type: 'image/jpeg' }))
    mockApi({
      ...signedIn,
      'PUT /api/items/item-1/photo': () => Response.json({ error: 'too_large' }, { status: 413 }),
    })
    render(<CloudflareSpikePage />)
    await userEvent.upload(screen.getByLabelText('Cover photo'), new File(['raw'], 'a.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed (413: too_large)')
  })
})

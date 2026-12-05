import type { RouteObject } from 'react-router'
import { AddPage } from '../pages/AddPage'
import { CollectionPage } from '../pages/CollectionPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { AppShell } from './AppShell'

// Spike pages pull in zxing, supabase-js and the image libraries, so they load on demand
// (react-router `lazy`) to keep them out of the main chunk.

/** Shown on a first visit straight to a lazy route, while its chunk loads (instead of a blank page). */
function RouteLoading() {
  return (
    <p role="status" className="mx-auto max-w-6xl px-4 py-6 font-display text-xl text-ink">
      Loading…
    </p>
  )
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    HydrateFallback: RouteLoading,
    children: [
      { index: true, element: <CollectionPage /> },
      { path: 'add', element: <AddPage /> },
      {
        path: 'spike/scan',
        lazy: async () => ({ Component: (await import('../pages/spike/ScanSpikePage')).ScanSpikePage }),
      },
      {
        path: 'spike/photo',
        lazy: async () => ({ Component: (await import('../pages/spike/PhotoSpikePage')).PhotoSpikePage }),
      },
      {
        path: 'spike/lookup',
        lazy: async () => ({ Component: (await import('../pages/spike/LookupSpikePage')).LookupSpikePage }),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

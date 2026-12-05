import type { RouteObject } from 'react-router'
import { AddPage } from '../pages/AddPage'
import { CollectionPage } from '../pages/CollectionPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { AppShell } from './AppShell'
import { RouteLoading } from './RouteLoading'

// Spike pages pull in zxing, supabase-js and the image libraries, so they load on demand
// (react-router `lazy`) to keep them out of the main chunk.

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
      {
        path: 'spike/cloudflare',
        lazy: async () => ({ Component: (await import('../pages/spike/CloudflareSpikePage')).CloudflareSpikePage }),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

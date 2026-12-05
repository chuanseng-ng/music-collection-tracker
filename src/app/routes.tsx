import type { RouteObject } from 'react-router'
import { AddPage } from '../pages/AddPage'
import { CollectionPage } from '../pages/CollectionPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { LookupSpikePage } from '../pages/spike/LookupSpikePage'
import { PhotoSpikePage } from '../pages/spike/PhotoSpikePage'
import { ScanSpikePage } from '../pages/spike/ScanSpikePage'
import { AppShell } from './AppShell'

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <CollectionPage /> },
      { path: 'add', element: <AddPage /> },
      { path: 'spike/scan', element: <ScanSpikePage /> },
      { path: 'spike/photo', element: <PhotoSpikePage /> },
      { path: 'spike/lookup', element: <LookupSpikePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

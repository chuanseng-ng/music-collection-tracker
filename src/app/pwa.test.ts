import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import manifestText from '../../public/manifest.webmanifest?raw'

const doc = new DOMParser().parseFromString(indexHtml, 'text/html')
const manifest = JSON.parse(manifestText) as {
  name: string
  short_name: string
  start_url: string
  display: string
  icons: Array<{ src: string; sizes: string; type: string }>
}

describe('installable PWA (Cloudflare spike)', () => {
  it('links the manifest with credentials, so the request carries the Access cookie', () => {
    const link = doc.querySelector('link[rel="manifest"]')
    expect(link?.getAttribute('href')).toBe('/manifest.webmanifest')
    expect(link?.getAttribute('crossorigin')).toBe('use-credentials')
  })

  it('has the Apple standalone meta tags and touch icon', () => {
    const meta = (name: string) => doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content')
    expect(meta('apple-mobile-web-app-capable')).toBe('yes')
    expect(meta('apple-mobile-web-app-title')).toBe('Records')
    expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe('/icons/apple-touch-icon.png')
  })

  it('opens standalone on the spike page, with 192 and 512 px icons', () => {
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/spike/cloudflare')
    expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512'])
    for (const icon of manifest.icons) expect(icon.src).toMatch(/^\/icons\/icon-\d+\.png$/)
  })
})

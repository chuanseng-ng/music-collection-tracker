// Writes the PWA icons for the Cloudflare spike: a black record with a maroon label on mustard.
// Run once with `node scripts/make-spike-icons.mjs`; the PNGs are committed. Node 22+ (zlib.crc32).
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const MUSTARD = [0xe0, 0xa9, 0x3b]
const INK = [0x2b, 0x1d, 0x14]
const MAROON = [0x7a, 0x2e, 0x2e]

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function colourAt(x, y, size) {
  const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / size
  if (r < 0.03) return MUSTARD
  if (r < 0.16) return MAROON
  if (r < 0.42) return INK
  return MUSTARD
}

function png(size) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: RGB
  const rows = Buffer.alloc(size * (1 + size * 3))
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3) // first byte of each row: filter 0
    for (let x = 0; x < size; x++) rows.set(colourAt(x, y, size), row + 1 + x * 3)
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

mkdirSync('public/icons', { recursive: true })
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(`public/icons/${name}`, png(size))
  console.log(`wrote public/icons/${name} (${size}x${size})`)
}

import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

function readTokens(): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const m of css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[m[1]] = m[2]
  return tokens
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Every text/background pair the UI is allowed to use (contrast is symmetric).
const TEXT_PAIRS: Array<[text: string, background: string]> = [
  ['ink', 'paper'],
  ['ink', 'paper-dark'],
  ['ink', 'mustard'],
  ['paper', 'teal'],
  ['paper', 'maroon'],
  ['paper', 'ink'],
]

describe('theme colour contrast', () => {
  const tokens = readTokens()
  it.each(TEXT_PAIRS)('%s on %s meets WCAG AA (4.5:1)', (text, bg) => {
    expect(tokens[text], `missing --color-${text}`).toBeDefined()
    expect(tokens[bg], `missing --color-${bg}`).toBeDefined()
    expect(contrast(tokens[text], tokens[bg])).toBeGreaterThanOrEqual(4.5)
  })
})

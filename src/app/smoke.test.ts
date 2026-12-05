import { describe, expect, it } from 'vitest'

describe('test harness', () => {
  it('runs with jsdom and jest-dom matchers', () => {
    document.body.innerHTML = '<p>hello</p>'
    expect(document.querySelector('p')).toHaveTextContent('hello')
  })
})

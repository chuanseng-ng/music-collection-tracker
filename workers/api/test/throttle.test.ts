import { describe, expect, it } from 'vitest'
import { createThrottle } from '../src/lookup/throttle'

function fakeClock() {
  let t = 0
  const sleeps: number[] = []
  return {
    sleeps,
    advance: (ms: number) => {
      t += ms
    },
    deps: {
      now: () => t,
      sleep: (ms: number) => {
        sleeps.push(ms)
        return Promise.resolve()
      },
    },
  }
}

describe('createThrottle', () => {
  it('does not wait on the first call', async () => {
    const clock = fakeClock()
    await createThrottle(1100, clock.deps)()
    expect(clock.sleeps).toEqual([0])
  })

  it('spaces concurrent calls at least 1100 ms apart', async () => {
    const clock = fakeClock()
    const throttle = createThrottle(1100, clock.deps)
    await Promise.all([throttle(), throttle(), throttle()])
    expect(clock.sleeps).toEqual([0, 1100, 2200])
  })

  it('does not wait when the last call was long ago', async () => {
    const clock = fakeClock()
    const throttle = createThrottle(1100, clock.deps)
    await throttle()
    clock.advance(5000)
    await throttle()
    expect(clock.sleeps).toEqual([0, 0])
  })
})

export interface ThrottleDeps {
  now(): number
  sleep(ms: number): Promise<void>
}

const realDeps: ThrottleDeps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Returns a function that resolves once the caller's slot (≥ minIntervalMs after the previous one) arrives. */
export function createThrottle(minIntervalMs: number, deps: ThrottleDeps = realDeps): () => Promise<void> {
  let last = Number.NEGATIVE_INFINITY
  return async () => {
    // Reserve the slot synchronously so concurrent callers queue behind each other.
    const slot = Math.max(deps.now(), last + minIntervalMs)
    last = slot
    await deps.sleep(slot - deps.now())
  }
}

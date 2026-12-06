/** Shown on a first visit straight to a lazy route, while its chunk loads (instead of a blank page). */
export function RouteLoading() {
  return (
    <p role="status" className="mx-auto max-w-6xl px-4 py-6 font-display text-xl text-ink">
      Loading…
    </p>
  )
}

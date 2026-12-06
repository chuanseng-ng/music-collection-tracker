import { NavLink, Outlet } from 'react-router'

function navClass({ isActive }: { isActive: boolean }): string {
  const base = 'rounded border-2 border-ink px-3 py-1 font-display'
  return isActive ? `${base} bg-ink text-paper` : `${base} bg-paper text-ink hover:bg-paper-dark`
}

export function AppShell() {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="border-b-4 border-ink bg-mustard">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <NavLink to="/" className="font-display text-2xl tracking-wide">
            Music Collection Tracker
          </NavLink>
          <nav aria-label="Main" className="flex gap-2">
            <NavLink to="/" end className={navClass}>
              Collection
            </NavLink>
            <NavLink to="/add" className={navClass}>
              Add
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}

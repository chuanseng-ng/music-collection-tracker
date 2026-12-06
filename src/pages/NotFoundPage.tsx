import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <section>
      <h1 className="font-display text-3xl">Page not found</h1>
      <p className="mt-2">
        That groove doesn't exist. <Link className="underline" to="/">Back to your collection</Link>
      </p>
    </section>
  )
}

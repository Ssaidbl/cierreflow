import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <h1 className="text-2xl font-semibold">No encontramos esta página</h1>
      <p className="max-w-md text-muted-foreground">
        Es posible que el enlace esté incompleto o que la página todavía no exista.
      </p>
      <Link
        to="/"
        className="text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        Volver al inicio
      </Link>
    </main>
  )
}

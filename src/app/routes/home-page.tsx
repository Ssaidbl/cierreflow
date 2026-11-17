export function HomePage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-6 text-center text-foreground">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">CierreFlow</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        Clientes, oportunidades de venta y tareas de tu negocio en un solo lugar.
      </p>
      <p className="rounded-full border px-4 py-1.5 text-sm text-muted-foreground">
        Próximamente: registro e inicio de sesión
      </p>
    </main>
  )
}

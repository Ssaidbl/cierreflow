import { Spinner } from '@/components/ui/spinner'

export function FullPageLoader({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div
      className="flex min-h-svh items-center justify-center gap-3 text-muted-foreground"
      aria-live="polite"
    >
      <Spinner className="size-5" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

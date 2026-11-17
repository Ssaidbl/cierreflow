import { TriangleAlertIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { toUserMessage } from '@/lib/errors'

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex min-h-[50svh] flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <TriangleAlertIcon className="size-8 text-destructive" aria-hidden="true" />
      <p className="font-medium">No pudimos cargar esta información.</p>
      <p className="max-w-md text-sm text-muted-foreground">{toUserMessage(error)}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Intentar de nuevo
        </Button>
      )}
    </div>
  )
}

import { splitTemplateBody } from '@/features/message-templates/preview'
import { cn } from '@/lib/utils'

/** El texto de una plantilla con sus variables ({nombre}, {monto}…) como etiquetas pequeñas. */
export function TemplateBodyPreview({ body, className }: { body: string; className?: string }) {
  return (
    <p className={cn('text-sm break-words whitespace-pre-line text-muted-foreground', className)}>
      {splitTemplateBody(body).map((part, index) =>
        part.kind === 'text' ? (
          <span key={index}>{part.text}</span>
        ) : (
          <code
            key={index}
            className="rounded-sm bg-sky-soft px-1 py-px font-mono text-xs text-sky-ink"
          >
            {`{${part.key}}`}
          </code>
        ),
      )}
    </p>
  )
}

import { cn } from '@/lib/utils'

const TONES = {
  sky: 'bg-sky',
  success: 'bg-success',
  danger: 'bg-danger',
  neutral: 'bg-foreground/70',
} as const

/**
 * Barra de proporción. Es decorativa (aria-hidden): el número que representa siempre va escrito al lado,
 * así que la barra nunca es la única forma de leer el dato.
 */
export function ProgressBar({
  value,
  max,
  tone = 'sky',
  className,
}: {
  value: number
  max: number
  tone?: keyof typeof TONES
  className?: string
}) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  return (
    <div
      aria-hidden="true"
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-track', className)}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width]',
          TONES[tone],
          share === 0 && 'hidden',
        )}
        style={{ width: `${share * 100}%` }}
      />
    </div>
  )
}

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { SceneSprite, type SceneName } from '@/components/shared/landscape'

/**
 * Estado vacío: explica qué pasa y qué hacer a continuación. Con `scene` muestra la ilustración del módulo
 * (solo cuando todavía no hay nada registrado; para "sin resultados" basta el ícono).
 */
export function EmptyState({
  icon: Icon,
  scene,
  title,
  description,
  action,
}: {
  icon: LucideIcon
  scene?: SceneName
  title: string
  description: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-12 text-center">
      {scene ? (
        <SceneSprite scene={scene} zoom={2} className="mb-2" />
      ) : (
        <div className="flex size-12 items-center justify-center rounded-full border bg-card shadow-xs">
          <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
        </div>
      )}
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="max-w-md text-sm text-pretty text-muted-foreground">{description}</div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

import { useRef, useState } from 'react'

import type { Task, TaskTarget } from '@/features/tasks/api'
import { TaskFormSheet, type TaskSheetMode } from '@/features/tasks/components/task-form-sheet'
import { useReturnFocus } from '@/hooks/use-return-focus'

/**
 * Un solo panel de "Nueva tarea" / "Editar tarea" por pantalla. Lo abren varios botones (sin SheetTrigger): al
 * cerrarse (Escape, X, Cancelar o después de guardar), el foco vuelve al botón que lo abrió. Si ese botón ya no
 * está (la tarea salió de la vista, el estado vacío se cambió por la lista), va a la lista donde estaba el botón
 * (si sigue ahí y es enfocable: `tabIndex={-1}`), a lo que dé `fallback` o, al final, al título de la pantalla.
 */
export function useTaskSheet(organizationId: string, fallback?: () => HTMLElement | null) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<TaskSheetMode>({ kind: 'create', target: null })
  const openerList = useRef<HTMLElement | null>(null)
  const returnFocus = useReturnFocus(() =>
    openerList.current?.isConnected ? openerList.current : (fallback?.() ?? null),
  )

  function remember(opener: HTMLElement | null) {
    returnFocus.remember(opener)
    openerList.current = opener?.closest<HTMLElement>('ul[tabindex="-1"]') ?? null
  }

  return {
    /** `opener`: el botón que lo abre (event.currentTarget). */
    openCreate: (
      opener: HTMLElement | null,
      target: TaskTarget | null = null,
      targetLabel?: string,
    ) => {
      remember(opener)
      setMode({ kind: 'create', target, targetLabel })
      setOpen(true)
    },
    openEdit: (task: Task, opener: HTMLElement | null) => {
      remember(opener)
      setMode({ kind: 'edit', task })
      setOpen(true)
    },
    sheet: (
      <TaskFormSheet
        organizationId={organizationId}
        mode={mode}
        open={open}
        onOpenChange={setOpen}
        returnFocus={returnFocus}
      />
    ),
  }
}

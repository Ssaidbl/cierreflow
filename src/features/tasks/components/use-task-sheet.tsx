import { useState } from 'react'

import type { Task, TaskTarget } from '@/features/tasks/api'
import { TaskFormSheet, type TaskSheetMode } from '@/features/tasks/components/task-form-sheet'

/** Un solo panel de "Nueva tarea" / "Editar tarea" por pantalla. */
export function useTaskSheet(organizationId: string) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<TaskSheetMode>({ kind: 'create', target: null })

  return {
    openCreate: (target: TaskTarget | null = null, targetLabel?: string) => {
      setMode({ kind: 'create', target, targetLabel })
      setOpen(true)
    },
    openEdit: (task: Task) => {
      setMode({ kind: 'edit', task })
      setOpen(true)
    },
    sheet: (
      <TaskFormSheet
        organizationId={organizationId}
        mode={mode}
        open={open}
        onOpenChange={setOpen}
      />
    ),
  }
}

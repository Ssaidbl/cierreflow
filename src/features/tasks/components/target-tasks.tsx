import { ListTodoIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/features/auth/use-auth'
import { useTeamMembers } from '@/features/organizations/team'
import type { TaskTarget } from '@/features/tasks/api'
import { TaskItem, TaskListSkeleton } from '@/features/tasks/components/task-item'
import { useTaskSheet } from '@/features/tasks/components/use-task-sheet'
import { taskErrorMessage } from '@/features/tasks/errors'
import { useTargetTasks } from '@/features/tasks/hooks'
import { compareTasks } from '@/features/tasks/rules'

/**
 * Tareas en la ficha de una oportunidad o de un contacto (en el contacto, también las de sus oportunidades),
 * con "Nueva tarea" ya ligada. Si está en la papelera, solo se consultan.
 */
export function TargetTasks({
  organizationId,
  target,
  targetLabel,
  isActive,
}: {
  organizationId: string
  target: TaskTarget
  /** "Oportunidad: Afinación", "Contacto: Ana López". */
  targetLabel: string
  isActive: boolean
}) {
  const { user } = useAuth()
  const team = useTeamMembers(organizationId)
  const tasks = useTargetTasks(organizationId, target)
  const sheet = useTaskSheet(organizationId)
  const [now] = useState(() => new Date())
  const [showDone, setShowDone] = useState(false)

  const sorted = [...(tasks.data ?? [])].sort(compareTasks)
  const pending = sorted.filter((task) => task.status === 'pending')
  const closed = sorted.filter((task) => task.status !== 'pending')
  const visible = showDone ? sorted : pending

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">
          <h2>Tareas</h2>
        </CardTitle>
        {isActive && (
          <Button
            variant="outline"
            size="sm"
            onClick={(event) => sheet.openCreate(event.currentTarget, target, targetLabel)}
          >
            <PlusIcon aria-hidden="true" />
            Nueva tarea
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {tasks.isPending ? (
          <TaskListSkeleton rows={2} label="Cargando tareas" />
        ) : tasks.isError ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos cargar sus tareas. {taskErrorMessage(tasks.error)}
          </p>
        ) : sorted.length === 0 ? (
          <div className="flex items-start gap-3 text-sm text-muted-foreground">
            <ListTodoIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              {isActive
                ? 'Sin tareas. Agrega la siguiente acción (llamar, enviar la cotización, visitar) con fecha para que nadie la olvide.'
                : 'No tiene tareas.'}
            </p>
          </div>
        ) : (
          <>
            {visible.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No tiene tareas pendientes. Todas están completadas.
              </p>
            ) : (
              <ul
                // Enfocable solo desde el código: ahí vuelve el foco al cerrar el panel si su botón ya no está.
                tabIndex={-1}
                className="divide-y outline-none"
                aria-label="Tareas"
              >
                {visible.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    now={now}
                    team={team.data}
                    userId={user?.id ?? null}
                    showTarget={target.kind === 'contact'}
                    onEdit={sheet.openEdit}
                  />
                ))}
              </ul>
            )}
            {closed.length > 0 && (
              <Button
                variant="link"
                size="sm"
                className="px-0"
                aria-expanded={showDone}
                onClick={() => setShowDone((value) => !value)}
              >
                {showDone
                  ? 'Ocultar completadas'
                  : `Ver completadas (${closed.length.toLocaleString('es-MX')})`}
              </Button>
            )}
          </>
        )}
      </CardContent>
      {sheet.sheet}
    </Card>
  )
}

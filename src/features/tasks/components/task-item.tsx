import {
  BriefcaseIcon,
  CircleCheckIcon,
  CircleIcon,
  PencilIcon,
  Trash2Icon,
  UserIcon,
  UsersIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { memberLabel, type TeamMember } from '@/features/organizations/team'
import type { Task } from '@/features/tasks/api'
import { TASK_PRIORITIES, type TaskPriority } from '@/features/tasks/catalogs'
import { useCanDeleteTask } from '@/features/tasks/hooks'
import { useDeleteTask, useToggleTask } from '@/features/tasks/mutations'
import { dueState } from '@/features/tasks/rules'
import { formatDate, formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

const PRIORITY_VARIANT = { high: 'destructive', normal: 'secondary', low: 'outline' } as const

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <Badge
      variant={PRIORITY_VARIANT[priority]}
      title={`Prioridad ${TASK_PRIORITIES[priority].toLowerCase()}`}
    >
      {TASK_PRIORITIES[priority]}
    </Badge>
  )
}

/** Vencimiento con el indicador de vencida (CLAUDE.md: pendiente y con fecha anterior a ahora) o de hoy. */
export function TaskDue({ task, now }: { task: Task; now: Date }) {
  const state = dueState(task, now)
  if (state === 'closed') {
    return task.completed_at ? (
      <span>Completada el {formatDate(task.completed_at)}</span>
    ) : (
      <span>{task.status === 'cancelled' ? 'Cancelada' : 'Cerrada'}</span>
    )
  }
  if (state === 'none') return <span>Sin fecha</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <time dateTime={task.due_at ?? undefined}>Vence {formatDateTime(task.due_at ?? '')}</time>
      {state === 'overdue' && <Badge variant="destructive">Vencida</Badge>}
      {state === 'today' && <Badge variant="warning">Hoy</Badge>}
    </span>
  )
}

function assigneesLabel(task: Task, team: TeamMember[] | undefined, userId: string | null) {
  if (task.assignee_ids.length === 0) return 'Sin responsable'
  return task.assignee_ids
    .map((id) =>
      id === userId ? 'Tú' : (memberLabel(team, id) ?? 'Alguien que ya no está en el equipo'),
    )
    .join(', ')
}

/** Una tarea: completar o reabrir, datos, enlace a su contacto u oportunidad, editar y eliminar. */
export function TaskItem({
  task,
  now,
  team,
  userId,
  showTarget = true,
  onEdit,
  actions,
}: {
  task: Task
  now: Date
  team: TeamMember[] | undefined
  userId: string | null
  /** false en la ficha de la propia oportunidad. */
  showTarget?: boolean
  /** `opener`: el botón Editar, para devolverle el foco al cerrar el panel. */
  onEdit: (task: Task, opener: HTMLElement) => void
  /** Botones extra antes de Editar (p. ej. "Enviar WhatsApp" en Seguimientos pendientes). */
  actions?: ReactNode
}) {
  const toggle = useToggleTask()
  const remove = useDeleteTask()
  const canDelete = useCanDeleteTask()(task)
  const done = task.status === 'done'
  const base = `/app/${task.organization_id}`

  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" data-task-id={task.id}>
      <Button
        variant="ghost"
        size="icon-sm"
        className="mt-0.5 shrink-0"
        disabled={toggle.isPending}
        aria-label={done ? `Reabrir "${task.title}"` : `Completar "${task.title}"`}
        title={done ? 'Reabrir' : 'Marcar como completada'}
        onClick={() => toggle.mutate({ task, done: !done })}
      >
        {done ? (
          <CircleCheckIcon className="text-primary" aria-hidden="true" />
        ) : (
          <CircleIcon className="text-muted-foreground" aria-hidden="true" />
        )}
      </Button>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p
          className={cn(
            'text-sm font-medium break-words',
            done && 'text-muted-foreground line-through',
          )}
        >
          {task.title}
        </p>
        {task.description && (
          <p className="line-clamp-2 text-sm break-words text-muted-foreground">
            {task.description}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {!done && <PriorityBadge priority={task.priority} />}
          <TaskDue task={task} now={now} />
          {showTarget && task.lead_id && (
            <Link
              to={`${base}/oportunidades/${task.lead_id}`}
              className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
            >
              <BriefcaseIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {task.lead_title}
                {task.contact_name && ` · ${task.contact_name}`}
              </span>
            </Link>
          )}
          {showTarget && !task.lead_id && task.contact_id && (
            <Link
              to={`${base}/contactos/${task.contact_id}`}
              className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"
            >
              <UserIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{task.contact_name ?? 'Ver contacto'}</span>
            </Link>
          )}
          <span className="inline-flex items-center gap-1">
            <UsersIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only">Responsables:</span>
            {assigneesLabel(task, team, userId)}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 gap-1">
        {actions}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Editar "${task.title}"`}
          title="Editar"
          onClick={(event) => onEdit(task, event.currentTarget)}
        >
          <PencilIcon aria-hidden="true" />
        </Button>
        {canDelete && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Eliminar "${task.title}"`}
                title="Eliminar"
                disabled={remove.isPending}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar esta tarea?</AlertDialogTitle>
                <AlertDialogDescription>
                  "{task.title}" se elimina para todo tu equipo y no se puede recuperar. Si ya la
                  hiciste, mejor márcala como completada.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => remove.mutate(task)}>
                  Eliminar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </li>
  )
}

export function TaskListSkeleton({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-start gap-3">
          <Skeleton className="size-7 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  )
}

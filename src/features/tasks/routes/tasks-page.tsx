import {
  CalendarCheckIcon,
  CalendarClockIcon,
  CircleCheckIcon,
  ListTodoIcon,
  PlusIcon,
  SearchXIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { formatCountOf } from '@/lib/format'
import { segmentedGroupClass, segmentedItemClass } from '@/components/shared/segmented'
import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/features/auth/use-auth'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import {
  isTaskPriority,
  isTaskView,
  TASK_PRIORITIES,
  TASK_VIEWS,
  TASKS_PAGE_SIZE,
  UPCOMING_DAYS,
  type TaskView,
} from '@/features/tasks/catalogs'
import { TaskItem, TaskListSkeleton } from '@/features/tasks/components/task-item'
import { useTaskSheet } from '@/features/tasks/components/use-task-sheet'
import { useTaskList } from '@/features/tasks/hooks'

const ALL = 'todos'
const NONE = 'ninguno'

const VIEW_ICONS: Record<TaskView, LucideIcon> = {
  mias: ListTodoIcon,
  vencidas: CalendarClockIcon,
  proximas: CalendarCheckIcon,
  completadas: CircleCheckIcon,
}

const VIEW_HINTS: Record<TaskView, string> = {
  mias: 'Tus tareas pendientes, las que vencen primero arriba.',
  vencidas: 'Tareas pendientes de todo el equipo cuya fecha ya pasó.',
  proximas: `Tareas pendientes que vencen de hoy a ${UPCOMING_DAYS} días.`,
  completadas: 'Lo que el equipo ya terminó, lo más reciente arriba.',
}

const EMPTY: Record<TaskView, { title: string; description: string }> = {
  mias: {
    title: 'No tienes tareas pendientes',
    description:
      'Cuando alguien te asigne una tarea, o crees una para ti, aparecerá aquí. Crea tareas desde una oportunidad o un contacto para no olvidar el siguiente paso.',
  },
  vencidas: {
    title: 'No hay tareas vencidas',
    description: 'Todo va al día. Las tareas pendientes cuya fecha ya pasó aparecerán aquí.',
  },
  proximas: {
    title: `Nada vence en los próximos ${UPCOMING_DAYS} días`,
    description: 'Las tareas pendientes con fecha de hoy en adelante aparecerán aquí.',
  },
  completadas: {
    title: 'Todavía no hay tareas completadas',
    description: 'Cuando marques una tarea como completada, la verás aquí y podrás reabrirla.',
  },
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function TasksPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const team = useTeamMembers(organization.id)
  const listRef = useRef<HTMLUListElement>(null)
  // Si el botón que abrió el panel ya no está (p. ej. "Crear una tarea" del estado vacío), el foco va a la lista.
  const sheet = useTaskSheet(organization.id, () => listRef.current)
  const [params, setParams] = useSearchParams()
  // "Ahora" fijo mientras se ve la página: vencidas y próximas no cambian la consulta en cada render.
  const [now] = useState(() => new Date())

  const viewParam = params.get('vista')
  const view: TaskView = isTaskView(viewParam) ? viewParam : 'mias'
  const assigneeParam = params.get('responsable')
  const priorityParam = params.get('prioridad')
  const priority = isTaskPriority(priorityParam) ? priorityParam : undefined
  const assigneeId =
    view === 'mias' ? undefined : assigneeParam === NONE ? 'none' : assigneeParam || undefined
  const page = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1)

  function updateParams(changes: Record<string, string | null>, resetPage = true) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(key)
          else next.set(key, value)
        }
        if (resetPage) next.delete('pagina')
        return next
      },
      { replace: true },
    )
  }

  const list = useTaskList({
    organizationId: organization.id,
    view,
    userId,
    assigneeId,
    priority,
    page,
    now,
  })

  useEffect(() => {
    if (list.data?.outOfRange && page > 1) updateParams({ pagina: null })
    // updateParams cambia en cada render; solo importa salir de una página que ya no existe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data?.outOfRange, page])

  const hasFilters = Boolean(assigneeId || priority)
  const viewHref = (key: TaskView) => {
    const next = new URLSearchParams(params)
    next.delete('pagina')
    if (key === 'mias') {
      next.delete('vista')
      next.delete('responsable')
    } else next.set('vista', key)
    const query = next.toString()
    return `/app/${organization.id}/tareas${query ? `?${query}` : ''}`
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <title>{`${TASK_VIEWS[view]} · ${organization.name} · CierreFlow`}</title>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <PageTitle
            detail={
              list.data && !list.data.outOfRange
                ? formatCountOf(list.data.total, 'tarea', 'tareas')
                : undefined
            }
          >
            Tareas
          </PageTitle>
          <p className="text-muted-foreground">{VIEW_HINTS[view]}</p>
        </div>
        <Button onClick={(event) => sheet.openCreate(event.currentTarget)}>
          <PlusIcon aria-hidden="true" />
          Nueva tarea
        </Button>
      </div>

      <nav aria-label="Vistas de tareas" className="overflow-x-auto">
        <div className={segmentedGroupClass}>
          {(Object.keys(TASK_VIEWS) as TaskView[]).map((key) => {
            const Icon = VIEW_ICONS[key]
            return (
              <Link
                key={key}
                to={viewHref(key)}
                replace
                aria-current={view === key ? 'page' : undefined}
                className={segmentedItemClass(view === key)}
              >
                <Icon className="size-4" aria-hidden="true" />
                {TASK_VIEWS[key]}
              </Link>
            )
          })}
        </div>
      </nav>

      <div
        role="search"
        aria-label="Filtrar tareas"
        className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
      >
        {view !== 'mias' && (
          <FilterSelect
            label="Responsable"
            value={assigneeParam ?? ALL}
            onChange={(value) => updateParams({ responsable: value === ALL ? null : value })}
            options={[
              { value: ALL, label: 'Todos' },
              ...(team.data ?? []).map((member) => ({
                value: member.userId,
                label:
                  member.userId === userId
                    ? `${member.fullName ?? member.email} (tú)`
                    : (member.fullName ?? member.email),
              })),
              { value: NONE, label: 'Sin responsable' },
            ]}
          />
        )}
        <FilterSelect
          label="Prioridad"
          value={priority ?? ALL}
          onChange={(value) => updateParams({ prioridad: value === ALL ? null : value })}
          options={[
            { value: ALL, label: 'Todas' },
            ...Object.entries(TASK_PRIORITIES).map(([value, label]) => ({ value, label })),
          ]}
        />
        {hasFilters && (
          <Button
            variant="ghost"
            className="self-start sm:self-end"
            onClick={() => updateParams({ responsable: null, prioridad: null })}
          >
            <XIcon aria-hidden="true" />
            Limpiar filtros
          </Button>
        )}
      </div>

      {list.isPending ? (
        <Card>
          <CardContent>
            <TaskListSkeleton label="Cargando tareas" />
          </CardContent>
        </Card>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.total === 0 && !list.data.outOfRange ? (
        hasFilters ? (
          <EmptyState
            icon={SearchXIcon}
            title="No hay tareas con esos filtros"
            description="Prueba con otro responsable o prioridad."
            action={
              <Button
                variant="outline"
                onClick={() => updateParams({ responsable: null, prioridad: null })}
              >
                Limpiar filtros
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={VIEW_ICONS[view]}
            scene="vacio-tareas"
            title={EMPTY[view].title}
            description={EMPTY[view].description}
            action={
              view === 'mias' ? (
                <Button onClick={(event) => sheet.openCreate(event.currentTarget)}>
                  <PlusIcon aria-hidden="true" />
                  Crear una tarea
                </Button>
              ) : undefined
            }
          />
        )
      ) : (
        <div className="space-y-4">
          <Card>
            <CardContent>
              <ul
                ref={listRef}
                // Enfocable solo desde el código: ahí vuelve el foco al cerrar el panel si su botón ya no está.
                tabIndex={-1}
                className="divide-y outline-none"
                aria-label={TASK_VIEWS[view]}
              >
                {list.data.tasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    now={now}
                    team={team.data}
                    userId={userId}
                    onEdit={sheet.openEdit}
                  />
                ))}
              </ul>
            </CardContent>
          </Card>
          <PaginationNav
            page={page}
            pageSize={TASKS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={(next) => updateParams({ pagina: String(next) }, false)}
          />
        </div>
      )}
      {sheet.sheet}
    </div>
  )
}

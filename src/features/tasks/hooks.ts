import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useAuth } from '@/features/auth/use-auth'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import {
  listTargetTasks,
  listTasks,
  type Task,
  type TaskListParams,
  type TaskTarget,
} from '@/features/tasks/api'

// Todas las consultas de tareas cuelgan de ['tasks', orgId]: al crear, editar, completar o borrar una tarea se
// invalida esa raíz y se refrescan las listas y las fichas (el contador de seguimientos se refresca solo:
// src/features/follow-ups/hooks.ts).
export const taskKeys = {
  all: (organizationId: string) => ['tasks', organizationId] as const,
  list: (params: TaskListParams) =>
    [
      'tasks',
      params.organizationId,
      'list',
      { ...params, now: params.now?.toISOString() },
    ] as const,
  target: (organizationId: string, target: TaskTarget) =>
    ['tasks', organizationId, target.kind, target.id] as const,
}

export function useTaskList(params: TaskListParams) {
  return useQuery({
    queryKey: taskKeys.list(params),
    queryFn: () => listTasks(params),
    placeholderData: keepPreviousData,
  })
}

export function useTargetTasks(organizationId: string, target: TaskTarget) {
  return useQuery({
    queryKey: taskKeys.target(organizationId, target),
    queryFn: () => listTargetTasks(organizationId, target),
  })
}

/** Owner y Admin borran cualquier tarea; un member solo las que creó (la base lo vuelve a verificar). */
export function useCanDeleteTask(): (task: Pick<Task, 'created_by'>) => boolean {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const isOwnerOrAdmin = organization.role === 'owner' || organization.role === 'admin'
  return (task) => isOwnerOrAdmin || (user !== null && task.created_by === user.id)
}

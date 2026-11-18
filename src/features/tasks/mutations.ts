import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { followUpKeys } from '@/features/follow-ups/hooks'
import {
  createTask,
  deleteTask,
  setTaskStatus,
  updateTask,
  type Task,
  type TaskTarget,
} from '@/features/tasks/api'
import { taskErrorMessage } from '@/features/tasks/errors'
import { taskKeys } from '@/features/tasks/hooks'
import type { TaskWrite } from '@/features/tasks/schemas'

export function useCreateTask(organizationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      values,
      target,
      requestId,
    }: {
      values: TaskWrite
      target: TaskTarget | null
      requestId: string
    }) => createTask(organizationId, values, target, requestId),
    onSuccess: async (_, { values }) => {
      toast.success(`Creamos la tarea "${values.title}".`)
      await queryClient.invalidateQueries({ queryKey: taskKeys.all(organizationId) })
    },
  })
}

export function useUpdateTask(organizationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, values }: { taskId: string; values: TaskWrite }) =>
      updateTask(taskId, values),
    onSuccess: async (_, { values }) => {
      toast.success(`Guardamos los cambios de "${values.title}".`)
      await queryClient.invalidateQueries({ queryKey: taskKeys.all(organizationId) })
    },
  })
}

type TaskRef = Pick<Task, 'id' | 'organization_id' | 'title'>

/** Completar o reabrir. Desde el aviso de "completada" se puede deshacer. */
export function useToggleTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ task, done }: { task: TaskRef; done: boolean }) =>
      setTaskStatus(task.organization_id, task.id, done ? 'done' : 'pending'),
    onSuccess: async (_, { task, done }) => {
      // El "Deshacer" no pasa por una mutación: refresca también los seguimientos.
      const refresh = () =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: taskKeys.all(task.organization_id) }),
          queryClient.invalidateQueries({ queryKey: followUpKeys.all(task.organization_id) }),
        ])
      if (done) {
        const undo = async () => {
          try {
            await setTaskStatus(task.organization_id, task.id, 'pending')
            toast.success(`"${task.title}" vuelve a estar pendiente.`)
          } catch (error) {
            toast.error(taskErrorMessage(error))
          }
          await refresh()
        }
        toast.success(`Completaste "${task.title}".`, {
          action: { label: 'Deshacer', onClick: () => void undo() },
        })
      } else {
        toast.success(`"${task.title}" vuelve a estar pendiente.`)
      }
      await refresh()
    },
    onError: (error, { task }) => {
      toast.error(`No pudimos actualizar "${task.title}". ${taskErrorMessage(error)}`)
    },
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (task: TaskRef) => deleteTask(task.organization_id, task.id),
    onSuccess: async (_, task) => {
      toast.success(`Eliminamos la tarea "${task.title}".`)
      await queryClient.invalidateQueries({ queryKey: taskKeys.all(task.organization_id) })
    },
    onError: (error) => toast.error(taskErrorMessage(error)),
  })
}

import { zodResolver } from '@hookform/resolvers/zod'
import { CheckIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { useTeamMembers } from '@/features/organizations/team'
import type { Task, TaskTarget } from '@/features/tasks/api'
import { TASK_PRIORITIES } from '@/features/tasks/catalogs'
import { taskErrorMessage } from '@/features/tasks/errors'
import { useCreateTask, useUpdateTask } from '@/features/tasks/mutations'
import type { ReturnFocusHandlers } from '@/hooks/use-return-focus'
import { useSubmitOnce } from '@/hooks/use-submit-once'
import {
  emptyTaskForm,
  taskFormSchema,
  toTaskFormValues,
  toTaskWrite,
  type TaskFormValues,
} from '@/features/tasks/schemas'

export type TaskSheetMode =
  { kind: 'create'; target: TaskTarget | null; targetLabel?: string } | { kind: 'edit'; task: Task }

/** Crear o editar una tarea en un panel lateral (se abre con useTaskSheet). */
export function TaskFormSheet({
  organizationId,
  mode,
  open,
  onOpenChange,
  returnFocus,
}: {
  organizationId: string
  mode: TaskSheetMode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Sin SheetTrigger: al cerrar, el foco vuelve al botón que lo abrió (useReturnFocus). */
  returnFocus: ReturnFocusHandlers
}) {
  const isEdit = mode.kind === 'edit'
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="w-full overflow-y-auto sm:max-w-md"
        onOpenAutoFocus={returnFocus.onOpenAutoFocus}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      >
        <SheetHeader>
          <SheetTitle>{isEdit ? 'Editar tarea' : 'Nueva tarea'}</SheetTitle>
          <SheetDescription>
            {isEdit
              ? 'Cambia lo que haga falta. Para completarla usa el círculo junto al título.'
              : mode.targetLabel
                ? `Para: ${mode.targetLabel}`
                : 'Anota lo que hay que hacer, para cuándo y quién se encarga.'}
          </SheetDescription>
        </SheetHeader>
        {open && (
          <TaskForm
            // Un formulario nuevo cada vez que cambia la tarea o el destino.
            key={isEdit ? mode.task.id : `new-${mode.target?.id ?? 'general'}`}
            organizationId={organizationId}
            mode={mode}
            onDone={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function TaskForm({
  organizationId,
  mode,
  onDone,
}: {
  organizationId: string
  mode: TaskSheetMode
  onDone: () => void
}) {
  const id = useId()
  const { user } = useAuth()
  const team = useTeamMembers(organizationId)
  const create = useCreateTask(organizationId)
  const update = useUpdateTask(organizationId)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues:
      mode.kind === 'edit' ? toTaskFormValues(mode.task) : emptyTaskForm(user?.id ?? null),
    mode: 'onTouched',
  })
  const isSubmitting = create.isPending || update.isPending
  const once = useSubmitOnce()

  async function submit(values: TaskFormValues) {
    setFormError(null)
    const write = toTaskWrite(values)
    try {
      if (mode.kind === 'edit') await update.mutateAsync({ taskId: mode.task.id, values: write })
      else {
        await create.mutateAsync({ values: write, target: mode.target, requestId: once.requestId })
      }
      onDone()
    } catch (error) {
      setFormError(taskErrorMessage(error))
    }
  }

  // Alguien asignado que ya no está en el equipo se conserva y se muestra como tal.
  const members = (team.data ?? []).map((member) => ({
    userId: member.userId,
    label:
      member.userId === user?.id
        ? `${member.fullName ?? member.email} (tú)`
        : (member.fullName ?? member.email),
  }))
  const initialAssignees = form.formState.defaultValues?.assigneeIds ?? []
  for (const userId of initialAssignees) {
    if (userId && team.data && !members.some((member) => member.userId === userId)) {
      members.push({ userId, label: 'Persona que ya no está en el equipo' })
    }
  }

  return (
    <form
      noValidate
      className="px-4 pb-4"
      onSubmit={(event) =>
        void form.handleSubmit((values) => once.run(() => submit(values)))(event)
      }
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <TextField
          control={form.control}
          name="title"
          label="¿Qué hay que hacer?"
          placeholder="Por ejemplo: llamar para confirmar la cotización"
          autoComplete="off"
          autoFocus
        />
        <Controller
          control={form.control}
          name="dueAt"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-due`}>Vence (opcional)</FieldLabel>
              <Input
                {...field}
                id={`${id}-due`}
                type="datetime-local"
                aria-invalid={fieldState.invalid}
                aria-describedby={`${id}-due-description`}
              />
              <FieldDescription id={`${id}-due-description`}>
                Hora del centro de México. Sin fecha no aparece en Vencidas ni en Próximas.
              </FieldDescription>
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="priority"
          render={({ field }) => (
            <Field>
              <FieldLabel htmlFor={`${id}-priority`}>Prioridad</FieldLabel>
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={`${id}-priority`} onBlur={field.onBlur} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TASK_PRIORITIES).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="assigneeIds"
          render={({ field }) => (
            <FieldSet className="gap-2">
              <FieldLegend variant="label">Responsables</FieldLegend>
              <FieldDescription>
                Aparece en "Mis tareas" de cada responsable. Puedes elegir a varias personas o a
                nadie.
              </FieldDescription>
              {team.isPending ? (
                <p className="text-sm text-muted-foreground">Cargando tu equipo…</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {members.map((member) => {
                    const selected = field.value.includes(member.userId)
                    return (
                      <Button
                        key={member.userId}
                        type="button"
                        size="sm"
                        variant={selected ? 'secondary' : 'outline'}
                        aria-pressed={selected}
                        onClick={() =>
                          field.onChange(
                            selected
                              ? field.value.filter((value) => value !== member.userId)
                              : [...field.value, member.userId],
                          )
                        }
                      >
                        {selected && <CheckIcon aria-hidden="true" />}
                        {member.label}
                      </Button>
                    )
                  })}
                </div>
              )}
            </FieldSet>
          )}
        />
        <Controller
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-description`}>Detalles (opcional)</FieldLabel>
              <Textarea
                {...field}
                id={`${id}-description`}
                rows={4}
                aria-invalid={fieldState.invalid}
              />
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancelar
          </Button>
          <SubmitButton isLoading={isSubmitting} loadingText="Guardando…">
            {mode.kind === 'edit' ? 'Guardar cambios' : 'Crear tarea'}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

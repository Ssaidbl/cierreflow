import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CalendarIcon,
  MailIcon,
  MapPinIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  StickyNoteIcon,
  Trash2Icon,
  UserPlusIcon,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { SubmitButton } from '@/components/shared/submit-button'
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
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import {
  createActivity,
  deleteActivity,
  updateActivity,
  type Activity,
  type Contact,
  type TeamMember,
} from '@/features/contacts/api'
import { ACTIVITY_TYPES, type ActivityType } from '@/features/contacts/catalogs'
import { contactErrorMessage } from '@/features/contacts/errors'
import { contactKeys, useCanManageContacts, useContactActivities } from '@/features/contacts/hooks'
import {
  activityFormSchema,
  emptyActivityForm,
  type ActivityFormValues,
} from '@/features/contacts/schemas'
import { formatDateTime } from '@/lib/format'

const ICONS: Record<ActivityType | 'stage_change', LucideIcon> = {
  note: StickyNoteIcon,
  call: PhoneIcon,
  email: MailIcon,
  meeting: CalendarIcon,
  whatsapp: MessageCircleIcon,
  visit: MapPinIcon,
  stage_change: CalendarIcon,
}

const BODY_PLACEHOLDERS: Record<ActivityType, string> = {
  note: 'Escribe la nota…',
  call: '¿De qué hablaron? (opcional)',
  email: '¿Qué le escribiste o qué respondió? (opcional)',
  meeting: '¿Qué acordaron? (opcional)',
  whatsapp: '¿De qué hablaron? (opcional)',
  visit: '¿Cómo fue la visita? (opcional)',
}

function authorName(team: TeamMember[] | undefined, userId: string | null): string {
  if (!userId) return 'Alguien que ya no tiene cuenta'
  const member = team?.find((item) => item.userId === userId)
  return member ? (member.fullName ?? member.email) : 'Alguien que ya no está en el equipo'
}

function ActivityFields({
  form,
  idPrefix,
  autoFocus,
}: {
  form: ReturnType<typeof useForm<ActivityFormValues>>
  idPrefix: string
  autoFocus?: boolean
}) {
  const type = form.watch('type')
  return (
    <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
      <Controller
        control={form.control}
        name="type"
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-type`}>Tipo</FieldLabel>
            <Select name={field.name} value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id={`${idPrefix}-type`} onBlur={field.onBlur}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ACTIVITY_TYPES).map(([value, label]) => (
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
        name="body"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={`${idPrefix}-body`}>Detalle</FieldLabel>
            <Textarea
              {...field}
              id={`${idPrefix}-body`}
              rows={3}
              autoFocus={autoFocus}
              placeholder={BODY_PLACEHOLDERS[type]}
              aria-invalid={fieldState.invalid}
            />
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )}
      />
    </div>
  )
}

function NewActivityForm({ contact }: { contact: Contact }) {
  const queryClient = useQueryClient()
  const id = useId()
  const form = useForm<ActivityFormValues>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: emptyActivityForm,
  })
  const mutation = useMutation({
    mutationFn: (values: ActivityFormValues) =>
      createActivity(contact.organization_id, contact.id, values),
    onSuccess: async (_, values) => {
      form.reset({ type: values.type, body: '' })
      toast.success(values.type === 'note' ? 'Guardamos la nota.' : 'Guardamos el registro.')
      await queryClient.invalidateQueries({
        queryKey: contactKeys.activities(contact.organization_id, contact.id),
      })
    },
    onError: (error) => toast.error(contactErrorMessage(error)),
  })

  return (
    <form
      noValidate
      aria-label="Agregar al historial"
      className="space-y-3 rounded-xl border bg-muted/30 p-4"
      onSubmit={(event) => void form.handleSubmit((values) => mutation.mutate(values))(event)}
    >
      <ActivityFields form={form} idPrefix={id} />
      <div className="flex justify-end">
        <SubmitButton isLoading={mutation.isPending} loadingText="Guardando…" size="sm">
          Agregar al historial
        </SubmitButton>
      </div>
    </form>
  )
}

function ActivityItem({
  activity,
  contact,
  team,
}: {
  activity: Activity
  contact: Contact
  team: TeamMember[] | undefined
}) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const canManage = useCanManageContacts()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const isAuthor = activity.created_by !== null && activity.created_by === user?.id
  const isManual = activity.type !== 'stage_change'
  const canEdit = isManual && isAuthor && contact.deleted_at === null
  const canDelete = isManual && (isAuthor || canManage)
  const Icon = ICONS[activity.type]
  const label = activity.type === 'stage_change' ? 'Cambio de etapa' : ACTIVITY_TYPES[activity.type]
  const activitiesKey = contactKeys.activities(contact.organization_id, contact.id)

  const form = useForm<ActivityFormValues>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: {
      type: activity.type === 'stage_change' ? 'note' : activity.type,
      body: activity.body ?? '',
    },
  })

  const update = useMutation({
    mutationFn: (values: ActivityFormValues) =>
      updateActivity(contact.organization_id, activity.id, values),
    onSuccess: async () => {
      setEditing(false)
      toast.success('Guardamos los cambios.')
      await queryClient.invalidateQueries({ queryKey: activitiesKey })
    },
    onError: (error) => toast.error(contactErrorMessage(error)),
  })

  const remove = useMutation({
    mutationFn: () => deleteActivity(contact.organization_id, activity.id),
    onSuccess: async () => {
      toast.success('Borramos el registro del historial.')
      await queryClient.invalidateQueries({ queryKey: activitiesKey })
    },
    onError: (error) => toast.error(contactErrorMessage(error)),
  })

  return (
    <li className="relative flex gap-3 pb-6 last:pb-0">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-background">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-sm">
            <span className="font-medium">{label}</span>
            <span className="text-muted-foreground">
              {' '}
              · {authorName(team, activity.created_by)}
            </span>
          </p>
          <time className="text-xs text-muted-foreground" dateTime={activity.occurred_at}>
            {formatDateTime(activity.occurred_at)}
          </time>
        </div>
        {editing ? (
          <form
            noValidate
            aria-label="Editar registro"
            className="space-y-3 pt-2"
            onSubmit={(event) => void form.handleSubmit((values) => update.mutate(values))(event)}
          >
            <ActivityFields form={form} idPrefix={id} autoFocus />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  form.reset()
                  setEditing(false)
                }}
              >
                Cancelar
              </Button>
              <SubmitButton isLoading={update.isPending} loadingText="Guardando…" size="sm">
                Guardar
              </SubmitButton>
            </div>
          </form>
        ) : (
          activity.body && (
            <p className="text-sm whitespace-pre-wrap break-words">{activity.body}</p>
          )
        )}
        {!editing && (canEdit || canDelete) && (
          <div className="flex gap-1 pt-1">
            {canEdit && (
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                <PencilIcon aria-hidden="true" />
                Editar
              </Button>
            )}
            {canDelete && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" disabled={remove.isPending}>
                    <Trash2Icon aria-hidden="true" />
                    Borrar
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>¿Borrar este registro del historial?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Se borra para todo tu equipo y no se puede recuperar.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>
                      Borrar registro
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

/** Historial del contacto: lo que el equipo registró (notas, llamadas, visitas…) y cuándo se creó. */
export function ActivityTimeline({
  contact,
  team,
}: {
  contact: Contact
  team: TeamMember[] | undefined
}) {
  const activities = useContactActivities(contact.organization_id, contact.id)
  const isActive = contact.deleted_at === null

  return (
    <section aria-labelledby="contact-history" className="space-y-4">
      <h2 id="contact-history" className="text-lg font-semibold">
        Historial
      </h2>
      {isActive && <NewActivityForm contact={contact} />}
      {activities.isPending ? (
        <div className="space-y-4" aria-busy="true" aria-label="Cargando el historial">
          {[0, 1, 2].map((key) => (
            <div key={key} className="flex gap-3">
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : activities.isError ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos cargar el historial. {contactErrorMessage(activities.error)}
        </p>
      ) : (
        <ol className="pt-2" aria-label="Registros del historial">
          {activities.data.map((activity) => (
            <ActivityItem key={activity.id} activity={activity} contact={contact} team={team} />
          ))}
          <li className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-background">
              <UserPlusIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-1.5">
              <p className="text-sm">
                <span className="font-medium">Contacto agregado</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {authorName(team, contact.created_by)}
                </span>
              </p>
              <time className="text-xs text-muted-foreground" dateTime={contact.created_at}>
                {formatDateTime(contact.created_at)}
              </time>
            </div>
          </li>
        </ol>
      )}
      {activities.data?.length === 0 && isActive && (
        <p className="text-sm text-muted-foreground">
          Todavía no hay registros. Anota aquí cada llamada, visita o acuerdo para que tu equipo
          sepa en qué va este contacto.
        </p>
      )}
    </section>
  )
}

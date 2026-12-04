import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRightLeftIcon,
  BanknoteIcon,
  CalendarIcon,
  MailIcon,
  MapPinIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  PlusCircleIcon,
  StickyNoteIcon,
  Trash2Icon,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState } from 'react'
import { Controller, useForm, type UseFormReturn } from 'react-hook-form'
import { Link } from 'react-router'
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
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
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
  type ActivityTarget,
} from '@/features/activities/api'
import {
  ACTIVITY_TYPES,
  isWhatsAppLinkActivity,
  WHATSAPP_LINK_TITLE,
  type ActivityType,
} from '@/features/activities/catalogs'
import { activityErrorMessage } from '@/features/activities/errors'
import { activityKeys, useActivities } from '@/features/activities/hooks'
import {
  activityFormSchema,
  emptyActivityForm,
  toActivityWrite,
  type ActivityFormValues,
} from '@/features/activities/schemas'
import { useIsOwnerOrAdmin } from '@/features/organizations/hooks'
import { authorName, type TeamMember } from '@/features/organizations/team'
import { toDateTimeInputValue } from '@/lib/datetime'
import { formatCurrency, formatDateTime } from '@/lib/format'

const ICONS: Record<ActivityType | 'stage_change' | 'payment', LucideIcon> = {
  note: StickyNoteIcon,
  call: PhoneIcon,
  email: MailIcon,
  meeting: CalendarIcon,
  whatsapp: MessageCircleIcon,
  visit: MapPinIcon,
  stage_change: ArrowRightLeftIcon,
  payment: BanknoteIcon,
}

const BODY_PLACEHOLDERS: Record<ActivityType, string> = {
  note: 'Escribe la nota…',
  call: '¿De qué hablaron? (opcional)',
  email: '¿Qué le escribiste o qué respondió? (opcional)',
  meeting: '¿Qué acordaron? (opcional)',
  whatsapp: '¿De qué hablaron? (opcional)',
  visit: '¿Cómo fue la visita? (opcional)',
}

/** Lo que el historial necesita saber del contacto o de la oportunidad. */
export type TimelineSubject = {
  organizationId: string
  target: ActivityTarget
  /** false si está en la papelera: solo se consulta, no se agrega ni edita. */
  isActive: boolean
  createdAt: string
  createdBy: string | null
  /** "Contacto agregado", "Oportunidad creada". */
  createdLabel: string
  emptyHint: string
}

function ActivityFields({
  form,
  idPrefix,
  autoFocus,
  lockType,
}: {
  form: UseFormReturn<ActivityFormValues>
  idPrefix: string
  autoFocus?: boolean
  /** Un "Mensaje de WhatsApp" sigue siendo de WhatsApp (la base no deja cambiar su tipo). */
  lockType?: boolean
}) {
  const type = form.watch('type')
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-type`}>Tipo</FieldLabel>
              <Select
                name={field.name}
                value={field.value}
                onValueChange={field.onChange}
                disabled={lockType}
              >
                <SelectTrigger
                  id={`${idPrefix}-type`}
                  onBlur={field.onBlur}
                  aria-describedby={lockType ? `${idPrefix}-type-description` : undefined}
                >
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
              {lockType && (
                <FieldDescription id={`${idPrefix}-type-description`}>
                  Un mensaje de WhatsApp no cambia de tipo.
                </FieldDescription>
              )}
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="occurredAt"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${idPrefix}-date`}>¿Cuándo fue?</FieldLabel>
              <Input
                {...field}
                id={`${idPrefix}-date`}
                type="datetime-local"
                max={toDateTimeInputValue(new Date())}
                aria-invalid={fieldState.invalid}
                aria-describedby={fieldState.invalid ? `${idPrefix}-date-error` : undefined}
              />
              {fieldState.invalid && (
                <FieldError id={`${idPrefix}-date-error`} errors={[fieldState.error]} />
              )}
            </Field>
          )}
        />
      </div>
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

function NewActivityForm({ subject }: { subject: TimelineSubject }) {
  const queryClient = useQueryClient()
  const id = useId()
  const form = useForm<ActivityFormValues>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: emptyActivityForm(),
  })
  const mutation = useMutation({
    mutationFn: (values: ActivityFormValues) =>
      createActivity(subject.organizationId, subject.target, toActivityWrite(values)),
    onSuccess: async (_, values) => {
      // Se conserva el tipo para registrar varias seguidas; la fecha vuelve a "ahora".
      form.reset({ ...emptyActivityForm(), type: values.type })
      toast.success(values.type === 'note' ? 'Guardamos la nota.' : 'Guardamos el registro.')
      await queryClient.invalidateQueries({
        // Todo el negocio: una nota de una oportunidad también aparece en la ficha de su contacto.
        queryKey: activityKeys.all(subject.organizationId),
      })
    },
    onError: (error) => toast.error(activityErrorMessage(error)),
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

function StageChangeBody({ activity }: { activity: Activity }) {
  const { from_stage_name: from, to_stage_name: to, to_stage_type: toType } = activity.metadata
  return (
    <div className="space-y-0.5 text-sm">
      <p>
        De <span className="font-medium">{from ?? 'otra etapa'}</span> a{' '}
        <span className="font-medium">{to ?? 'otra etapa'}</span>
      </p>
      {toType === 'lost' && activity.body && (
        <p className="text-muted-foreground">
          Motivo: <span className="whitespace-pre-wrap break-words">{activity.body}</span>
        </p>
      )}
    </div>
  )
}

function ActivityItem({
  activity,
  subject,
  team,
}: {
  activity: Activity
  subject: TimelineSubject
  team: TeamMember[] | undefined
}) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const canManage = useIsOwnerOrAdmin()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const isAuthor = activity.created_by !== null && activity.created_by === user?.id
  // Los cambios de etapa y los pagos los escribe la base: nadie los edita ni los borra.
  const isManual = activity.type !== 'stage_change' && activity.type !== 'payment'
  const canEdit = isManual && isAuthor && subject.isActive
  const canDelete = isManual && (isAuthor || canManage)
  const Icon = ICONS[activity.type]
  // Abierto con un enlace de WhatsApp desde CierreFlow: lo registró una persona, CierreFlow no lo confirma.
  const viaLink = isWhatsAppLinkActivity(activity.type, activity.metadata)
  const author = authorName(team, activity.created_by)
  const label =
    activity.type === 'stage_change'
      ? 'Cambio de etapa'
      : activity.type === 'payment'
        ? 'Pago recibido'
        : viaLink
          ? WHATSAPP_LINK_TITLE
          : ACTIVITY_TYPES[activity.type]
  // Todo el negocio: el registro también aparece en el historial combinado del contacto (o de la oportunidad).
  const activitiesKey = activityKeys.all(subject.organizationId)
  const fromLead = subject.target.kind === 'contact' && activity.lead_id !== null

  const form = useForm<ActivityFormValues>({
    resolver: zodResolver(activityFormSchema),
    defaultValues: {
      type: isManual ? (activity.type as ActivityType) : 'note',
      body: activity.body ?? '',
      occurredAt: toDateTimeInputValue(new Date(activity.occurred_at)),
    },
  })

  const update = useMutation({
    mutationFn: (values: ActivityFormValues) =>
      updateActivity(subject.organizationId, activity.id, toActivityWrite(values)),
    onSuccess: async () => {
      setEditing(false)
      toast.success('Guardamos los cambios.')
      await queryClient.invalidateQueries({ queryKey: activitiesKey })
    },
    onError: (error) => toast.error(activityErrorMessage(error)),
  })

  const remove = useMutation({
    mutationFn: () => deleteActivity(subject.organizationId, activity.id),
    onSuccess: async () => {
      toast.success('Borramos el registro del historial.')
      await queryClient.invalidateQueries({ queryKey: activitiesKey })
    },
    onError: (error) => toast.error(activityErrorMessage(error)),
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
            <span className="text-muted-foreground"> · {author}</span>
          </p>
          <time className="text-xs text-muted-foreground" dateTime={activity.occurred_at}>
            {formatDateTime(activity.occurred_at)}
          </time>
        </div>
        {fromLead && (
          <p className="text-xs text-muted-foreground">
            De la oportunidad{' '}
            <Link
              to={`/app/${subject.organizationId}/oportunidades/${activity.lead_id}`}
              className="font-medium text-foreground underline-offset-4 hover:text-sky-ink hover:underline"
            >
              {activity.lead_title ?? 'sin nombre'}
            </Link>
          </p>
        )}
        {editing ? (
          <form
            noValidate
            aria-label="Editar registro"
            className="space-y-3 pt-2"
            onSubmit={(event) => void form.handleSubmit((values) => update.mutate(values))(event)}
          >
            <ActivityFields form={form} idPrefix={id} autoFocus lockType={viaLink} />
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
        ) : activity.type === 'stage_change' ? (
          <StageChangeBody activity={activity} />
        ) : activity.type === 'payment' ? (
          <p className="text-sm">
            {activity.body}
            {activity.metadata.amount && (
              <span className="numeric font-medium">
                {' '}
                {formatCurrency(Number(activity.metadata.amount))}
              </span>
            )}
          </p>
        ) : (
          activity.body && (
            <p className="text-sm whitespace-pre-wrap break-words">{activity.body}</p>
          )
        )}
        {!editing && viaLink && (
          <p className="text-xs text-muted-foreground">
            Registrado por {author}. CierreFlow no puede confirmar que se envió.
          </p>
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

/** Historial: lo que el equipo registró (notas, llamadas, visitas…), los cambios de etapa y la creación. */
export function ActivityTimeline({
  subject,
  team,
}: {
  subject: TimelineSubject
  team: TeamMember[] | undefined
}) {
  const activities = useActivities(subject.organizationId, subject.target)

  return (
    <section aria-labelledby={`history-${subject.target.id}`} className="space-y-4">
      <h2 id={`history-${subject.target.id}`} className="text-lg font-semibold">
        Historial
      </h2>
      {subject.isActive && <NewActivityForm subject={subject} />}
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
          No pudimos cargar el historial. {activityErrorMessage(activities.error)}
        </p>
      ) : (
        <ol className="pt-2" aria-label="Registros del historial">
          {activities.data.map((activity) => (
            <ActivityItem key={activity.id} activity={activity} subject={subject} team={team} />
          ))}
          <li className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-background">
              <PlusCircleIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-1.5">
              <p className="text-sm">
                <span className="font-medium">{subject.createdLabel}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {authorName(team, subject.createdBy)}
                </span>
              </p>
              <time className="text-xs text-muted-foreground" dateTime={subject.createdAt}>
                {formatDateTime(subject.createdAt)}
              </time>
            </div>
          </li>
        </ol>
      )}
      {activities.data?.length === 0 && subject.isActive && (
        <p className="text-sm text-muted-foreground">{subject.emptyHint}</p>
      )}
    </section>
  )
}

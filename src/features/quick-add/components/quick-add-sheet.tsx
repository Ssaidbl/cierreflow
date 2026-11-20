import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, PlusIcon, UserRoundIcon } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { findDuplicates, type DuplicateMatch } from '@/features/contacts/api'
import { DuplicateAlert } from '@/features/contacts/components/duplicate-alert'
import { contactErrorMessage } from '@/features/contacts/errors'
import { contactKeys, useDuplicateCheck } from '@/features/contacts/hooks'
import { leadKeys, useFollowUpDefaultDays } from '@/features/leads/hooks'
import { quickAddLead } from '@/features/quick-add/api'
import {
  emptyQuickAdd,
  quickAddDisplayName,
  quickAddSchema,
  toQuickAddArgs,
  type QuickAddValues,
} from '@/features/quick-add/schemas'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { useIsMobile } from '@/hooks/use-mobile'
import { useSubmitOnce } from '@/hooks/use-submit-once'
import { formatCountOf } from '@/lib/format'
import { formatPhone, normalizePhone } from '@/lib/phone'
import { cn } from '@/lib/utils'

type QuickAddInput = { values: QuickAddValues; existing: DuplicateMatch | null; requestId: string }

/** Llaves de find_contact_duplicates para un solo dato (la otra va vacía). */
const phoneKeys = (phone: string | null) => ({ email: null, phone, displayName: null })
const nameKeys = (displayName: string | null) => ({ email: null, phone: null, displayName })

/**
 * Botón "Agregar rápido" de la barra superior: abre un panel (abajo en el celular, a la derecha en
 * escritorio) que crea el contacto y su oportunidad en un paso. Cualquier miembro del negocio lo usa.
 *
 * El formulario vive aquí y no dentro del panel: si el panel se cierra sin querer (un toque fuera de él), lo
 * escrito se conserva. "Cancelar" lo borra.
 */
export function QuickAddButton({
  organizationId,
  className,
}: {
  organizationId: string
  className?: string
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isMobile = useIsMobile()
  const { pathname } = useLocation()
  // Abierto solo en la pantalla donde se abrió: si un enlace del panel lleva a otra, el panel se cierra.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const [formError, setFormError] = useState<string | null>(null)
  const once = useSubmitOnce()
  const form = useForm<QuickAddValues>({
    resolver: zodResolver(quickAddSchema),
    defaultValues: emptyQuickAdd,
    mode: 'onTouched',
  })

  const mutation = useMutation({
    mutationFn: ({ values, existing, requestId }: QuickAddInput) =>
      quickAddLead(toQuickAddArgs(organizationId, values, requestId, existing?.id)),
    onSuccess: async (result, { values, existing }) => {
      const name = existing ? existing.display_name : quickAddDisplayName(values.name)
      toast.success(
        result.contactCreated
          ? `Agregamos a ${name} con su oportunidad.`
          : `Agregamos la oportunidad a ${name}.`,
        {
          action: {
            label: 'Ver oportunidad',
            onClick: () => void navigate(`/app/${organizationId}/oportunidades/${result.leadId}`),
          },
        },
      )
      // Primero se vacía el formulario: un segundo toque que llegue tarde ya no tiene qué enviar.
      form.reset(emptyQuickAdd)
      once.renewRequestId()
      setOpenOn(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: contactKeys.all(organizationId) }),
        queryClient.invalidateQueries({ queryKey: leadKeys.all(organizationId) }),
      ])
    },
    onError: (error) => {
      setFormError(contactErrorMessage(error))
      // Alguien más pudo guardar ese teléfono o mandar el contacto a la papelera mientras tanto: se vuelve a
      // revisar para que la pregunta del teléfono repetido diga lo que hay ahora.
      void queryClient.invalidateQueries({
        queryKey: [...contactKeys.all(organizationId), 'duplicates'],
      })
    },
  })

  function cancel() {
    form.reset(emptyQuickAdd)
    setFormError(null)
    // Lo que se escriba después es otro registro (por si el envío anterior sí llegó a guardarse).
    once.renewRequestId()
    setOpenOn(null)
  }

  return (
    <Sheet open={open} onOpenChange={(next) => setOpenOn(next ? pathname : null)}>
      <SheetTrigger asChild>
        <Button size="sm" className={className}>
          <PlusIcon aria-hidden="true" />
          Agregar rápido
        </Button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        className={
          isMobile
            ? 'max-h-[90svh] overflow-y-auto rounded-t-xl'
            : 'w-full overflow-y-auto sm:max-w-md'
        }
      >
        <SheetHeader>
          <SheetTitle>Agregar rápido</SheetTitle>
          <SheetDescription>Crea el contacto y su oportunidad en un paso.</SheetDescription>
        </SheetHeader>
        <QuickAddForm
          organizationId={organizationId}
          form={form}
          formError={formError}
          isSubmitting={mutation.isPending}
          run={once.run}
          create={(values, existing) => {
            setFormError(null)
            return mutation.mutateAsync({ values, existing, requestId: once.requestId })
          }}
          onCancel={cancel}
        />
      </SheetContent>
    </Sheet>
  )
}

/**
 * Si el teléfono ya es de un contacto, no se agrega nada solo: se muestra ese contacto y se pregunta "¿Agregar la
 * oportunidad a este cliente?". "Sí, es el mismo" la agrega a ese contacto; "No, es otra persona" borra el
 * teléfono para escribir el de la otra persona (el mismo número no puede ser de dos contactos).
 */
function QuickAddForm({
  organizationId,
  form,
  formError,
  isSubmitting,
  run,
  create,
  onCancel,
}: {
  organizationId: string
  form: UseFormReturn<QuickAddValues>
  formError: string | null
  isSubmitting: boolean
  /** Un envío a la vez (useSubmitOnce). */
  run: (task: () => Promise<unknown>) => Promise<void>
  create: (values: QuickAddValues, existing: DuplicateMatch | null) => Promise<unknown>
  onCancel: () => void
}) {
  const queryClient = useQueryClient()
  const followUpDays = useFollowUpDefaultDays(organizationId)
  const [checking, setChecking] = useState(false)
  // Contacto con el mismo teléfono encontrado justo antes de guardar (la revisión mientras se escribe pudo no
  // haber terminado). Se guarda con el teléfono revisado: si la persona lo cambia, deja de aplicar.
  const [found, setFound] = useState<{ phone: string; match: DuplicateMatch } | null>(null)
  // Respuesta a "¿Agregar la oportunidad a este cliente?": el id del contacto si dijo "Sí, es el mismo".
  const [sameAs, setSameAs] = useState<string | null>(null)
  // Intentó agregar sin responder la pregunta: se le pide que responda primero.
  const [mustAnswer, setMustAnswer] = useState(false)
  // Dijo "No, es otra persona": de quién es el número que se borró (ayuda bajo el teléfono).
  const [otherThan, setOtherThan] = useState<string | null>(null)
  // Cada intento de agregar sin responder lleva el foco a la pregunta (0: ninguno desde el último teléfono).
  const [focusRequest, setFocusRequest] = useState(0)

  // Cambiar el teléfono borra la respuesta: si el número nuevo también es de alguien, se vuelve a preguntar.
  useEffect(() => {
    let previous = form.getValues('phone')
    return form.subscribe({
      name: 'phone',
      formState: { values: true },
      callback: ({ values }) => {
        if (values.phone === previous) return
        previous = values.phone
        setSameAs(null)
        setMustAnswer(false)
        setFocusRequest(0)
      },
    })
  }, [form])

  // Revisión de duplicados mientras se escribe, con una pausa. Teléfono y nombre por separado: escribir el
  // nombre no vuelve a consultar (ni hace parpadear) el aviso del teléfono.
  const [name, phone] = useWatch({ control: form.control, name: ['name', 'phone'] })
  const phoneKey = normalizePhone(phone)
  const debouncedPhoneKey = normalizePhone(useDebouncedValue(phone, 400))
  const debouncedName = useDebouncedValue(quickAddDisplayName(name), 400)
  const phoneCheck = useDuplicateCheck(organizationId, phoneKeys(debouncedPhoneKey))
  const nameCheck = useDuplicateCheck(organizationId, nameKeys(debouncedName || null))

  // Solo cuenta lo revisado con el teléfono que está escrito ahora. La revisión más reciente manda (la de
  // antes de guardar escribe en la misma consulta); mientras no hay una, sirve lo encontrado al enviar.
  const liveMatches = debouncedPhoneKey === phoneKey ? phoneCheck.data : undefined
  const phoneMatch = liveMatches
    ? liveMatches.find((match) => match.reason === 'phone')
    : found?.phone === phoneKey
      ? found.match
      : undefined
  const confirmed = phoneMatch !== undefined && sameAs === phoneMatch.id
  // Igual con el nombre (la base lo compara completo, sin mayúsculas): una revisión hecha con otro nombre ya no
  // aplica. Sin esto, al guardar, el formulario se vacía pero la revisión del nombre anterior (que sigue 400 ms
  // en la pausa) se vuelve a consultar, encuentra el contacto recién creado y el aviso sale mientras el panel se
  // cierra.
  const nameIsCurrent =
    debouncedName.toLocaleLowerCase('es-MX') ===
    quickAddDisplayName(name).toLocaleLowerCase('es-MX')
  const nameMatches = nameIsCurrent
    ? (nameCheck.data ?? []).filter(
        (match) => match.reason === 'name' && match.id !== phoneMatch?.id,
      )
    : []

  /** Nada se agrega sin respuesta: se pide responder y el foco va a la pregunta (en cuanto aparezca). */
  function askFirst(next?: { phone: string; match: DuplicateMatch }) {
    if (next) setFound(next)
    setMustAnswer(true)
    setFocusRequest((count) => count + 1)
  }

  function handleValid(values: QuickAddValues) {
    return run(async () => {
      const e164 = normalizePhone(values.phone)
      if (e164) {
        setChecking(true)
        try {
          // Última revisión justo antes de guardar. La base tiene la última palabra (índice único).
          const keys = phoneKeys(e164)
          const matches = await queryClient.fetchQuery({
            queryKey: contactKeys.duplicates(organizationId, keys),
            queryFn: () => findDuplicates(organizationId, keys),
            staleTime: 0,
          })
          const match = matches.find((item) => item.reason === 'phone')
          if (match) {
            // No se guarda: aparece la pregunta "¿Agregar la oportunidad a este cliente?".
            askFirst({ phone: e164, match })
            return
          }
        } catch {
          // Si la revisión falla, se intenta guardar: la base rechaza el teléfono repetido con un mensaje claro.
        } finally {
          setChecking(false)
        }
      }
      await create(values, null)
    })
  }

  // Con un contacto existente solo hacen falta "¿Qué le interesa?" y el valor: el nombre escrito no se usa.
  // Después de un intento con errores, esos dos campos se revisan mientras se escribe (como hace handleSubmit en
  // el camino normal). Si no, el error se quitaba recién al salir del campo: al tocar el botón, el aviso
  // desaparecía, el botón subía y el toque caía fuera de él.
  const [existingAttempted, setExistingAttempted] = useState(false)
  const [title, value] = useWatch({ control: form.control, name: ['title', 'value'] })
  useEffect(() => {
    if (existingAttempted) void form.trigger(['title', 'value'])
  }, [existingAttempted, form, title, value])

  async function addToExisting(match: DuplicateMatch) {
    const valid = await form.trigger(['title', 'value'], { shouldFocus: true })
    if (!valid) {
      setExistingAttempted(true)
      return
    }
    await run(() => create(form.getValues(), match))
  }

  /** "Sí, es el mismo": se agrega ya si lo demás está bien; si no, la respuesta se recuerda. */
  function confirmSame(match: DuplicateMatch) {
    setSameAs(match.id)
    setMustAnswer(false)
    void addToExisting(match)
  }

  /** "No, es otra persona": ese número no sirve para un contacto nuevo; se borra para escribir el correcto. */
  function rejectSame(match: DuplicateMatch) {
    // flushSync: la ayuda bajo el teléfono ya está cuando el campo recibe el foco (el lector de pantalla la lee).
    flushSync(() => {
      setOtherThan(match.display_name)
      // Vacío, sin error ni "tocado": el aviso de teléfono inválido no sale mientras escribe el nuevo.
      form.resetField('phone')
    })
    form.setFocus('phone')
  }

  const days = followUpDays.data
  const busy = isSubmitting || checking

  return (
    <form
      noValidate
      className="px-4 pb-4"
      onSubmit={(event) => {
        if (phoneMatch) {
          // El teléfono ya es de un contacto: primero la respuesta; con "Sí", la oportunidad va a ese contacto.
          event.preventDefault()
          if (confirmed) void addToExisting(phoneMatch)
          else askFirst()
          return
        }
        void form.handleSubmit(handleValid)(event)
      }}
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <TextField
          control={form.control}
          name="name"
          label="Nombre"
          description="Con apellidos, si los sabes."
          placeholder="Por ejemplo: Ana López"
          autoComplete="off"
          autoCapitalize="words"
          autoFocus
        />
        {nameMatches.length > 0 && (
          <DuplicateAlert organizationId={organizationId} matches={nameMatches} />
        )}
        <TextField
          control={form.control}
          name="phone"
          label="Teléfono"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="55 1234 5678"
          description={
            otherThan && !phoneMatch
              ? `Escribe el teléfono de la otra persona. Ese número ya es de ${otherThan}.`
              : 'Si es de otro país, agrega la lada, por ejemplo +1 415 555 0100.'
          }
        />
        {/* Siempre presente (y fuera del flujo): anuncia la pregunta cuando aparece mientras se escribe. */}
        <p className="sr-only" aria-live="polite">
          {phoneMatch
            ? `Ya tienes a ${phoneMatch.display_name} con ese teléfono. ¿Agregar la oportunidad a este cliente?`
            : ''}
        </p>
        {phoneMatch && (
          <ExistingContactQuestion
            focusRequest={focusRequest}
            match={phoneMatch}
            confirmed={confirmed}
            mustAnswer={mustAnswer}
            onSame={() => confirmSame(phoneMatch)}
            onOther={() => rejectSame(phoneMatch)}
          />
        )}
        <TextField
          control={form.control}
          name="title"
          label="¿Qué le interesa?"
          placeholder="Por ejemplo: afinación mayor"
          autoComplete="off"
        />
        <TextField
          control={form.control}
          name="value"
          label="Valor estimado (opcional)"
          description="En pesos, sin IVA. Por ejemplo 12,500.00."
          placeholder="0.00"
          inputMode="decimal"
          autoComplete="off"
        />
        <p className="text-sm text-muted-foreground">
          {days === undefined
            ? 'La oportunidad entra en la primera etapa de tu embudo.'
            : `La oportunidad entra en la primera etapa de tu embudo y su próximo seguimiento queda en ${formatCountOf(days, 'día', 'días')}.`}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <SubmitButton
            isLoading={busy}
            loadingText="Agregando…"
            // Un nombre largo baja de renglón en lugar de salirse del panel.
            className="h-auto min-h-9 shrink py-2 whitespace-normal"
          >
            {phoneMatch && confirmed
              ? `Agregar la oportunidad a ${phoneMatch.display_name}`
              : 'Agregar'}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

/**
 * El teléfono escrito ya es de un contacto: se muestra quién es y se pregunta si la oportunidad es para él.
 * Enfocable desde el código (tabIndex -1): ahí va el foco si se intenta agregar sin responder.
 */
function ExistingContactQuestion({
  match,
  confirmed,
  mustAnswer,
  focusRequest,
  onSame,
  onOther,
}: {
  match: DuplicateMatch
  confirmed: boolean
  mustAnswer: boolean
  /** Cambia (y es mayor que 0) cuando el foco debe venir aquí, también si la pregunta aparece por eso. */
  focusRequest: number
  onSame: () => void
  onOther: () => void
}) {
  const id = useId()
  const questionId = `${id}-question`
  const hintId = `${id}-hint`
  const showHint = mustAnswer && !confirmed
  const node = useRef<HTMLDivElement>(null)

  // Antes de pintar: el mensaje "Primero dinos…" ya está cuando el lector de pantalla anuncia la pregunta.
  useLayoutEffect(() => {
    if (focusRequest > 0) node.current?.focus()
  }, [focusRequest])

  return (
    <div
      ref={node}
      role="group"
      aria-labelledby={questionId}
      aria-describedby={showHint ? hintId : undefined}
      tabIndex={-1}
      data-testid="quick-add-existing-contact"
      className={cn(
        'space-y-3 rounded-xl border bg-card p-4 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        showHint && 'border-destructive',
      )}
    >
      <p className="text-muted-foreground">Ese teléfono ya es de un cliente:</p>
      <div className="flex items-start gap-3">
        <UserRoundIcon
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium break-words">{match.display_name}</p>
          {match.phone && (
            <p className="numeric text-muted-foreground">{formatPhone(match.phone)}</p>
          )}
          {match.email && <p className="break-all text-muted-foreground">{match.email}</p>}
        </div>
      </div>
      <p id={questionId} className="font-medium">
        ¿Agregar la oportunidad a este cliente?
      </p>
      {showHint && (
        <p id={hintId} className="text-destructive">
          Primero dinos si es el mismo cliente.
        </p>
      )}
      {confirmed && (
        <p className="text-muted-foreground">
          {`Respondiste que sí: la oportunidad se agregará a ${match.display_name}.`}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant={confirmed ? 'secondary' : 'outline'} onClick={onSame}>
          {confirmed && <CheckIcon aria-hidden="true" />}
          Sí, es el mismo
        </Button>
        <Button type="button" variant="outline" onClick={onOther}>
          No, es otra persona
        </Button>
      </div>
    </div>
  )
}

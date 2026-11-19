import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { PlusIcon, TriangleAlertIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { normalizePhone } from '@/lib/phone'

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
      // revisar para que el aviso de duplicado diga lo que hay ahora.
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
  const nameMatches = (nameCheck.data ?? []).filter(
    (match) => match.reason === 'name' && match.id !== phoneMatch?.id,
  )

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
            // No se guarda: aparece el aviso y el botón cambia a "Agregar la oportunidad a …".
            setFound({ phone: e164, match })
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

  const days = followUpDays.data
  const busy = isSubmitting || checking

  return (
    <form
      noValidate
      className="px-4 pb-4"
      onSubmit={(event) => {
        if (phoneMatch) {
          // El teléfono ya es de un contacto: la oportunidad se agrega a ese contacto.
          event.preventDefault()
          void addToExisting(phoneMatch)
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
          description="Si es de otro país, agrega la lada, por ejemplo +1 415 555 0100."
        />
        {phoneMatch && (
          <Alert
            variant="destructive"
            role="status"
            aria-live="polite"
            data-testid="quick-add-phone-duplicate"
          >
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>{`Ya tienes a ${phoneMatch.display_name} con ese teléfono.`}</AlertTitle>
            <AlertDescription>
              No se crea otro contacto: la oportunidad se agrega a {phoneMatch.display_name}. Si es
              otra persona, revisa el teléfono.
            </AlertDescription>
          </Alert>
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
            {phoneMatch ? `Agregar la oportunidad a ${phoneMatch.display_name}` : 'Agregar'}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

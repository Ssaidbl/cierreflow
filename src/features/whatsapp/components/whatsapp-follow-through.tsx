import { CalendarClockIcon, CheckIcon, XIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { activityErrorMessage } from '@/features/activities/errors'
import { leadErrorMessage } from '@/features/leads/errors'
import { taskErrorMessage } from '@/features/tasks/errors'
import {
  followUpGoesToLead,
  useRecordWhatsAppMessage,
  useScheduleWhatsAppFollowUp,
} from '@/features/whatsapp/mutations'
import { clearPendingWhatsApp, type PendingWhatsApp } from '@/features/whatsapp/pending'
import { useSubmitOnce } from '@/hooks/use-submit-once'
import { defaultFollowUpInputValue, fromDateTimeInputValue } from '@/lib/datetime'

const QUICK_OPTIONS = [
  { days: 1, label: 'Mañana' },
  { days: 2, label: 'En 2 días' },
  { days: 7, label: 'En una semana' },
] as const

const LATEST = Date.UTC(2100, 0, 1)

/** Error de la fecha de "Otra fecha", o null si sirve. */
function customDateError(value: string, now = new Date()): string | null {
  const date = fromDateTimeInputValue(value)
  if (!date) return 'Escribe la fecha y la hora.'
  if (date.getTime() <= now.getTime()) return 'Elige una fecha y hora que todavía no pasen.'
  if (date.getTime() >= LATEST) return 'Revisa el año de la fecha.'
  return null
}

/**
 * Después de abrir WhatsApp: "¿Enviaste el mensaje?" y, si sí, el próximo seguimiento. Va dentro de un Sheet
 * (el de "Enviar WhatsApp" o el que reaparece al recargar la página: PendingWhatsAppPrompt).
 */
export function WhatsAppFollowThrough({
  organizationId,
  userId,
  record,
  onRecorded,
  onClose,
}: {
  organizationId: string
  userId: string
  record: PendingWhatsApp
  /** Se guardó en el historial (antes de borrar el pendiente). */
  onRecorded?: () => void
  onClose: () => void
}) {
  const id = useId()
  const [step, setStep] = useState<'confirm' | 'follow-up'>('confirm')
  const [error, setError] = useState<string | null>(null)
  const [customOpen, setCustomOpen] = useState(false)
  const [custom, setCustom] = useState(() => defaultFollowUpInputValue(3))
  const [customError, setCustomError] = useState<string | null>(null)
  const recordMessage = useRecordWhatsAppMessage(organizationId)
  const schedule = useScheduleWhatsAppFollowUp(organizationId)
  const confirmOnce = useSubmitOnce()
  const scheduleOnce = useSubmitOnce()
  const toLead = followUpGoesToLead(record)
  const name = record.contactFirstName.trim() || 'tu cliente'

  function confirmSent() {
    setError(null)
    void confirmOnce.run(async () => {
      try {
        await recordMessage.mutateAsync(record)
      } catch (cause) {
        setError(activityErrorMessage(cause))
        throw cause
      }
      onRecorded?.()
      clearPendingWhatsApp(userId, organizationId, record.id)
      setStep('follow-up')
    })
  }

  function notSent() {
    clearPendingWhatsApp(userId, organizationId, record.id)
    toast.info('No registramos nada.')
    onClose()
  }

  function scheduleAt(dueAt: Date) {
    setError(null)
    void scheduleOnce.run(async () => {
      try {
        await schedule.mutateAsync({ record, dueAt, userId, requestId: scheduleOnce.requestId })
      } catch (cause) {
        setError(toLead ? leadErrorMessage(cause) : taskErrorMessage(cause))
        throw cause
      }
      onClose()
    })
  }

  if (step === 'confirm') {
    return (
      <>
        <SheetHeader className="pr-12">
          <SheetTitle className="text-lg font-semibold">¿Enviaste el mensaje?</SheetTitle>
          <SheetDescription>
            Abrimos WhatsApp con tu mensaje para {name}. CierreFlow no puede saber si lo enviaste:
            dinos tú y lo anotamos en el historial.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-4">
          <FormAlert message={error} />
          <figure className="space-y-1.5">
            <figcaption className="text-xs text-muted-foreground">
              Mensaje que preparaste
            </figcaption>
            <blockquote className="max-h-48 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm whitespace-pre-wrap break-words">
              {record.text}
            </blockquote>
          </figure>
          <div className="flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <Button
              type="button"
              onClick={confirmSent}
              disabled={recordMessage.isPending}
              aria-busy={recordMessage.isPending}
            >
              <CheckIcon aria-hidden="true" />
              {recordMessage.isPending ? 'Guardando…' : 'Sí, lo envié'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={notSent}
              disabled={recordMessage.isPending}
            >
              <XIcon aria-hidden="true" />
              No, no lo envié
            </Button>
          </div>
        </div>
      </>
    )
  }

  const busy = schedule.isPending
  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle className="text-lg font-semibold">Próximo seguimiento</SheetTitle>
        <SheetDescription>
          ¿Cuándo le vuelves a escribir a {name}?{' '}
          {toLead
            ? 'Lo anotamos como el próximo seguimiento de la oportunidad.'
            : 'Te creamos una tarea para que no se te olvide.'}
        </SheetDescription>
      </SheetHeader>
      <div className="space-y-4 px-4 pb-4">
        <FormAlert message={error} />
        <div
          role="group"
          aria-label="Elige cuándo"
          className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3"
        >
          {QUICK_OPTIONS.map((option) => (
            <Button
              key={option.days}
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                const dueAt = fromDateTimeInputValue(defaultFollowUpInputValue(option.days))
                if (dueAt) scheduleAt(dueAt)
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
        {customOpen ? (
          <form
            noValidate
            aria-label="Otra fecha"
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              const message = customDateError(custom)
              setCustomError(message)
              const dueAt = fromDateTimeInputValue(custom)
              if (!message && dueAt) scheduleAt(dueAt)
            }}
          >
            <Field data-invalid={customError !== null}>
              <FieldLabel htmlFor={`${id}-date`}>Fecha y hora del seguimiento</FieldLabel>
              <Input
                id={`${id}-date`}
                type="datetime-local"
                value={custom}
                autoFocus
                onChange={(event) => {
                  setCustom(event.target.value)
                  if (customError) setCustomError(customDateError(event.target.value))
                }}
                aria-invalid={customError !== null}
                aria-describedby={
                  customError ? `${id}-date-description ${id}-date-error` : `${id}-date-description`
                }
              />
              <FieldDescription id={`${id}-date-description`}>Hora de tu negocio.</FieldDescription>
              {customError && <FieldError id={`${id}-date-error`}>{customError}</FieldError>}
            </Field>
            <SubmitButton isLoading={busy} loadingText="Guardando…" className="w-full sm:w-auto">
              Programar seguimiento
            </SubmitButton>
          </form>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={() => setCustomOpen(true)}
          >
            <CalendarClockIcon aria-hidden="true" />
            Otra fecha
          </Button>
        )}
        <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={onClose}>
          Ahora no
        </Button>
      </div>
    </>
  )
}

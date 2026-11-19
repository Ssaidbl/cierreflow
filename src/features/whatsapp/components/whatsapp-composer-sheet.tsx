import { MessageCircleIcon, PencilIcon, TriangleAlertIcon } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import type { Contact } from '@/features/contacts/api'
import { useContact } from '@/features/contacts/hooks'
import type { Lead } from '@/features/leads/api'
import { useContactLeads, useLead } from '@/features/leads/hooks'
import { isActiveLead } from '@/features/leads/rules'
import type { MessageTemplate } from '@/features/message-templates/api'
import { useMessageTemplates } from '@/features/message-templates/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useTeamMembers, type TeamMember } from '@/features/organizations/team'
import { WhatsAppFollowThrough } from '@/features/whatsapp/components/whatsapp-follow-through'
import {
  fillTemplate,
  listVariables,
  memberName,
  templateValues,
  unfilledVariables,
  type TemplateValues,
} from '@/features/whatsapp/fill'
import { buildWhatsAppLink, isWhatsAppReady, normalizeLineBreaks } from '@/features/whatsapp/link'
import {
  dismissPendingWhatsApp,
  savePendingWhatsApp,
  setComposerOpen,
  type PendingWhatsApp,
} from '@/features/whatsapp/pending'
import { useIsMobile } from '@/hooks/use-mobile'
import type { ReturnFocusHandlers } from '@/hooks/use-return-focus'
import { toUserMessage } from '@/lib/errors'
import { formatCount, formatCurrency } from '@/lib/format'
import { newRequestId } from '@/lib/idempotency'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'

const MESSAGE_MAX_LENGTH = 1000
const NO_TEMPLATE = 'sin-plantilla'
const NO_LEAD = 'ninguna'

/** A quién se le escribe. Con `leadId`, sobre esa oportunidad; sin ella, se elige entre las activas. */
export type WhatsAppTarget = { contactId: string; leadId: string | null }

/** Panel "Enviar WhatsApp": abajo en el celular, a la derecha en la computadora. */
export function WhatsAppComposerSheet({
  organizationId,
  target,
  open,
  onOpenChange,
  returnFocus,
}: {
  organizationId: string
  target: WhatsAppTarget
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Sin SheetTrigger: al cerrar, el foco vuelve al botón que lo abrió (useWhatsAppComposer). */
  returnFocus: ReturnFocusHandlers
}) {
  const isMobile = useIsMobile()
  const { user } = useAuth()
  // Mensaje ya abierto en WhatsApp: el panel pasa a "¿Enviaste el mensaje?".
  const [record, setRecord] = useState<PendingWhatsApp | null>(null)

  // Mientras este panel está abierto, la pregunta global (PendingWhatsAppPrompt) no se muestra.
  useEffect(() => {
    if (!open) return
    setComposerOpen(true)
    return () => setComposerOpen(false)
  }, [open])

  function handleOpenChange(next: boolean) {
    if (!next) {
      // Cerrar sin responder: la pregunta vuelve a aparecer al recargar la página, no de inmediato.
      if (record) dismissPendingWhatsApp(record.id)
      setRecord(null)
    }
    onOpenChange(next)
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side={isMobile ? 'bottom' : 'right'}
        className={cn(
          'overflow-y-auto',
          isMobile ? 'max-h-[92svh] rounded-t-xl' : 'w-full sm:max-w-md',
        )}
        onOpenAutoFocus={returnFocus.onOpenAutoFocus}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      >
        {open &&
          (record ? (
            <WhatsAppFollowThrough
              organizationId={organizationId}
              userId={user?.id ?? ''}
              record={record}
              onClose={() => handleOpenChange(false)}
            />
          ) : (
            <Composer
              organizationId={organizationId}
              target={target}
              userId={user?.id ?? ''}
              onOpened={setRecord}
            />
          ))}
      </SheetContent>
    </Sheet>
  )
}

function Header({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SheetHeader className="pr-12">
      <SheetTitle className="text-lg font-semibold break-words">{title}</SheetTitle>
      <SheetDescription>{children}</SheetDescription>
    </SheetHeader>
  )
}

/** Carga el contacto, la oportunidad, las plantillas y el equipo; luego muestra el formulario. */
function Composer({
  organizationId,
  target,
  userId,
  onOpened,
}: {
  organizationId: string
  target: WhatsAppTarget
  userId: string
  onOpened: (record: PendingWhatsApp) => void
}) {
  const { organization } = useCurrentOrganization()
  const withLead = target.leadId !== null
  const contact = useContact(organizationId, target.contactId)
  const lead = useLead(organizationId, target.leadId ?? '', withLead)
  const contactLeads = useContactLeads(organizationId, target.contactId, !withLead)
  const templates = useMessageTemplates(organizationId)
  const team = useTeamMembers(organizationId)
  const leads = withLead ? lead : contactLeads

  if (contact.isPending || leads.isPending || templates.isPending || team.isPending) {
    return (
      <>
        <Header title="Enviar WhatsApp">Preparando el mensaje…</Header>
        <div className="space-y-4 px-4 pb-4" aria-busy="true" aria-label="Cargando el mensaje">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-9 w-40" />
        </div>
      </>
    )
  }

  const error = contact.error ?? leads.error ?? templates.error
  if (error) {
    return (
      <>
        <Header title="Enviar WhatsApp">No pudimos preparar el mensaje.</Header>
        <div className="space-y-3 px-4 pb-4">
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertDescription>{toUserMessage(error)}</AlertDescription>
          </Alert>
          <Button
            variant="outline"
            onClick={() => {
              void contact.refetch()
              void leads.refetch()
              void templates.refetch()
            }}
          >
            Intentar de nuevo
          </Button>
        </div>
      </>
    )
  }

  const contactData = contact.data
  const fixedLead = withLead ? (lead.data ?? null) : null
  // En la papelera (o borrado) no se escribe: el registro no se podría guardar en su historial.
  if (!contactData || contactData.deleted_at !== null) {
    return (
      <Header title="Enviar WhatsApp">
        Este contacto ya no está disponible: lo borraron o está en la papelera.
      </Header>
    )
  }
  if (withLead && (!fixedLead || fixedLead.deleted_at !== null)) {
    return (
      <Header title="Enviar WhatsApp">
        Esta oportunidad ya no está disponible: la borraron o está en la papelera.
      </Header>
    )
  }
  if (!isWhatsAppReady(contactData.phone)) {
    return (
      <>
        <Header title={`Enviar WhatsApp a ${contactData.first_name}`}>
          Este contacto no tiene un teléfono válido para WhatsApp.
        </Header>
        <div className="px-4 pb-4">
          <Button variant="outline" asChild>
            <Link to={`/app/${organizationId}/contactos/${contactData.id}/editar`}>
              <PencilIcon aria-hidden="true" />
              Agregar teléfono para WhatsApp
            </Link>
          </Button>
        </div>
      </>
    )
  }

  return (
    <ComposeForm
      organizationId={organizationId}
      organizationName={organization.name}
      userId={userId}
      contact={{ ...contactData, phone: contactData.phone }}
      fixedLead={fixedLead}
      activeLeads={withLead ? [] : (contactLeads.data ?? []).filter(isActiveLead)}
      templates={templates.data ?? []}
      team={team.data}
      onOpened={onOpened}
    />
  )
}

function ComposeForm({
  organizationId,
  organizationName,
  userId,
  contact,
  fixedLead,
  activeLeads,
  templates,
  team,
  onOpened,
}: {
  organizationId: string
  organizationName: string
  userId: string
  contact: Contact & { phone: string }
  fixedLead: Lead | null
  /** Oportunidades activas del contacto (las más recientes primero), solo si no hay una fija. */
  activeLeads: Lead[]
  templates: MessageTemplate[]
  team: TeamMember[] | undefined
  onOpened: (record: PendingWhatsApp) => void
}) {
  const id = useId()
  const [templateId, setTemplateId] = useState(NO_TEMPLATE)
  const [leadChoice, setLeadChoice] = useState(activeLeads[0]?.id ?? NO_LEAD)
  const [text, setText] = useState('')

  const leadFor = (choice: string) =>
    fixedLead ?? activeLeads.find((item) => item.id === choice) ?? null
  const valuesFor = (choice: string): TemplateValues => {
    const lead = leadFor(choice)
    return templateValues({
      contactFirstName: contact.first_name,
      organizationName,
      lead,
      leadOwnerName: lead ? memberName(team, lead.owner_id) : null,
      contactOwnerName: memberName(team, contact.owner_id),
      senderName: memberName(team, userId),
    })
  }
  const fill = (nextTemplateId: string, choice: string) => {
    const template = templates.find((item) => item.id === nextTemplateId)
    setText(template ? fillTemplate(template.body, valuesFor(choice)).text : '')
  }

  const selectedLead = leadFor(leadChoice)
  const values = valuesFor(leadChoice)
  const template = templates.find((item) => item.id === templateId) ?? null
  const unfilled = unfilledVariables(text)
  const withoutData = unfilled.filter((name) => !values[name])
  const withData = unfilled.filter((name) => values[name])
  const tooLong = text.length > MESSAGE_MAX_LENGTH
  const isEmpty = text.trim() === ''
  const href = buildWhatsAppLink(contact.phone, text)
  const canOpen = !isEmpty && !tooLong && unfilled.length === 0 && href !== null

  function handleOpen() {
    const record: PendingWhatsApp = {
      id: newRequestId(),
      contactId: contact.id,
      leadId: selectedLead?.id ?? null,
      leadActive: selectedLead ? isActiveLead(selectedLead) : false,
      contactFirstName: contact.first_name,
      text: normalizeLineBreaks(text),
      templateName: template?.name ?? null,
      createdAt: Date.now(),
    }
    // Se guarda antes de salir: en el celular WhatsApp puede cerrar esta pestaña.
    savePendingWhatsApp(userId, organizationId, record)
    // El panel cambia después de que el navegador siga el enlace (no se quita el enlace a mitad del clic).
    window.setTimeout(() => onOpened(record), 0)
  }

  return (
    <>
      <Header title={`Enviar WhatsApp a ${contact.first_name}`}>
        <span className="numeric">{formatPhone(contact.phone)}</span>
        {fixedLead && <> · {fixedLead.title}</>}
      </Header>
      <div className="space-y-5 px-4 pb-4">
        <Field>
          <FieldLabel htmlFor={`${id}-template`}>Plantilla</FieldLabel>
          <Select
            value={templateId}
            onValueChange={(next) => {
              setTemplateId(next)
              fill(next, leadChoice)
            }}
          >
            <SelectTrigger
              id={`${id}-template`}
              className="w-full"
              aria-describedby={`${id}-template-description`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TEMPLATE}>Sin plantilla</SelectItem>
              {templates.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription id={`${id}-template-description`}>
            {templates.length === 0
              ? 'Tu negocio todavía no tiene plantillas de mensaje: escribe el mensaje abajo.'
              : 'Al elegir una plantilla, el mensaje se llena con los datos del contacto (y reemplaza lo que hayas escrito).'}
          </FieldDescription>
        </Field>

        {!fixedLead && activeLeads.length > 0 && (
          <Field>
            <FieldLabel htmlFor={`${id}-lead`}>¿Sobre qué oportunidad?</FieldLabel>
            <Select
              value={leadChoice}
              onValueChange={(next) => {
                setLeadChoice(next)
                if (templateId !== NO_TEMPLATE) fill(templateId, next)
              }}
            >
              <SelectTrigger
                id={`${id}-lead`}
                className="w-full"
                aria-describedby={`${id}-lead-description`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {activeLeads.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                    {item.value > 0 && ` · ${formatCurrency(item.value)}`}
                  </SelectItem>
                ))}
                <SelectItem value={NO_LEAD}>Ninguna</SelectItem>
              </SelectContent>
            </Select>
            <FieldDescription id={`${id}-lead-description`}>
              El registro queda en su historial y de ahí salen el servicio y el monto.
            </FieldDescription>
          </Field>
        )}

        <Field data-invalid={tooLong}>
          <FieldLabel htmlFor={`${id}-message`}>Mensaje</FieldLabel>
          <Textarea
            id={`${id}-message`}
            value={text}
            rows={7}
            maxLength={MESSAGE_MAX_LENGTH}
            placeholder={`Hola ${contact.first_name}, …`}
            onChange={(event) => setText(event.target.value)}
            aria-invalid={tooLong}
            aria-describedby={`${id}-message-description ${id}-message-count`}
          />
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <FieldDescription id={`${id}-message-description`} className="flex-1">
              Así le llega. Puedes cambiarlo antes de abrir WhatsApp.
            </FieldDescription>
            <p
              id={`${id}-message-count`}
              className={cn(
                'numeric text-xs text-muted-foreground',
                tooLong && 'font-medium text-destructive',
              )}
            >
              {formatCount(text.length)} de {formatCount(MESSAGE_MAX_LENGTH)} caracteres
            </p>
          </div>
          {tooLong && (
            <FieldError>
              El mensaje puede tener hasta {formatCount(MESSAGE_MAX_LENGTH)} caracteres.
            </FieldError>
          )}
        </Field>

        {(withoutData.length > 0 || withData.length > 0) && (
          <Alert
            data-testid="whatsapp-missing-variables"
            className="border-warning/30 bg-warning-soft text-warning"
          >
            <TriangleAlertIcon aria-hidden="true" />
            <AlertDescription className="space-y-1 text-foreground">
              {withoutData.length > 0 && (
                <p>
                  Este mensaje usa {listVariables(withoutData)}, pero no hay un dato para{' '}
                  {withoutData.length === 1
                    ? 'llenarlo. Escríbelo o bórralo.'
                    : 'llenarlos. Escríbelos o bórralos.'}
                </p>
              )}
              {withData.length > 0 && (
                <p>
                  Cambia {listVariables(withData)} por el dato o{' '}
                  {withData.length === 1 ? 'bórralo.' : 'bórralos.'}
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          {canOpen ? (
            <Button asChild className="w-full sm:w-auto">
              <a href={href} target="_blank" rel="noopener noreferrer" onClick={handleOpen}>
                <MessageCircleIcon aria-hidden="true" />
                Abrir WhatsApp
                <span className="sr-only"> (se abre en otra pestaña)</span>
              </a>
            </Button>
          ) : (
            <Button type="button" disabled className="w-full sm:w-auto">
              <MessageCircleIcon aria-hidden="true" />
              Abrir WhatsApp
            </Button>
          )}
          {isEmpty && (
            <p className="text-sm text-muted-foreground">
              Elige una plantilla o escribe el mensaje para abrir WhatsApp.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Se abre WhatsApp con el mensaje listo; tú lo envías. CierreFlow no envía nada por ti.
          </p>
        </div>
      </div>
    </>
  )
}

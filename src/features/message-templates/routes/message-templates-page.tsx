import { MessageSquareTextIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { useRef, useState, type RefObject } from 'react'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { MessageTemplate } from '@/features/message-templates/api'
import {
  MessageTemplateFormSheet,
  type MessageTemplateSheetMode,
} from '@/features/message-templates/components/message-template-form-sheet'
import { TemplateBodyPreview } from '@/features/message-templates/components/template-body-preview'
import { useMessageTemplates } from '@/features/message-templates/hooks'
import { useDeleteMessageTemplate } from '@/features/message-templates/mutations'
import { MESSAGE_TEMPLATES_LIMIT } from '@/features/message-templates/schemas'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useReturnFocus } from '@/hooks/use-return-focus'

function DeleteTemplateButton({
  template,
  disabled,
  onConfirm,
}: {
  template: MessageTemplate
  disabled: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Eliminar la plantilla ${template.name}`}
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`¿Eliminar la plantilla "${template.name}"?`}</AlertDialogTitle>
          <AlertDialogDescription>
            Tu equipo ya no podrá elegirla al escribirle a un cliente. Los mensajes que ya se
            registraron no cambian. Esto no se puede deshacer, pero puedes volver a crearla.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Eliminar plantilla
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function TemplateList({
  templates,
  busy,
  onEdit,
  onDelete,
  listRef,
}: {
  templates: MessageTemplate[]
  busy: boolean
  onEdit: (template: MessageTemplate, opener: HTMLElement) => void
  onDelete: (template: MessageTemplate) => void
  listRef: RefObject<HTMLUListElement | null>
}) {
  return (
    <ul
      ref={listRef}
      // Enfocable solo desde el código: ahí vuelve el foco al cerrar el panel si su botón ya no está.
      tabIndex={-1}
      className="space-y-3 outline-none"
      aria-label="Plantillas de mensaje"
      aria-busy={busy}
    >
      {templates.map((template) => (
        <li
          key={template.id}
          data-testid="message-template"
          className="flex items-start gap-3 rounded-lg border bg-card p-4"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="font-medium break-words" data-testid="message-template-name">
              {template.name}
            </h3>
            <TemplateBodyPreview body={template.body} className="line-clamp-3" />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={`Editar la plantilla ${template.name}`}
              onClick={(event) => onEdit(template, event.currentTarget)}
            >
              <PencilIcon aria-hidden="true" />
            </Button>
            <DeleteTemplateButton
              template={template}
              disabled={busy}
              onConfirm={() => onDelete(template)}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Configuración → Mensajes: las plantillas de WhatsApp del negocio (Owner y Admin; el layout lo verifica). */
export function MessageTemplatesPage() {
  const { organization } = useCurrentOrganization()
  const templates = useMessageTemplates(organization.id)
  const remove = useDeleteMessageTemplate(organization.id)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [mode, setMode] = useState<MessageTemplateSheetMode>({ kind: 'create' })
  const listRef = useRef<HTMLUListElement>(null)
  // Al cerrar el panel, el foco vuelve al botón que lo abrió; si ya no está (la primera plantilla reemplaza el
  // estado vacío), a la lista.
  const returnFocus = useReturnFocus(() => listRef.current)

  const list = templates.data ?? []
  const atLimit = list.length >= MESSAGE_TEMPLATES_LIMIT

  function openCreate(opener: HTMLElement) {
    returnFocus.remember(opener)
    setMode({ kind: 'create' })
    setSheetOpen(true)
  }

  function openEdit(template: MessageTemplate, opener: HTMLElement) {
    returnFocus.remember(opener)
    setMode({ kind: 'edit', template })
    setSheetOpen(true)
  }

  return (
    <div className="space-y-6">
      <title>{`Mensajes · ${organization.name} · CierreFlow`}</title>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Mensajes de WhatsApp</h2>
          </CardTitle>
          <CardDescription className="space-y-2">
            <p>
              Plantillas para escribirle a un cliente por WhatsApp desde su contacto o su
              oportunidad. CierreFlow solo abre WhatsApp con el texto listo; tú lo revisas y lo
              envías desde tu WhatsApp.
            </p>
            <p>
              Todo tu equipo puede usarlas. Solo el propietario y los administradores pueden
              crearlas, editarlas o eliminarlas.
            </p>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {templates.isError ? (
            <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />
          ) : templates.isPending ? (
            <div className="space-y-3" aria-busy="true" aria-label="Cargando las plantillas">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-24 w-full" />
              ))}
            </div>
          ) : list.length === 0 ? (
            <EmptyState
              icon={MessageSquareTextIcon}
              title="Todavía no tienes plantillas"
              description="Crea una con el mensaje que más mandas (un saludo, un recordatorio, el seguimiento de una cotización) y tu equipo lo tendrá listo cada vez que le escriba a un cliente."
              action={
                <Button onClick={(event) => openCreate(event.currentTarget)}>
                  <PlusIcon aria-hidden="true" />
                  Nueva plantilla
                </Button>
              }
            />
          ) : (
            <>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground" data-testid="message-templates-count">
                  {atLimit
                    ? `Tienes ${list.length} plantillas, el máximo. Elimina una para crear otra.`
                    : `${list.length} ${list.length === 1 ? 'plantilla' : 'plantillas'} de ${MESSAGE_TEMPLATES_LIMIT} posibles.`}
                </p>
                <Button
                  onClick={(event) => openCreate(event.currentTarget)}
                  disabled={atLimit}
                  className="w-fit"
                >
                  <PlusIcon aria-hidden="true" />
                  Nueva plantilla
                </Button>
              </div>
              <TemplateList
                templates={list}
                busy={remove.isPending}
                onEdit={openEdit}
                onDelete={(template) => remove.mutate(template)}
                listRef={listRef}
              />
            </>
          )}
        </CardContent>
      </Card>
      <MessageTemplateFormSheet
        organizationId={organization.id}
        templates={list}
        mode={mode}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        returnFocus={returnFocus}
      />
    </div>
  )
}

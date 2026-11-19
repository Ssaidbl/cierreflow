import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlertIcon, LayoutTemplateIcon } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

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
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { Stage } from '@/features/leads/api'
import { messageTemplateKeys, useMessageTemplates } from '@/features/message-templates/hooks'
import type { BusinessSector } from '@/features/sectors/api'
import { useBusinessSectors, useSectorMessageTemplates } from '@/features/sectors/hooks'
import {
  appliedTemplateMessage,
  blockedStages,
  missingSectorMessages,
  previewSectorTemplate,
  stagesSummary,
} from '@/features/sectors/template-preview'
import { applySectorTemplate } from '@/features/settings/api'
import { applySectorTemplateKey, useBusinessDetails } from '@/features/settings/hooks'
import { toUserMessage } from '@/lib/errors'

const count = new Intl.NumberFormat('es-MX')
const listFormat = new Intl.ListFormat('es-MX', { style: 'long', type: 'conjunction' })
// Un nombre de etapa puede tener hasta 60 caracteres: la pastilla crece hacia abajo en vez de cortarlo.
const WRAP = 'h-auto min-h-5.5 py-0.5 text-left whitespace-normal'

/** Una lista de etapas del diálogo ("Se agregan", "Se quitan", "Se conservan"). */
function StageGroup({
  title,
  names,
  variant,
}: {
  title: string
  names: string[]
  variant: 'sky' | 'destructive' | 'secondary'
}) {
  const id = useId()
  return (
    <section className="space-y-1.5">
      <h3 id={id} className="text-sm font-medium">
        {title}
      </h3>
      {names.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguna</p>
      ) : (
        <ul aria-labelledby={id} className="flex flex-wrap gap-1.5">
          {names.map((name) => (
            <li key={name}>
              <Badge variant={variant} className={WRAP}>
                {name}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function messagesText(missing: { name: string }[] | null): string {
  if (missing === null) {
    return 'También agregamos los mensajes de WhatsApp de tu giro que te falten; no borramos ni cambiamos los tuyos.'
  }
  if (missing.length === 0) {
    return 'No agregamos mensajes de WhatsApp: ya tienes uno de cada tipo de los que trae tu giro (o uno con el mismo nombre). No borramos ni cambiamos los tuyos.'
  }
  const names = listFormat.format(missing.map((message) => message.name))
  return missing.length === 1
    ? `También agregamos 1 mensaje de WhatsApp de tu giro que te falta: ${names}. No borramos ni cambiamos los tuyos.`
    : `También agregamos ${count.format(missing.length)} mensajes de WhatsApp de tu giro que te faltan: ${names}. No borramos ni cambiamos los tuyos.`
}

function ApplyTemplateDialog({
  organizationId,
  sector,
  stages,
  leadCounts,
  disabled,
  onApplied,
}: {
  organizationId: string
  sector: BusinessSector
  stages: Stage[]
  leadCounts: Record<string, number> | undefined
  disabled: boolean
  onApplied: () => Promise<void>
}) {
  const queryClient = useQueryClient()
  const sectors = useBusinessSectors()
  const [open, setOpen] = useState(false)
  const orgMessages = useMessageTemplates(organizationId)
  const sectorMessages = useSectorMessageTemplates(sector.code)

  const preview = useMemo(
    () => previewSectorTemplate(stages, sector.stages),
    [stages, sector.stages],
  )
  const closedNames = stages.filter((stage) => stage.stage_type !== 'open').map((s) => s.name)
  const blocked = leadCounts ? blockedStages(preview.removed, leadCounts) : []
  const missing =
    orgMessages.data && sectorMessages.data
      ? missingSectorMessages(sectorMessages.data, orgMessages.data)
      : null
  const nothingToDo = preview.unchanged && missing?.length === 0
  const isBlocked = blocked.length > 0

  const apply = useMutation({
    mutationKey: applySectorTemplateKey(organizationId),
    mutationFn: () => applySectorTemplate(organizationId),
    onSuccess: async (result) => {
      await Promise.all([
        onApplied(),
        queryClient.invalidateQueries({ queryKey: messageTemplateKeys.all(organizationId) }),
      ])
      const appliedName =
        sectors.data?.find((item) => item.code === result.sector)?.name ?? sector.name
      toast.success(appliedTemplateMessage(appliedName, result))
    },
    onError: async (error) => {
      // P0001: alguien movió una oportunidad a una etapa que se quitaría; se recargan los conteos.
      toast.error(toUserMessage(error))
      await onApplied()
    },
  })

  const summary = stagesSummary(preview.result, closedNames)
  const description = preview.unchanged
    ? 'Tu embudo ya tiene las etapas de tu giro.'
    : preview.added.length === 0 && preview.removed.length === 0
      ? `Tu embudo ya tiene las etapas de tu giro; solo cambiamos su orden: ${summary}.`
      : `Así queda tu embudo: ${summary}.`

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          // La vista previa necesita los conteos de oportunidades y saber qué mensajes ya hay (si esa consulta
          // falla, el diálogo lo dice de forma general).
          disabled={
            disabled ||
            apply.isPending ||
            leadCounts === undefined ||
            orgMessages.isPending ||
            sectorMessages.isPending
          }
          className="w-fit"
        >
          <LayoutTemplateIcon aria-hidden="true" />
          {apply.isPending ? 'Aplicando la plantilla…' : 'Aplicar plantilla de mi giro'}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isBlocked
              ? `Todavía no se puede aplicar la plantilla de ${sector.name}`
              : nothingToDo
                ? `Ya tienes la plantilla de ${sector.name}`
                : `¿Aplicar la plantilla de ${sector.name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {isBlocked && (
          <Alert variant="destructive" data-testid="sector-template-blocked">
            <CircleAlertIcon aria-hidden="true" />
            <AlertDescription className="space-y-2">
              <p>
                {blocked.length === 1
                  ? 'Esta etapa se quitaría, pero tiene oportunidades (contando las de la papelera). Mueve sus oportunidades a otra etapa primero.'
                  : 'Estas etapas se quitarían, pero tienen oportunidades (contando las de la papelera). Mueve sus oportunidades a otra etapa primero.'}
              </p>
              <ul className="space-y-1" aria-label="Etapas con oportunidades">
                {blocked.map(({ stage, leads }) => (
                  <li key={stage.id} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium text-foreground">
                      {stage.name}: {count.format(leads)}{' '}
                      {leads === 1 ? 'oportunidad' : 'oportunidades'}
                    </span>
                    <Link
                      to={`/app/${organizationId}/oportunidades/lista?etapa=${stage.id}`}
                      aria-label={`Ver oportunidades de ${stage.name}`}
                      onClick={() => setOpen(false)}
                    >
                      Ver oportunidades
                    </Link>
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {!preview.unchanged && (
          <div className="grid gap-3" data-testid="sector-template-preview">
            <StageGroup title="Se agregan" names={preview.added} variant="sky" />
            <StageGroup
              title="Se quitan"
              names={preview.removed.map((stage) => stage.name)}
              variant="destructive"
            />
            <StageGroup
              title="Se conservan"
              names={preview.kept.map((stage) => stage.name)}
              variant="secondary"
            />
          </div>
        )}

        {!isBlocked && (
          <p className="text-sm text-muted-foreground" data-testid="sector-template-messages">
            {nothingToDo
              ? 'No hay nada que aplicar: tampoco hay mensajes de WhatsApp de tu giro que agregar.'
              : messagesText(missing)}
          </p>
        )}

        <AlertDialogFooter>
          {nothingToDo ? (
            <AlertDialogCancel>Cerrar</AlertDialogCancel>
          ) : (
            <>
              <AlertDialogCancel>{isBlocked ? 'Cerrar' : 'Cancelar'}</AlertDialogCancel>
              <AlertDialogAction disabled={isBlocked} onClick={() => apply.mutate()}>
                Aplicar plantilla
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Configuración → Embudo: el giro del negocio, las etapas que sugiere y "Aplicar plantilla de mi giro"
 * (apply_sector_template). La vista previa usa las mismas reglas que la base (template-preview.ts).
 */
export function SectorTemplateCard({
  organizationId,
  stages,
  leadCounts,
  disabled,
  onApplied,
}: {
  organizationId: string
  stages: Stage[]
  leadCounts: Record<string, number> | undefined
  disabled: boolean
  onApplied: () => Promise<void>
}) {
  const details = useBusinessDetails(organizationId)
  const sectors = useBusinessSectors()
  const sector = sectors.data?.find((item) => item.code === details.data?.sector)
  const closedStages = stages.filter((stage) => stage.stage_type !== 'open')

  return (
    <Card data-testid="sector-template-card">
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Plantilla de tu giro</h2>
        </CardTitle>
        <CardDescription>
          Las etapas y los mensajes de WhatsApp que sugerimos para tu giro. Antes de aplicarla te
          mostramos qué cambia; no se pierde ninguna oportunidad.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {details.isError || sectors.isError ? (
          <ErrorState
            error={details.error ?? sectors.error}
            onRetry={() => {
              if (details.isError) void details.refetch()
              if (sectors.isError) void sectors.refetch()
            }}
          />
        ) : details.isPending || sectors.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando la plantilla de tu giro">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-9 w-56" />
          </div>
        ) : !sector ? (
          <p className="text-sm text-muted-foreground">
            No encontramos tu giro en la lista. Elígelo de nuevo en{' '}
            <Link to={`/app/${organizationId}/configuracion/negocio`} className="link">
              Configuración → Negocio
            </Link>
            .
          </p>
        ) : (
          <>
            <p className="text-sm">
              Tu giro: <span className="font-medium">{sector.name}</span>.{' '}
              <span className="text-muted-foreground">
                Lo cambias en{' '}
                <Link to={`/app/${organizationId}/configuracion/negocio`} className="link">
                  Configuración → Negocio
                </Link>
                .
              </span>
            </p>
            <ol
              className="flex flex-wrap items-center gap-1.5"
              aria-label={`Etapas de la plantilla de ${sector.name}`}
              data-testid="sector-template-stages"
            >
              {sector.stages.map((name) => (
                <li key={name}>
                  <Badge variant="sky" className={WRAP}>
                    {name}
                  </Badge>
                </li>
              ))}
              {/* Ganado y Perdido no cambian: se muestran con el nombre que tengan en el embudo. */}
              {closedStages.map((stage) => (
                <li key={stage.id}>
                  <Badge
                    variant={stage.stage_type === 'won' ? 'success' : 'destructive'}
                    className={WRAP}
                  >
                    {stage.name}
                  </Badge>
                </li>
              ))}
            </ol>
            <ApplyTemplateDialog
              organizationId={organizationId}
              sector={sector}
              stages={stages}
              leadCounts={leadCounts}
              disabled={disabled}
              onApplied={onApplied}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

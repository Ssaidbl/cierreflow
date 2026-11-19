import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { Pipeline, Stage } from '@/features/leads/api'
import { leadKeys, pipelineKey, usePipeline } from '@/features/leads/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { SectorTemplateCard } from '@/features/settings/components/sector-template-card'
import { applySectorTemplateKey } from '@/features/settings/hooks'
import {
  addStage,
  countLeadsByStage,
  deleteStage,
  renamePipeline,
  renameStage,
  reorderStages,
} from '@/features/settings/api'
import {
  isDuplicateStageName,
  pipelineNameSchema,
  stageNameSchema,
} from '@/features/settings/schemas'
import { errorCode, toUserMessage } from '@/lib/errors'

const count = new Intl.NumberFormat('es-MX')
const DUPLICATE = 'Ya hay una etapa con ese nombre.'

function stageError(error: unknown): string {
  return errorCode(error) === '23505' ? DUPLICATE : toUserMessage(error)
}

/** Después de cualquier cambio: el embudo (también lo usa el tablero), sus conteos y la bitácora. */
function useRefreshPipeline(organizationId: string) {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: pipelineKey(organizationId) }),
      queryClient.invalidateQueries({ queryKey: leadKeys.all(organizationId) }),
      queryClient.invalidateQueries({ queryKey: ['audit', organizationId] }),
    ])
  }
}

/** Campo de nombre con Guardar / Cancelar, validado en línea. */
function NameEditor({
  label,
  initial,
  validate,
  onSave,
  onCancel,
  isSaving,
}: {
  label: string
  initial: string
  validate: (value: string) => string | null
  onSave: (value: string) => void
  onCancel?: () => void
  isSaving: boolean
}) {
  const id = useId()
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validate(value)
    setError(problem)
    if (!problem) onSave(value.trim())
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-start"
    >
      <Field data-invalid={error !== null} className="flex-1">
        <FieldLabel htmlFor={id} className="sr-only">
          {label}
        </FieldLabel>
        <Input
          id={id}
          value={value}
          autoFocus
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => {
            setValue(event.target.value)
            if (error) setError(validate(event.target.value))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && onCancel) onCancel()
          }}
        />
        {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={isSaving}>
          <CheckIcon aria-hidden="true" />
          Guardar
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={isSaving}>
            <XIcon aria-hidden="true" />
            Cancelar
          </Button>
        )}
      </div>
    </form>
  )
}

function DeleteStageButton({
  organizationId,
  stage,
  leadCount,
  disabled,
  onConfirm,
}: {
  organizationId: string
  stage: Stage
  leadCount: number | undefined
  disabled: boolean
  onConfirm: () => void
}) {
  const blocked = (leadCount ?? 0) > 0
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Eliminar la etapa ${stage.name}`}
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {blocked
              ? `No se puede eliminar "${stage.name}" todavía`
              : `¿Eliminar la etapa "${stage.name}"?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {blocked
              ? leadCount === 1
                ? 'Tiene 1 oportunidad (contando las de la papelera). Muévela a otra etapa y después podrás eliminarla.'
                : `Tiene ${count.format(leadCount ?? 0)} oportunidades (contando las de la papelera). Muévelas a otra etapa y después podrás eliminarla.`
              : 'La etapa desaparece del tablero. Esto no se puede deshacer, pero puedes volver a crearla.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {blocked ? (
            <>
              <AlertDialogCancel>Entendido</AlertDialogCancel>
              <AlertDialogAction asChild>
                <Link to={`/app/${organizationId}/oportunidades/lista?etapa=${stage.id}`}>
                  Ver sus oportunidades
                </Link>
              </AlertDialogAction>
            </>
          ) : (
            <>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onConfirm}>
                Eliminar etapa
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function PipelineEditor({
  organizationId,
  pipeline,
}: {
  organizationId: string
  pipeline: Pipeline
}) {
  const refresh = useRefreshPipeline(organizationId)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingPipeline, setEditingPipeline] = useState(false)
  const [newName, setNewName] = useState('')
  const [newError, setNewError] = useState<string | null>(null)
  const newId = useId()

  const stages = pipeline.stages
  const openStages = stages.filter((stage) => stage.stage_type === 'open')
  const closedStages = stages.filter((stage) => stage.stage_type !== 'open')

  const counts = useQuery({
    queryKey: [...pipelineKey(organizationId), 'stage-counts', stages.map((stage) => stage.id)],
    queryFn: () =>
      countLeadsByStage(
        organizationId,
        stages.map((stage) => stage.id),
      ),
  })

  const validateStageName = (exceptId?: string) => (value: string) => {
    const parsed = stageNameSchema.safeParse(value)
    if (!parsed.success) return parsed.error.issues[0]?.message ?? 'Nombre no válido.'
    return isDuplicateStageName(parsed.data, stages, exceptId) ? DUPLICATE : null
  }

  const rename = useMutation({
    mutationFn: ({ stage, name }: { stage: Stage; name: string }) =>
      renameStage(organizationId, stage.id, name),
    onSuccess: async (_, { name }) => {
      setEditingId(null)
      await refresh()
      toast.success(`La etapa ahora se llama "${name}".`)
    },
    onError: (error) => toast.error(stageError(error)),
  })

  const renamePipelineMutation = useMutation({
    mutationFn: (name: string) => renamePipeline(organizationId, pipeline.id, name),
    onSuccess: async () => {
      setEditingPipeline(false)
      await refresh()
      toast.success('Guardamos el nombre del embudo.')
    },
    onError: (error) =>
      toast.error(
        errorCode(error) === '23505' ? 'Ya hay un embudo con ese nombre.' : toUserMessage(error),
      ),
  })

  const move = useMutation({
    mutationFn: (ids: string[]) => reorderStages(pipeline.id, ids),
    onSuccess: async () => {
      await refresh()
      toast.success('Guardamos el nuevo orden.')
    },
    onError: async (error) => {
      toast.error(toUserMessage(error))
      await refresh()
    },
  })

  const add = useMutation({
    mutationFn: (name: string) => addStage(pipeline.id, name),
    onSuccess: async (_, name) => {
      setNewName('')
      await refresh()
      toast.success(`Agregamos la etapa "${name}".`)
    },
    onError: (error) => setNewError(stageError(error)),
  })

  const remove = useMutation({
    mutationFn: (stage: Stage) => deleteStage(organizationId, stage.id),
    onSuccess: async (_, stage) => {
      await refresh()
      toast.success(`Eliminamos la etapa "${stage.name}".`)
    },
    onError: (error) => toast.error(toUserMessage(error)),
  })

  const applyingTemplate =
    useIsMutating({ mutationKey: applySectorTemplateKey(organizationId) }) > 0
  const busy =
    move.isPending || add.isPending || remove.isPending || rename.isPending || applyingTemplate

  function moveStage(index: number, direction: -1 | 1) {
    const ids = openStages.map((stage) => stage.id)
    const target = index + direction
    const current = ids[index]
    const other = ids[target]
    if (current === undefined || other === undefined) return
    ids[index] = other
    ids[target] = current
    move.mutate(ids)
  }

  function submitNew(event: FormEvent) {
    event.preventDefault()
    const problem = validateStageName()(newName)
    setNewError(problem)
    if (!problem) add.mutate(newName.trim())
  }

  function stageRow(stage: Stage, index: number) {
    const isOpen = stage.stage_type === 'open'
    const leadCount = counts.data?.[stage.id]
    return (
      <li
        key={stage.id}
        data-testid="pipeline-stage"
        className="flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center"
      >
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground"
          aria-hidden="true"
        >
          {index + 1}
        </span>
        {editingId === stage.id ? (
          <NameEditor
            label={`Nuevo nombre para ${stage.name}`}
            initial={stage.name}
            validate={validateStageName(stage.id)}
            isSaving={rename.isPending}
            onSave={(name) => {
              if (name === stage.name) setEditingId(null)
              else rename.mutate({ stage, name })
            }}
            onCancel={() => setEditingId(null)}
          />
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium" data-testid="pipeline-stage-name">
                  {stage.name}
                </span>
                {stage.stage_type === 'won' && <Badge variant="success">Venta ganada</Badge>}
                {stage.stage_type === 'lost' && <Badge variant="destructive">Venta perdida</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                {leadCount === undefined
                  ? 'Contando oportunidades…'
                  : leadCount === 0
                    ? 'Sin oportunidades'
                    : `${count.format(leadCount)} ${leadCount === 1 ? 'oportunidad' : 'oportunidades'}`}
                {!isOpen && ' · Siempre al final; no se puede eliminar'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {isOpen && (
                <>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy || index === 0}
                    aria-label={`Subir la etapa ${stage.name}`}
                    onClick={() => moveStage(index, -1)}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy || index === openStages.length - 1}
                    aria-label={`Bajar la etapa ${stage.name}`}
                    onClick={() => moveStage(index, 1)}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={busy}
                aria-label={`Renombrar la etapa ${stage.name}`}
                onClick={() => setEditingId(stage.id)}
              >
                <PencilIcon aria-hidden="true" />
              </Button>
              {isOpen && (
                <DeleteStageButton
                  organizationId={organizationId}
                  stage={stage}
                  leadCount={leadCount}
                  disabled={busy || openStages.length <= 1 || leadCount === undefined}
                  onConfirm={() => remove.mutate(stage)}
                />
              )}
            </div>
          </>
        )}
      </li>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Nombre del embudo</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {editingPipeline ? (
            <NameEditor
              label="Nombre del embudo"
              initial={pipeline.name}
              validate={(value) => {
                const parsed = pipelineNameSchema.safeParse(value)
                return parsed.success
                  ? null
                  : (parsed.error.issues[0]?.message ?? 'Nombre no válido.')
              }}
              isSaving={renamePipelineMutation.isPending}
              onSave={(name) => {
                if (name === pipeline.name) setEditingPipeline(false)
                else renamePipelineMutation.mutate(name)
              }}
              onCancel={() => setEditingPipeline(false)}
            />
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium">{pipeline.name}</span>
              <Button variant="outline" size="sm" onClick={() => setEditingPipeline(true)}>
                <PencilIcon aria-hidden="true" />
                Renombrar
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Etapas</h2>
          </CardTitle>
          <CardDescription>
            Así se ven las columnas del tablero de oportunidades, en este orden. Ganado y Perdido
            siempre van al final y no se pueden eliminar. Para eliminar una etapa, primero mueve sus
            oportunidades a otra.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {counts.isError && (
            <ErrorState error={counts.error} onRetry={() => void counts.refetch()} />
          )}
          <ol className="space-y-2" aria-label="Etapas del embudo" aria-busy={busy}>
            {openStages.map((stage, index) => stageRow(stage, index))}
            {closedStages.map((stage, index) => stageRow(stage, openStages.length + index))}
          </ol>

          <form noValidate onSubmit={submitNew} className="space-y-2">
            <Field data-invalid={newError !== null}>
              <FieldLabel htmlFor={newId}>Agregar una etapa</FieldLabel>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id={newId}
                  value={newName}
                  placeholder="Por ejemplo: Visita técnica"
                  aria-invalid={newError !== null}
                  aria-describedby={`${newId}-help${newError ? ` ${newId}-error` : ''}`}
                  onChange={(event) => {
                    setNewName(event.target.value)
                    if (newError) setNewError(null)
                  }}
                />
                <Button type="submit" disabled={busy} className="shrink-0">
                  <PlusIcon aria-hidden="true" />
                  Agregar etapa
                </Button>
              </div>
              <FieldDescription id={`${newId}-help`}>
                Se agrega antes de Ganado y Perdido; después puedes moverla.
              </FieldDescription>
              {newError && <FieldError id={`${newId}-error`}>{newError}</FieldError>}
            </Field>
          </form>
        </CardContent>
      </Card>

      <SectorTemplateCard
        organizationId={organizationId}
        stages={stages}
        leadCounts={counts.data}
        disabled={busy}
        onApplied={refresh}
        onRenameStage={setEditingId}
      />
    </div>
  )
}

export function PipelineSettingsPage() {
  const { organization } = useCurrentOrganization()
  const pipeline = usePipeline(organization.id)

  return (
    <>
      <title>{`Embudo · ${organization.name} · CierreFlow`}</title>
      {pipeline.isError ? (
        <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} />
      ) : pipeline.isPending ? (
        <div className="space-y-2" aria-busy="true" aria-label="Cargando el embudo">
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      ) : pipeline.data === null ? (
        <ErrorState error={new Error('Este negocio no tiene embudo.')} />
      ) : (
        <PipelineEditor organizationId={organization.id} pipeline={pipeline.data} />
      )}
    </>
  )
}

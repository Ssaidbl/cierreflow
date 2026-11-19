import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon, ShieldXIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { PageTitle } from '@/components/shared/page-title'
import { Button } from '@/components/ui/button'
import { useCanManageContacts, contactKeys } from '@/features/contacts/hooks'
import { importErrorMessage, importInBatches, reviewImport } from '@/features/contacts/import/api'
import {
  batchProgressText,
  mergeOutcomes,
  splitIntoBatches,
  type BatchedImport,
  type BatchOutcome,
  type BatchProgress,
  type ImportReview,
} from '@/features/contacts/import/batches'
import {
  autoMapColumns,
  EMPTY_MAPPING,
  type ColumnMapping,
} from '@/features/contacts/import/columns'
import { errorRowsCsv, errorRowsFileName } from '@/features/contacts/import/errors-export'
import { ImportStepsNav, type ImportStep } from '@/features/contacts/import/components/import-parts'
import { MappingStep } from '@/features/contacts/import/components/mapping-step'
import { ResultStep } from '@/features/contacts/import/components/result-step'
import { ReviewStep } from '@/features/contacts/import/components/review-step'
import { UploadStep, type LoadedFile } from '@/features/contacts/import/components/upload-step'
import { prepareImport, type PreparedImport } from '@/features/contacts/import/normalize'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useSubmitOnce } from '@/hooks/use-submit-once'
import { downloadBlob } from '@/lib/download'
import { formatCountOf } from '@/lib/format'

/**
 * Importar contactos desde Excel (.xlsx) o CSV: subir, relacionar columnas, revisar (la base revisa sin guardar)
 * e importar. Solo Owner y Admin; la base lo vuelve a verificar (public.import_contacts). El archivo se manda en
 * partes de 200 filas (batches.ts); si una parte falla, el resultado dice qué filas faltan y se pueden reintentar
 * sin duplicar nada.
 */
export function ContactImportPage() {
  const { organization } = useCurrentOrganization()
  const allowed = useCanManageContacts()

  if (!allowed) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <title>{`Importar contactos · ${organization.name} · CierreFlow`}</title>
        <ShieldXIcon className="size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-2xl font-semibold tracking-tight">
          Solo para el propietario y los administradores
        </h1>
        <p className="text-muted-foreground">
          Importar contactos desde un archivo lo hacen el propietario y los administradores. Si
          necesitas agregar muchos contactos, pídeselo a ellos.
        </p>
        <Button asChild>
          <Link to={`/app/${organization.id}/contactos`}>Volver a contactos</Link>
        </Button>
      </div>
    )
  }

  return <ImportWizard organizationId={organization.id} organizationName={organization.name} />
}

type ImportVariables = { parts: BatchedImport; previous?: BatchOutcome[] }

function ImportWizard({
  organizationId,
  organizationName,
}: {
  organizationId: string
  organizationName: string
}) {
  const queryClient = useQueryClient()
  const once = useSubmitOnce()
  const [step, setStep] = useState<ImportStep>('upload')
  const [file, setFile] = useState<LoadedFile | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING)
  const [prepared, setPrepared] = useState<PreparedImport | null>(null)
  const [parts, setParts] = useState<BatchedImport | null>(null)
  const [review, setReview] = useState<ImportReview | null>(null)
  const [outcomes, setOutcomes] = useState<BatchOutcome[] | null>(null)
  const [progress, setProgress] = useState<BatchProgress | null>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const listPath = `/app/${organizationId}/contactos`
  const result = useMemo(
    () => (parts && outcomes ? mergeOutcomes(parts, outcomes) : null),
    [parts, outcomes],
  )

  // Al cambiar de paso, el foco va al título del paso (teclado y lectores de pantalla).
  const headingRef = useRef<HTMLHeadingElement>(null)
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    headingRef.current?.focus()
  }, [step])

  const reviewMutation = useMutation({
    // La revisión no guarda nada: se manda todo el archivo, parte por parte.
    mutationFn: (next: BatchedImport) =>
      reviewImport({ organizationId, parts: next, onProgress: setProgress }),
    onSuccess: (data) => {
      setReview(data)
      setOutcomes(null)
      setImportError(null)
      setStep('review')
    },
    onError: (error) => setReviewError(importErrorMessage(error)),
    onSettled: () => setProgress(null),
  })

  const importMutation = useMutation({
    // `previous`: en un reintento, el resultado de cada parte; solo se mandan las que faltan.
    mutationFn: ({ parts: batches, previous }: ImportVariables) =>
      importInBatches({ organizationId, parts: batches, previous, onProgress: setProgress }),
    onSuccess: async (data, { parts: batches, previous }) => {
      const summary = mergeOutcomes(batches, data)
      if (!previous && !summary.anyDone) {
        // No entró ninguna parte: se queda en la revisión, con el motivo, para volver a intentar.
        setImportError(
          summary.failed[0]?.reason ?? 'Ocurrió un error inesperado. Intenta de nuevo.',
        )
        return
      }
      setOutcomes(data)
      if (previous) {
        // Reintento: el bloque de filas que faltan (y su botón) puede desaparecer; el foco va al título.
        headingRef.current?.focus()
        if (summary.failed.length > 0) toast.error('Todavía faltan filas por importar.')
        else toast.success('Se importaron las filas que faltaban.')
      } else {
        setStep('result')
        const imported = formatCountOf(summary.imported, 'contacto', 'contactos')
        if (summary.failed.length > 0) {
          toast.warning(`Importamos ${imported}. Faltan algunas filas: revisa el resultado.`)
        } else if (summary.allReplayed) toast.info('Esta importación ya se había hecho.')
        else toast.success(`Importamos ${imported}.`)
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: contactKeys.all(organizationId) }),
        queryClient.invalidateQueries({ queryKey: ['audit', organizationId] }),
      ])
    },
    onError: (error) => setImportError(importErrorMessage(error)),
    onSettled: () => setProgress(null),
  })

  function handleLoaded(loaded: LoadedFile) {
    setFile(loaded)
    setMapping(autoMapColumns(loaded.table.headers))
    setReviewError(null)
    setStep('mapping')
  }

  function startReview() {
    if (!file) return
    const next = prepareImport(file.table, mapping)
    const nextParts = splitIntoBatches(next.payload)
    setPrepared(next)
    setParts(nextParts)
    setReviewError(null)
    reviewMutation.mutate(nextParts)
  }

  function startImport() {
    if (!parts) return
    void once.run(() => {
      setImportError(null)
      return importMutation.mutateAsync({ parts })
    })
  }

  function retryImport() {
    if (!parts || !outcomes) return
    void once.run(() => importMutation.mutateAsync({ parts, previous: outcomes }))
  }

  function downloadErrors() {
    if (!file || !result || !prepared) return
    const csv = errorRowsCsv(file.table, result, prepared.hints)
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), errorRowsFileName(file.name))
  }

  function restart() {
    setFile(null)
    setMapping(EMPTY_MAPPING)
    setPrepared(null)
    setParts(null)
    setReview(null)
    setOutcomes(null)
    setReviewError(null)
    setImportError(null)
    setStep('upload')
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <title>{`Importar contactos · ${organizationName} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={listPath}>
          <ArrowLeftIcon aria-hidden="true" />
          Contactos
        </Link>
      </Button>
      <div className="space-y-1">
        <PageTitle>Importar contactos</PageTitle>
        <p className="text-muted-foreground">
          Trae tu lista de clientes desde Excel o un archivo CSV. Revisas todo antes de que se
          guarde.
        </p>
      </div>
      <ImportStepsNav current={step} />

      {step === 'upload' && <UploadStep headingRef={headingRef} onLoaded={handleLoaded} />}
      {step === 'mapping' && file && (
        <MappingStep
          headingRef={headingRef}
          file={file}
          mapping={mapping}
          onMappingChange={setMapping}
          onBack={restart}
          onReview={startReview}
          isReviewing={reviewMutation.isPending}
          progressText={batchProgressText('Revisando', progress)}
          reviewError={reviewError}
        />
      )}
      {step === 'review' && review && prepared && (
        <ReviewStep
          headingRef={headingRef}
          organizationId={organizationId}
          review={review}
          hints={prepared.hints}
          onBack={() => setStep('mapping')}
          onImport={startImport}
          isImporting={importMutation.isPending}
          progressText={batchProgressText('Importando', progress)}
          importError={importError}
        />
      )}
      {step === 'result' && result && prepared && (
        <ResultStep
          headingRef={headingRef}
          organizationId={organizationId}
          result={result}
          hints={prepared.hints}
          onDownloadErrors={downloadErrors}
          onRestart={restart}
          onRetry={retryImport}
          isRetrying={importMutation.isPending}
          progressText={batchProgressText('Importando', progress)}
        />
      )}
    </div>
  )
}

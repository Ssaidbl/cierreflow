import { CircleAlertIcon, InfoIcon } from 'lucide-react'
import type { FormEvent, Ref } from 'react'
import { Link } from 'react-router'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { ImportReview } from '@/features/contacts/import/batches'
import {
  ImportCounts,
  ImportRowsTable,
  ProgressAnnouncer,
} from '@/features/contacts/import/components/import-parts'
import type { ImportRowHint } from '@/features/contacts/import/normalize'
import {
  ACCEPTED_SOURCES,
  hasUnknownSource,
  planExceededMessage,
  planSummary,
} from '@/features/contacts/import/result'
import { formatCountOf } from '@/lib/format'

export function ReviewStep({
  headingRef,
  organizationId,
  review,
  hints,
  onBack,
  onImport,
  isImporting,
  progressText,
  importError,
}: {
  headingRef: Ref<HTMLHeadingElement>
  organizationId: string
  review: ImportReview
  hints: readonly ImportRowHint[]
  onBack: () => void
  onImport: () => void
  isImporting: boolean
  /** "Importando…" o "Importando… lote 2 de 5" mientras se importa. */
  progressText: string | null
  importError: string | null
}) {
  const ready = review.ready
  const blocked = ready === 0 || review.plan.exceeds

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!blocked) onImport()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
            Revisa antes de importar
          </h2>
        </CardTitle>
        <CardDescription>
          Así quedaría cada fila de tu archivo. Todavía no se ha guardado nada: los duplicados y las
          filas con error no se importan.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={handleSubmit} className="space-y-6">
          <ImportCounts
            items={[
              {
                label: 'Listos para importar',
                value: review.ready,
                testId: 'import-ready',
                tone: 'ok',
              },
              {
                label: 'Duplicados',
                value: review.duplicates,
                testId: 'import-duplicates',
                tone: 'duplicate',
              },
              {
                label: 'Con errores',
                value: review.invalid,
                testId: 'import-invalid',
                tone: 'error',
              },
            ]}
          />
          <p className="text-sm text-muted-foreground" data-testid="import-plan">
            {planSummary(review.plan)}
          </p>
          {review.plan.exceeds && (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertTitle>El archivo no cabe en tu plan</AlertTitle>
              <AlertDescription>
                <p>{planExceededMessage(review.plan)}</p>
                <p>
                  Puedes ver el uso de tu plan en{' '}
                  <Link to={`/app/${organizationId}/configuracion/plan`}>Plan y uso</Link>.
                </p>
              </AlertDescription>
            </Alert>
          )}
          {hasUnknownSource(review) && (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertTitle>Valores aceptados en Origen</AlertTitle>
              <AlertDescription>
                {ACCEPTED_SOURCES}. También puede quedar vacío. Corrige esas filas en tu archivo y
                vuelve a subirlo, o elige "No importar" para Origen.
              </AlertDescription>
            </Alert>
          )}
          {ready === 0 && !review.plan.exceeds && (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertTitle>No hay filas listas para importar</AlertTitle>
              <AlertDescription>
                Corrige el archivo con los motivos de la tabla y vuelve a subirlo.
              </AlertDescription>
            </Alert>
          )}
          <ImportRowsTable result={review} hints={hints} />
          <FormAlert message={importError} />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onBack} disabled={isImporting}>
              Cambiar columnas
            </Button>
            <SubmitButton
              isLoading={isImporting}
              loadingText={progressText ?? 'Importando…'}
              disabled={blocked || isImporting}
            >
              Importar {formatCountOf(ready, 'contacto', 'contactos')}
            </SubmitButton>
            <ProgressAnnouncer text={isImporting ? progressText : null} />
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

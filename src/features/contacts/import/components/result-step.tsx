import {
  CircleAlertIcon,
  DownloadIcon,
  InfoIcon,
  RotateCwIcon,
  UploadIcon,
  UsersIcon,
} from 'lucide-react'
import type { Ref } from 'react'
import { Link } from 'react-router'

import { SubmitButton } from '@/components/shared/submit-button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  failedRangeText,
  replayedRangeText,
  type ImportSummary,
} from '@/features/contacts/import/batches'
import {
  ImportCounts,
  ImportRowsTable,
  ProgressAnnouncer,
} from '@/features/contacts/import/components/import-parts'
import type { ImportRowHint } from '@/features/contacts/import/normalize'

export function ResultStep({
  headingRef,
  organizationId,
  result,
  hints,
  onDownloadErrors,
  onRestart,
  onRetry,
  isRetrying,
  progressText,
}: {
  headingRef: Ref<HTMLHeadingElement>
  organizationId: string
  result: ImportSummary
  hints: readonly ImportRowHint[]
  onDownloadErrors: () => void
  onRestart: () => void
  /** Vuelve a mandar las partes que fallaron o no se mandaron. */
  onRetry: () => void
  isRetrying: boolean
  /** "Importando…" o "Importando… lote 1 de 2" mientras se reintenta. */
  progressText: string | null
}) {
  const skipped = result.duplicates + result.invalid + result.notImported
  const missing = result.failed.length > 0
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
            Resultado
          </h2>
        </CardTitle>
        <CardDescription>
          {missing
            ? 'Una parte del archivo no se importó. Abajo te decimos qué filas faltan y puedes reintentarlas.'
            : skipped > 0
              ? 'Las filas duplicadas o con error no se importaron. Descárgalas para corregirlas y súbelas de nuevo.'
              : 'Se importaron todas las filas del archivo.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {missing && (
          <div className="space-y-3">
            <Alert variant="destructive" data-testid="import-failed">
              <CircleAlertIcon aria-hidden="true" />
              <AlertTitle>Faltan filas por importar</AlertTitle>
              <AlertDescription>
                <ul className="space-y-1">
                  {result.failed.map((range) => (
                    <li key={range.firstRow}>{failedRangeText(range)}</li>
                  ))}
                </ul>
                {result.anyDone && <p className="mt-2">Las demás filas sí se procesaron.</p>}
              </AlertDescription>
            </Alert>
            <div className="flex">
              <SubmitButton
                type="button"
                onClick={onRetry}
                isLoading={isRetrying}
                loadingText={progressText ?? 'Importando…'}
                className="w-full sm:w-auto"
              >
                <RotateCwIcon aria-hidden="true" />
                Reintentar las filas que faltan
              </SubmitButton>
              <ProgressAnnouncer text={isRetrying ? progressText : null} />
            </div>
          </div>
        )}
        {result.allReplayed ? (
          <Alert>
            <InfoIcon aria-hidden="true" />
            <AlertDescription>
              Esta importación ya se había hecho. Te mostramos su resultado; no se importó nada otra
              vez.
            </AlertDescription>
          </Alert>
        ) : (
          result.replayed.length > 0 && (
            <Alert data-testid="import-replayed">
              <InfoIcon aria-hidden="true" />
              <AlertDescription>
                <ul className="space-y-1">
                  {result.replayed.map((range) => (
                    <li key={range.firstRow}>{replayedRangeText(range)}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )
        )}
        <ImportCounts
          items={[
            {
              label: 'Importados',
              value: result.imported,
              testId: 'import-imported',
              tone: 'ok',
            },
            {
              label: 'Omitidos por duplicado',
              value: result.duplicates,
              testId: 'import-skipped-duplicates',
              tone: 'duplicate',
            },
            {
              label: 'Con errores',
              value: result.invalid,
              testId: 'import-skipped-invalid',
              tone: 'error',
            },
          ]}
        />
        {skipped > 0 && <ImportRowsTable result={result} hints={hints} />}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          {skipped > 0 && (
            <Button variant="outline" onClick={onDownloadErrors} disabled={isRetrying}>
              <DownloadIcon aria-hidden="true" />
              Descargar filas con error
            </Button>
          )}
          <Button variant="outline" onClick={onRestart} disabled={isRetrying}>
            <UploadIcon aria-hidden="true" />
            Importar otro archivo
          </Button>
          <Button asChild>
            <Link to={`/app/${organizationId}/contactos`}>
              <UsersIcon aria-hidden="true" />
              Ver contactos
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

import { DownloadIcon, InfoIcon, UploadIcon, UsersIcon } from 'lucide-react'
import type { Ref } from 'react'
import { Link } from 'react-router'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ImportCounts, ImportRowsTable } from '@/features/contacts/import/components/import-parts'
import type { ImportRowHint } from '@/features/contacts/import/normalize'
import type { ImportResult } from '@/features/contacts/import/result'

export function ResultStep({
  headingRef,
  organizationId,
  result,
  hints,
  onDownloadErrors,
  onRestart,
}: {
  headingRef: Ref<HTMLHeadingElement>
  organizationId: string
  result: ImportResult
  hints: readonly ImportRowHint[]
  onDownloadErrors: () => void
  onRestart: () => void
}) {
  const skipped = result.duplicates + result.invalid
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
            Resultado
          </h2>
        </CardTitle>
        <CardDescription>
          {skipped > 0
            ? 'Las filas duplicadas o con error no se importaron. Descárgalas para corregirlas y súbelas de nuevo.'
            : 'Se importaron todas las filas del archivo.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {result.replayed && (
          <Alert>
            <InfoIcon aria-hidden="true" />
            <AlertDescription>
              Esta importación ya se había hecho. Te mostramos su resultado; no se importó nada otra
              vez.
            </AlertDescription>
          </Alert>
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
            <Button variant="outline" onClick={onDownloadErrors}>
              <DownloadIcon aria-hidden="true" />
              Descargar filas con error
            </Button>
          )}
          <Button variant="outline" onClick={onRestart}>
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

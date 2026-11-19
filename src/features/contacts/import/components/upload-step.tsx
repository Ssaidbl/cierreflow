import { DownloadIcon, UploadIcon } from 'lucide-react'
import { useId, useState, type ChangeEvent, type Ref } from 'react'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { ACCEPTED_SOURCES } from '@/features/contacts/import/result'
import { csvTemplate } from '@/features/contacts/import/csv'
import {
  ACCEPTED_FILE_TYPES,
  importFileKind,
  readImportFile,
  type ImportFileKind,
} from '@/features/contacts/import/read-file'
import { ImportFileError, type ImportTable } from '@/features/contacts/import/table'
import { xlsxTemplate } from '@/features/contacts/import/xlsx'
import { downloadBlob } from '@/lib/download'
import { cn } from '@/lib/utils'

export type LoadedFile = { name: string; kind: ImportFileKind; table: ImportTable }

const COLUMNS: { name: string; detail: string }[] = [
  { name: 'Nombre', detail: 'obligatorio' },
  { name: 'Apellidos', detail: 'opcional' },
  { name: 'Empresa', detail: 'opcional' },
  { name: 'Correo', detail: 'opcional' },
  { name: 'Teléfono', detail: 'opcional; con lada, por ejemplo 55 1234 5678' },
  { name: 'Origen', detail: `opcional; uno de estos: ${ACCEPTED_SOURCES}` },
  { name: 'Notas', detail: 'opcional' },
]

const TEMPLATE_NAME = 'plantilla-contactos-cierreflow'

export function UploadStep({
  headingRef,
  onLoaded,
}: {
  headingRef: Ref<HTMLHeadingElement>
  onLoaded: (file: LoadedFile) => void
}) {
  const inputId = useId()
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<'xlsx' | 'csv' | null>(null)

  async function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setError(null)
    setReading(true)
    try {
      const table = await readImportFile(file)
      onLoaded({ name: file.name, kind: importFileKind(file.name), table })
    } catch (caught) {
      setError(
        caught instanceof ImportFileError
          ? caught.message
          : 'No pudimos leer el archivo. Guárdalo de nuevo en Excel o como CSV e intenta otra vez.',
      )
    } finally {
      setReading(false)
      // Permite volver a elegir el mismo archivo después de corregirlo.
      input.value = ''
    }
  }

  async function downloadTemplate(kind: 'xlsx' | 'csv') {
    setDownloading(kind)
    try {
      const blob =
        kind === 'xlsx'
          ? await xlsxTemplate()
          : new Blob([csvTemplate()], { type: 'text/csv;charset=utf-8' })
      downloadBlob(blob, `${TEMPLATE_NAME}.${kind}`)
    } catch {
      toast.error('No pudimos preparar la plantilla. Intenta de nuevo.')
    } finally {
      setDownloading(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
            Sube tu archivo
          </h2>
        </CardTitle>
        <CardDescription>
          Un archivo de Excel o CSV con un contacto por fila. Lo leemos en tu navegador; no se
          guarda nada hasta que revises y confirmes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <FormAlert message={error} />
        <Field data-invalid={Boolean(error)}>
          <FieldLabel htmlFor={inputId}>Archivo de Excel (.xlsx) o CSV</FieldLabel>
          {/* El campo nativo dice "Choose File / No file chosen" en el idioma del navegador: queda oculto (pero
              enfocable y con su etiqueta) y se muestra un botón en español que lo abre. */}
          <div>
            <input
              id={inputId}
              type="file"
              accept={ACCEPTED_FILE_TYPES}
              onChange={(event) => void handleChange(event)}
              disabled={reading}
              aria-invalid={Boolean(error)}
              aria-describedby={`${inputId}-description`}
              className="peer sr-only"
            />
            <label
              htmlFor={inputId}
              className={cn(
                buttonVariants({ variant: 'outline' }),
                'cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background peer-disabled:pointer-events-none peer-disabled:opacity-50',
              )}
            >
              <UploadIcon aria-hidden="true" />
              Elegir archivo
            </label>
          </div>
          <FieldDescription id={`${inputId}-description`}>
            Hasta 1,000 filas y 5 MB. De un archivo de Excel se lee la primera hoja.
          </FieldDescription>
        </Field>
        {reading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner aria-hidden="true" />
            Leyendo el archivo…
          </p>
        )}

        <section className="space-y-2" aria-labelledby={`${inputId}-columns`}>
          <h3 id={`${inputId}-columns`} className="font-medium">
            Qué debe tener el archivo
          </h3>
          <p className="text-sm text-muted-foreground">
            En la primera fila, los títulos de las columnas; debajo, un contacto por fila. Las
            columnas pueden estar en cualquier orden y llamarse como tú quieras: en el siguiente
            paso nos dices cuál es cuál.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {COLUMNS.map((column) => (
              <li key={column.name}>
                <span className="font-medium">{column.name}</span>
                <span className="text-muted-foreground"> — {column.detail}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2" aria-labelledby={`${inputId}-csv`}>
          <h3 id={`${inputId}-csv`} className="font-medium">
            ¿Prefieres CSV?
          </h3>
          <p className="text-sm text-muted-foreground">
            En Excel, abre tu archivo y elige{' '}
            <span className="font-medium">Archivo → Guardar como</span> y el tipo{' '}
            <span className="font-medium">CSV UTF-8 (delimitado por comas)</span>. Si los teléfonos
            se ven como 5.51E+09, antes de guardar selecciona esa columna y cámbiala a formato de
            texto.
          </p>
        </section>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            onClick={() => void downloadTemplate('xlsx')}
            disabled={downloading !== null}
          >
            <DownloadIcon aria-hidden="true" />
            Descargar plantilla de Excel
          </Button>
          <Button
            variant="outline"
            onClick={() => void downloadTemplate('csv')}
            disabled={downloading !== null}
          >
            <DownloadIcon aria-hidden="true" />
            Descargar plantilla CSV
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

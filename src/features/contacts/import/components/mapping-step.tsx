import { FileSpreadsheetIcon } from 'lucide-react'
import { useId, useState, type FormEvent, type Ref } from 'react'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  columnName,
  IMPORT_FIELDS,
  validateMapping,
  type ColumnMapping,
  type ImportField,
} from '@/features/contacts/import/columns'
import { ProgressAnnouncer } from '@/features/contacts/import/components/import-parts'
import type { LoadedFile } from '@/features/contacts/import/components/upload-step'
import { cellText, type ImportTable } from '@/features/contacts/import/table'
import { formatCountOf } from '@/lib/format'

// Radix Select no admite el valor vacío: "No importar" se representa con este valor.
const NONE = '__none__'

/** Primer valor no vacío de la columna (entre las primeras filas), para reconocerla. */
function sampleOf(table: ImportTable, column: number | null): string | null {
  if (column === null) return null
  for (const row of table.rows.slice(0, 50)) {
    const value = cellText(row, column)
    if (value) return value.length > 60 ? `${value.slice(0, 60)}…` : value
  }
  return null
}

function MappingSelect({
  field,
  table,
  value,
  error,
  onChange,
}: {
  field: (typeof IMPORT_FIELDS)[number]
  table: ImportTable
  value: number | null
  error: string | undefined
  onChange: (value: number | null) => void
}) {
  const id = useId()
  const sample = sampleOf(table, value)
  const describedBy = sample ? `${id}-sample` : undefined
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>
        {field.label}
        {!field.required && <span className="font-normal text-muted-foreground"> (opcional)</span>}
      </FieldLabel>
      <Select
        value={value === null ? NONE : String(value)}
        onValueChange={(next) => onChange(next === NONE ? null : Number(next))}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          data-testid={`import-map-${field.key}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No importar</SelectItem>
          {table.headers.map((_, index) => (
            <SelectItem key={index} value={String(index)}>
              {columnName(table.headers, index)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {sample && (
        <FieldDescription id={describedBy} className="truncate">
          Ejemplo: {sample}
        </FieldDescription>
      )}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}

export function MappingStep({
  headingRef,
  file,
  mapping,
  onMappingChange,
  onBack,
  onReview,
  isReviewing,
  progressText,
  reviewError,
}: {
  headingRef: Ref<HTMLHeadingElement>
  file: LoadedFile
  mapping: ColumnMapping
  onMappingChange: (mapping: ColumnMapping) => void
  onBack: () => void
  onReview: () => void
  isReviewing: boolean
  /** "Revisando…" o "Revisando… lote 2 de 5" mientras se revisa. */
  progressText: string | null
  reviewError: string | null
}) {
  const [submitted, setSubmitted] = useState(false)
  const errors = validateMapping(mapping)
  const { table } = file

  function update(field: ImportField, column: number | null) {
    onMappingChange({ ...mapping, [field]: column })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (Object.keys(validateMapping(mapping)).length > 0) return
    onReview()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
            Relaciona las columnas
          </h2>
        </CardTitle>
        <CardDescription>
          Dinos qué columna de tu archivo trae cada dato. Ya elegimos las que reconocimos por su
          título; revísalas. Tomamos la fila {table.headerRow} como títulos.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={handleSubmit} className="space-y-6">
          <p className="flex items-center gap-2 text-sm" data-testid="import-file-summary">
            <FileSpreadsheetIcon
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 truncate font-medium">{file.name}</span>
            <span className="shrink-0 text-muted-foreground">
              · {formatCountOf(table.rows.length, 'fila con datos', 'filas con datos')}
            </span>
          </p>
          <FormAlert message={reviewError} />
          <div className="grid gap-6 sm:grid-cols-2">
            {IMPORT_FIELDS.map((field) => (
              <MappingSelect
                key={field.key}
                field={field}
                table={table}
                value={mapping[field.key]}
                // El nombre faltante se marca al intentar continuar; una columna repetida, en cuanto pasa.
                error={field.key === 'first_name' && !submitted ? undefined : errors[field.key]}
                onChange={(column) => update(field.key, column)}
              />
            ))}
          </div>
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onBack} disabled={isReviewing}>
              Elegir otro archivo
            </Button>
            <SubmitButton isLoading={isReviewing} loadingText={progressText ?? 'Revisando…'}>
              Revisar filas
            </SubmitButton>
            <ProgressAnnouncer text={isReviewing ? progressText : null} />
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

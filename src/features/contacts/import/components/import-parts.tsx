import { CircleAlertIcon, CircleCheckIcon, CopyIcon, type LucideIcon } from 'lucide-react'
import { useState } from 'react'

import { segmentedGroupClass, segmentedItemClass } from '@/components/shared/segmented'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { ImportSummary } from '@/features/contacts/import/batches'
import type { ImportRowHint } from '@/features/contacts/import/normalize'
import { describeRowResult, rowTone, type RowTone } from '@/features/contacts/import/result'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'

export type ImportStep = 'upload' | 'mapping' | 'review' | 'result'

const STEPS: { key: ImportStep; label: string }[] = [
  { key: 'upload', label: 'Sube tu archivo' },
  { key: 'mapping', label: 'Relaciona las columnas' },
  { key: 'review', label: 'Revisa' },
  { key: 'result', label: 'Resultado' },
]

/** Los 4 pasos, con el actual marcado. En el celular solo el actual lleva su nombre. */
export function ImportStepsNav({ current }: { current: ImportStep }) {
  const currentIndex = STEPS.findIndex((step) => step.key === current)
  return (
    <ol aria-label="Pasos para importar" className={cn(segmentedGroupClass, 'flex-wrap')}>
      {STEPS.map((step, index) => {
        const active = step.key === current
        return (
          <li
            key={step.key}
            aria-current={active ? 'step' : undefined}
            className={cn(segmentedItemClass(active), 'cursor-default')}
          >
            <span
              className={cn(
                'numeric flex size-5 items-center justify-center rounded-full border text-xs',
                active && 'border-sky-ink text-sky-ink',
                index < currentIndex && 'border-success text-success',
              )}
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <span className={cn(!active && 'sr-only sm:not-sr-only')}>
              {step.label}
              {index < currentIndex && <span className="sr-only"> (hecho)</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** Tres números grandes (listos, duplicados, con errores…). */
export function ImportCounts({
  items,
}: {
  items: { label: string; value: number; testId: string; tone: RowTone }[]
}) {
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.testId}
          className="flex flex-col gap-1 rounded-xl border bg-background/60 p-4"
          data-testid={item.testId}
        >
          <dt className="eyebrow flex items-center gap-2">
            <ToneIcon tone={item.tone} className="size-3.5" />
            {item.label}
          </dt>
          <dd className="numeric text-3xl font-semibold" data-testid={`${item.testId}-value`}>
            {formatCount(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const TONE_ICONS: Record<RowTone, { icon: LucideIcon; className: string }> = {
  ok: { icon: CircleCheckIcon, className: 'text-success' },
  duplicate: { icon: CopyIcon, className: 'text-warning' },
  error: { icon: CircleAlertIcon, className: 'text-danger' },
}

function ToneIcon({ tone, className }: { tone: RowTone; className?: string }) {
  const { icon: Icon, className: toneClass } = TONE_ICONS[tone]
  return <Icon className={cn('shrink-0', toneClass, className)} aria-hidden="true" />
}

/**
 * Avance de una revisión o importación por partes ("Importando… lote 2 de 5") para lectores de pantalla. El
 * texto visible va en el botón; esta región siempre existe para que el cambio se anuncie.
 */
export function ProgressAnnouncer({ text }: { text: string | null }) {
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {text ?? ''}
    </p>
  )
}

type RowsFilter = 'todas' | 'problemas'

/**
 * Cada fila del archivo con su estado en palabras. `result.rows` va en el orden del archivo (batches.ts junta
 * las partes así), igual que `hints`.
 */
export function ImportRowsTable({
  result,
  hints,
}: {
  result: Pick<ImportSummary, 'rows' | 'duplicates' | 'invalid' | 'notImported'>
  hints: readonly ImportRowHint[]
}) {
  const [filter, setFilter] = useState<RowsFilter>('todas')
  const problems = result.duplicates + result.invalid + result.notImported
  const rows = result.rows
    .map((row, index) => ({ row, hint: hints[index], index }))
    .filter(({ row }) => filter === 'todas' || rowTone(row.status) !== 'ok')

  return (
    <div className="space-y-3">
      {problems > 0 && (
        <div
          role="group"
          aria-label="Filas que se muestran"
          className={cn(segmentedGroupClass, 'flex-wrap')}
        >
          {(
            [
              ['todas', `Todas (${formatCount(result.rows.length)})`],
              ['problemas', `Duplicadas y con error (${formatCount(problems)})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className={segmentedItemClass(filter === value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table aria-label="Filas del archivo">
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Fila</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ row, hint, index }) => (
              <TableRow key={index} data-testid="import-row">
                <TableCell className="numeric align-top text-muted-foreground">
                  {row.row ?? '—'}
                </TableCell>
                <TableCell className="align-top whitespace-normal wrap-anywhere">
                  {hint?.name ? (
                    hint.name
                  ) : (
                    <span className="text-muted-foreground">Sin nombre</span>
                  )}
                </TableCell>
                <TableCell className="align-top whitespace-normal">
                  <span className="flex items-start gap-2">
                    <ToneIcon tone={rowTone(row.status)} className="mt-0.5 size-4" />
                    <span>{describeRowResult(row, hint)}</span>
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

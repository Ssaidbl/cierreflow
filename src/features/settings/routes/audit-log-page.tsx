import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { HistoryIcon } from 'lucide-react'
import { useId } from 'react'
import { useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { PaginationNav } from '@/components/shared/pagination-nav'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { listAuditEntries } from '@/features/settings/api'
import {
  actorText,
  AUDIT_CATEGORIES,
  AUDIT_PAGE_SIZE,
  isAuditCategory,
  toAuditItems,
  type AuditCategory,
} from '@/features/settings/audit'
import { formatDateTime } from '@/lib/format'

export function AuditLogPage() {
  const { organization } = useCurrentOrganization()
  const [params, setParams] = useSearchParams()
  const filterId = useId()
  const categoryParam = params.get('tipo')
  const category: AuditCategory = isAuditCategory(categoryParam) ? categoryParam : 'todo'
  const page = Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1)

  const entries = useQuery({
    queryKey: ['audit', organization.id, category, page],
    queryFn: () => listAuditEntries({ organizationId: organization.id, category, page }),
    placeholderData: keepPreviousData,
  })

  function update(changes: Record<string, string | null>) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key)
          else next.set(key, value)
        }
        return next
      },
      { replace: true },
    )
  }

  const items = entries.data ? toAuditItems(entries.data.rows) : []

  return (
    <Card>
      <title>{`Bitácora · ${organization.name} · CierreFlow`}</title>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Bitácora</h2>
        </CardTitle>
        <CardDescription>
          Quién cambió qué y cuándo: el equipo, las invitaciones, el embudo y los datos del negocio.
          Los registros los guarda el sistema y nadie puede editarlos. Se conservan 12 meses.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-1.5">
          <Label htmlFor={filterId} className="text-xs text-muted-foreground">
            Mostrar
          </Label>
          <Select
            value={category}
            onValueChange={(value) =>
              update({ tipo: value === 'todo' ? null : value, pagina: null })
            }
          >
            <SelectTrigger id={filterId} className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(AUDIT_CATEGORIES) as AuditCategory[]).map((key) => (
                <SelectItem key={key} value={key}>
                  {AUDIT_CATEGORIES[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {entries.isError ? (
          <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />
        ) : entries.isPending ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando la bitácora">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title="Todavía no hay registros"
            description="Cuando alguien cambie el equipo, las invitaciones, el embudo o los datos del negocio, quedará anotado aquí."
          />
        ) : (
          <ol className="divide-y rounded-lg border" aria-label="Registros de la bitácora">
            {items.map((item) => (
              <li key={item.key} className="space-y-0.5 p-3" data-testid="audit-entry">
                <p className="font-medium">{item.text}</p>
                <p className="text-sm text-muted-foreground">
                  {actorText(item.entry)} ·{' '}
                  <time dateTime={item.entry.created_at}>
                    {formatDateTime(item.entry.created_at)}
                  </time>
                </p>
              </li>
            ))}
          </ol>
        )}

        {entries.data && (
          <PaginationNav
            page={page}
            pageSize={AUDIT_PAGE_SIZE}
            total={entries.data.total}
            onPageChange={(next) => update({ pagina: next === 1 ? null : String(next) })}
          />
        )}
      </CardContent>
    </Card>
  )
}

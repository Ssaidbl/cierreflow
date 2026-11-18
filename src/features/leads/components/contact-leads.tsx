import { BriefcaseIcon, PlusIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lead } from '@/features/leads/api'
import { StageBadge } from '@/features/leads/components/lead-badges'
import { leadErrorMessage } from '@/features/leads/errors'
import { usePipeline } from '@/features/leads/hooks'
import { formatCurrency } from '@/lib/format'

/** Oportunidades de un contacto en su ficha, con acceso a crear una nueva para él. */
export function ContactLeads({
  organizationId,
  contactId,
  leads,
  isPending,
  error,
  canCreate,
}: {
  organizationId: string
  contactId: string
  leads: Lead[] | undefined
  isPending: boolean
  error: unknown
  canCreate: boolean
}) {
  const pipeline = usePipeline(organizationId)
  const stageOf = (lead: Lead) => pipeline.data?.stages.find((stage) => stage.id === lead.stage_id)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">
          <h2>Oportunidades</h2>
        </CardTitle>
        {canCreate && (
          <Button variant="outline" size="sm" asChild>
            <Link to={`/app/${organizationId}/oportunidades/nueva?contacto=${contactId}`}>
              <PlusIcon aria-hidden="true" />
              Nueva
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2" aria-busy="true" aria-label="Cargando oportunidades">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">
            No pudimos cargar sus oportunidades. {leadErrorMessage(error)}
          </p>
        ) : !leads || leads.length === 0 ? (
          <div className="flex items-start gap-3 text-sm text-muted-foreground">
            <BriefcaseIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Todavía no tiene oportunidades. Cuando pida una cotización o muestre interés en un
              servicio, regístralo como oportunidad para darle seguimiento.
            </p>
          </div>
        ) : (
          <ul className="divide-y" aria-label="Oportunidades del contacto">
            {leads.map((lead) => {
              const stage = stageOf(lead)
              return (
                <li
                  key={lead.id}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 space-y-1">
                    <Link
                      to={`/app/${organizationId}/oportunidades/${lead.id}`}
                      className="text-sm font-medium break-words underline-offset-4 hover:underline"
                    >
                      {lead.title}
                    </Link>
                    {stage && (
                      <div>
                        <StageBadge name={stage.name} type={stage.stage_type} />
                      </div>
                    )}
                  </div>
                  <span className="shrink-0 text-sm tabular-nums">
                    {formatCurrency(lead.value)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

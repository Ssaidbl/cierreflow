import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { Lead, Stage } from '@/features/leads/api'
import { FollowUpInfo, StageBadge } from '@/features/leads/components/lead-badges'
import { memberLabel, type TeamMember } from '@/features/organizations/team'
import { formatCurrency, formatDate } from '@/lib/format'
import { purgeDateOf } from '@/lib/trash'

/**
 * Tabla de oportunidades. En el celular se ocultan columnas: la etapa y el contacto se ven debajo del
 * servicio, para que no haya desplazamiento horizontal.
 */
export function LeadsTable({
  organizationId,
  leads,
  stages,
  team,
  now,
  actions,
}: {
  organizationId: string
  leads: Lead[]
  stages: Stage[]
  team: TeamMember[] | undefined
  now: Date
  /** Columna extra al final (p. ej. "Restaurar" en la papelera). */
  actions?: (lead: Lead) => ReactNode
}) {
  const stageOf = (lead: Lead) => stages.find((stage) => stage.id === lead.stage_id)
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Servicio</TableHead>
            <TableHead className="hidden md:table-cell">Contacto</TableHead>
            <TableHead className="hidden sm:table-cell">Etapa</TableHead>
            <TableHead className="text-right">Valor</TableHead>
            <TableHead className="hidden lg:table-cell">Próximo seguimiento</TableHead>
            <TableHead className="hidden lg:table-cell">Responsable</TableHead>
            {actions && (
              <TableHead>
                <span className="sr-only">Acciones</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => {
            const stage = stageOf(lead)
            return (
              <TableRow key={lead.id}>
                <TableCell className="max-w-64 whitespace-normal">
                  {lead.deleted_at ? (
                    <>
                      <span className="font-medium">{lead.title}</span>
                      <p className="pt-0.5 text-xs text-muted-foreground">
                        Se borra a partir del {formatDate(purgeDateOf(lead.deleted_at))}
                      </p>
                    </>
                  ) : (
                    <Link
                      to={`/app/${organizationId}/oportunidades/${lead.id}`}
                      className="font-medium underline-offset-4 hover:text-sky-ink hover:underline focus-visible:underline"
                    >
                      {lead.title}
                    </Link>
                  )}
                  <div className="space-y-1 pt-0.5 text-xs text-muted-foreground md:hidden">
                    <p className="truncate">{lead.contact_name}</p>
                  </div>
                  <div className="pt-1 sm:hidden">
                    {stage && <StageBadge name={stage.name} type={stage.stage_type} />}
                  </div>
                  <div className="pt-1 text-xs lg:hidden">
                    <FollowUpInfo lead={lead} now={now} />
                  </div>
                </TableCell>
                <TableCell className="hidden max-w-56 truncate md:table-cell">
                  {lead.contact_name ?? <span className="text-muted-foreground">—</span>}
                  {lead.contact_company && (
                    <p className="truncate text-xs text-muted-foreground">{lead.contact_company}</p>
                  )}
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  {stage && <StageBadge name={stage.name} type={stage.stage_type} />}
                </TableCell>
                <TableCell className="numeric text-right font-medium">
                  {formatCurrency(lead.value)}
                </TableCell>
                <TableCell className="hidden text-sm lg:table-cell">
                  <FollowUpInfo lead={lead} now={now} />
                </TableCell>
                <TableCell className="hidden lg:table-cell">
                  {memberLabel(team, lead.owner_id) ?? (
                    <span className="text-muted-foreground">Sin responsable</span>
                  )}
                </TableCell>
                {actions && <TableCell className="text-right">{actions(lead)}</TableCell>}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

export function LeadsTableSkeleton() {
  return (
    <div
      className="space-y-3 rounded-xl border bg-card p-4 shadow-card"
      aria-busy="true"
      aria-label="Cargando oportunidades"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex items-center gap-4">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="hidden h-5 w-1/4 md:block" />
          <Skeleton className="hidden h-5 w-1/6 md:block" />
          <Skeleton className="ml-auto h-5 w-20" />
        </div>
      ))}
    </div>
  )
}

import { BriefcaseIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { formatCountOf, formatCurrency } from '@/lib/format'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { LeadBoard, LeadBoardSkeleton } from '@/features/leads/components/lead-board'
import { LeadsHeader } from '@/features/leads/components/leads-header'
import { useStageMover } from '@/features/leads/components/use-stage-mover'
import { useBoardLeads, usePipeline } from '@/features/leads/hooks'
import { isActiveLead, isPendingLead } from '@/features/leads/rules'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { useWhatsAppComposer } from '@/features/whatsapp/components/use-whatsapp-composer'

export function LeadsBoardPage() {
  const { organization } = useCurrentOrganization()
  const pipeline = usePipeline(organization.id)
  const leads = useBoardLeads(organization.id, pipeline.data?.id)
  const team = useTeamMembers(organization.id)
  const mover = useStageMover(organization.id)
  const whatsApp = useWhatsAppComposer(organization.id)
  const [now] = useState(() => new Date())

  const active = leads.data?.filter(isActiveLead) ?? []
  const pending = active.filter((lead) => isPendingLead(lead, now))
  const openValue = active.reduce((sum, lead) => sum + lead.value, 0)

  return (
    <div className="space-y-6">
      <title>{`Oportunidades · ${organization.name} · CierreFlow`}</title>
      <LeadsHeader
        organizationId={organization.id}
        view="tablero"
        detail={leads.data ? formatCountOf(active.length, 'activa', 'activas') : undefined}
      />

      {pipeline.isPending || (pipeline.data && leads.isPending) ? (
        <LeadBoardSkeleton />
      ) : pipeline.isError ? (
        <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} />
      ) : !pipeline.data ? (
        <EmptyState
          icon={BriefcaseIcon}
          title="Tu negocio no tiene un embudo de ventas"
          description="Pide al propietario del negocio que lo revise en la configuración."
        />
      ) : leads.isError ? (
        <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />
      ) : leads.data?.length === 0 ? (
        <EmptyState
          icon={BriefcaseIcon}
          scene="vacio-oportunidades"
          title="Todavía no tienes oportunidades"
          description="Registra cada contacto que pide una cotización o muestra interés, y muévelo por las etapas hasta cerrar la venta."
          action={
            <Button asChild>
              <Link to={`/app/${organization.id}/oportunidades/nueva`}>
                <PlusIcon aria-hidden="true" />
                Crear tu primera oportunidad
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {active.length === 1
              ? '1 oportunidad activa'
              : `${active.length} oportunidades activas`}{' '}
            por{' '}
            <span className="numeric font-medium text-foreground">{formatCurrency(openValue)}</span>
            {pending.length > 0 && (
              <>
                {' · '}
                <Link
                  to={`/app/${organization.id}/oportunidades/lista?seguimiento=pendiente`}
                  className="link"
                >
                  {pending.length === 1 ? '1 pendiente' : `${pending.length} pendientes`} de
                  seguimiento
                </Link>
              </>
            )}
          </p>
          <LeadBoard
            stages={pipeline.data.stages}
            leads={leads.data ?? []}
            team={team.data}
            onMove={mover.requestMove}
            onWhatsApp={(lead) => whatsApp.open({ contactId: lead.contact_id, leadId: lead.id })}
          />
        </>
      )}
      {mover.dialog}
      {whatsApp.sheet}
    </div>
  )
}

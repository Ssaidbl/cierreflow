import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { activityKeys } from '@/features/activities/hooks'
import { updateLead } from '@/features/leads/api'
import { LeadForm } from '@/features/leads/components/lead-form'
import { LeadNotFound } from '@/features/leads/components/lead-not-found'
import { leadErrorMessage } from '@/features/leads/errors'
import { leadKeys, useLead, usePipeline } from '@/features/leads/hooks'
import { toLeadFormValues, toLeadWrite, type LeadFormValues } from '@/features/leads/schemas'
import { useCurrentOrganization } from '@/features/organizations/hooks'

export function LeadEditPage() {
  const { organization } = useCurrentOrganization()
  const { leadId = '' } = useParams()
  const lead = useLead(organization.id, leadId)
  const pipeline = usePipeline(organization.id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const detailPath = `/app/${organization.id}/oportunidades/${leadId}`

  const mutation = useMutation({
    mutationFn: ({ values, isLost }: { values: LeadFormValues; isLost: boolean }) =>
      updateLead(organization.id, leadId, toLeadWrite(values, isLost)),
    onSuccess: async () => {
      toast.success('Guardamos los cambios.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: leadKeys.all(organization.id) }),
        // Si cambió de etapa, la base agregó el cambio al historial.
        queryClient.invalidateQueries({
          queryKey: activityKeys.target(organization.id, { kind: 'lead', id: leadId }),
        }),
      ])
      void navigate(detailPath, { replace: true })
    },
    onError: (error) => setFormError(leadErrorMessage(error)),
  })

  if (lead.isPending || pipeline.isPending) {
    return (
      <div
        className="mx-auto max-w-3xl space-y-4"
        aria-busy="true"
        aria-label="Cargando oportunidad"
      >
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }
  if (lead.isError) return <ErrorState error={lead.error} onRetry={() => void lead.refetch()} />
  if (pipeline.isError) {
    return <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} />
  }
  if (!lead.data || lead.data.deleted_at || !pipeline.data) {
    return <LeadNotFound organizationId={organization.id} />
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <title>{`Editar "${lead.data.title}" · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={detailPath}>
          <ArrowLeftIcon aria-hidden="true" />
          {lead.data.title}
        </Link>
      </Button>
      <h1 className="text-2xl font-semibold tracking-tight">Editar oportunidad</h1>
      <Card>
        <CardContent>
          <LeadForm
            organizationId={organization.id}
            stages={pipeline.data.stages}
            defaultValues={toLeadFormValues(lead.data)}
            submitLabel="Guardar cambios"
            loadingText="Guardando…"
            isSubmitting={mutation.isPending}
            formError={formError}
            cancelTo={detailPath}
            onSubmit={(values, isLost) => {
              setFormError(null)
              mutation.mutate({ values, isLost })
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}

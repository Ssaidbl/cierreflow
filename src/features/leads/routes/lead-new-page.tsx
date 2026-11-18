import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon, BriefcaseIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/use-auth'
import { createLead } from '@/features/leads/api'
import { LeadForm } from '@/features/leads/components/lead-form'
import { leadErrorMessage } from '@/features/leads/errors'
import { leadKeys, useFollowUpDefaultDays, usePipeline } from '@/features/leads/hooks'
import { emptyLeadForm, toLeadWrite, type LeadFormValues } from '@/features/leads/schemas'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { defaultFollowUpInputValue } from '@/lib/datetime'
import { useSubmitOnce } from '@/hooks/use-submit-once'

export function LeadNewPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const pipeline = usePipeline(organization.id)
  const followUpDays = useFollowUpDefaultDays(organization.id)
  const [formError, setFormError] = useState<string | null>(null)
  const basePath = `/app/${organization.id}/oportunidades`
  // Desde la ficha de un contacto: ?contacto=<id> lo deja elegido (el formulario lo vuelve a verificar).
  const contactId = params.get('contacto') ?? ''
  const backTo = contactId ? `/app/${organization.id}/contactos/${contactId}` : basePath
  const once = useSubmitOnce()

  const mutation = useMutation({
    mutationFn: ({ values, isLost }: { values: LeadFormValues; isLost: boolean }) =>
      createLead(
        organization.id,
        pipeline.data?.id ?? '',
        toLeadWrite(values, isLost),
        once.requestId,
      ),
    onSuccess: async (leadId, { values }) => {
      toast.success(`Guardamos la oportunidad "${values.title}".`)
      await queryClient.invalidateQueries({ queryKey: leadKeys.all(organization.id) })
      void navigate(`${basePath}/${leadId}`, { replace: true })
    },
    onError: (error) => setFormError(leadErrorMessage(error)),
  })

  const isLoading = pipeline.isPending || followUpDays.isPending

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <title>{`Nueva oportunidad · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={backTo}>
          <ArrowLeftIcon aria-hidden="true" />
          {contactId ? 'Contacto' : 'Oportunidades'}
        </Link>
      </Button>
      <div className="space-y-1">
        <PageTitle>Nueva oportunidad</PageTitle>
        <p className="text-muted-foreground">Elige el contacto y el servicio que le interesa.</p>
      </div>
      {isLoading ? (
        <Skeleton className="h-96 w-full" aria-label="Cargando el formulario" />
      ) : pipeline.isError ? (
        <ErrorState error={pipeline.error} onRetry={() => void pipeline.refetch()} />
      ) : !pipeline.data ? (
        <EmptyState
          icon={BriefcaseIcon}
          title="Tu negocio no tiene un embudo de ventas"
          description="Pide al propietario del negocio que lo revise en la configuración."
        />
      ) : (
        <Card>
          <CardContent>
            <LeadForm
              organizationId={organization.id}
              stages={pipeline.data.stages}
              defaultValues={{
                ...emptyLeadForm,
                contactId,
                stageId:
                  pipeline.data.stages.find((stage) => stage.stage_type === 'open')?.id ?? '',
                // Por omisión, quien la crea queda como responsable.
                ownerId: user?.id ?? '',
                nextFollowUp: defaultFollowUpInputValue(followUpDays.data ?? 3),
              }}
              submitLabel="Guardar oportunidad"
              loadingText="Guardando…"
              isSubmitting={mutation.isPending}
              formError={formError}
              cancelTo={backTo}
              onSubmit={(values, isLost) =>
                void once.run(() => {
                  setFormError(null)
                  return mutation.mutateAsync({ values, isLost })
                })
              }
            />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

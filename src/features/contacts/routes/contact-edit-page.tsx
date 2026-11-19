import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { PageTitle } from '@/components/shared/page-title'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { updateContact, type Contact } from '@/features/contacts/api'
import { ContactForm } from '@/features/contacts/components/contact-form'
import { ContactNotFound } from '@/features/contacts/components/contact-not-found'
import { contactErrorMessage } from '@/features/contacts/errors'
import { contactKeys, useContact } from '@/features/contacts/hooks'
import { toContactWrite, type ContactFormValues } from '@/features/contacts/schemas'
import { leadKeys } from '@/features/leads/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { taskKeys } from '@/features/tasks/hooks'
import { formatPhone } from '@/lib/phone'

function toFormValues(contact: Contact): ContactFormValues {
  return {
    firstName: contact.first_name,
    lastName: contact.last_name ?? '',
    email: contact.email ?? '',
    phone: contact.phone ? formatPhone(contact.phone) : '',
    companyName: contact.company_name ?? '',
    jobTitle: contact.job_title ?? '',
    source: contact.source ?? '',
    ownerId: contact.owner_id ?? '',
    notes: contact.notes ?? '',
  }
}

export function ContactEditPage() {
  const { organization } = useCurrentOrganization()
  const { contactId = '' } = useParams()
  const contact = useContact(organization.id, contactId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const detailPath = `/app/${organization.id}/contactos/${contactId}`

  const mutation = useMutation({
    mutationFn: (values: ContactFormValues) =>
      updateContact(organization.id, contactId, toContactWrite(values)),
    onSuccess: async () => {
      toast.success('Guardamos los cambios.')
      // lead_list y task_list traen el nombre y el teléfono del contacto (botones de WhatsApp del tablero,
      // las listas y Seguimientos pendientes): también se refrescan.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: contactKeys.all(organization.id) }),
        queryClient.invalidateQueries({ queryKey: leadKeys.all(organization.id) }),
        queryClient.invalidateQueries({ queryKey: taskKeys.all(organization.id) }),
      ])
      void navigate(detailPath, { replace: true })
    },
    onError: (error) => setFormError(contactErrorMessage(error)),
  })

  if (contact.isPending) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" aria-busy="true" aria-label="Cargando contacto">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }
  if (contact.isError) {
    return <ErrorState error={contact.error} onRetry={() => void contact.refetch()} />
  }
  if (!contact.data || contact.data.deleted_at) {
    return <ContactNotFound organizationId={organization.id} />
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <title>{`Editar a ${contact.data.display_name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={detailPath}>
          <ArrowLeftIcon aria-hidden="true" />
          {contact.data.display_name}
        </Link>
      </Button>
      <PageTitle>Editar contacto</PageTitle>
      <Card>
        <CardContent>
          <ContactForm
            organizationId={organization.id}
            contactId={contactId}
            defaultValues={toFormValues(contact.data)}
            submitLabel="Guardar cambios"
            loadingText="Guardando…"
            isSubmitting={mutation.isPending}
            formError={formError}
            cancelTo={detailPath}
            onSubmit={(values) => {
              setFormError(null)
              mutation.mutate(values)
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { PageTitle } from '@/components/shared/page-title'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useAuth } from '@/features/auth/use-auth'
import { createContact } from '@/features/contacts/api'
import { ContactForm } from '@/features/contacts/components/contact-form'
import { contactErrorMessage } from '@/features/contacts/errors'
import { contactKeys } from '@/features/contacts/hooks'
import {
  emptyContactForm,
  toContactWrite,
  type ContactFormValues,
} from '@/features/contacts/schemas'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useSubmitOnce } from '@/hooks/use-submit-once'

export function ContactNewPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const listPath = `/app/${organization.id}/contactos`
  const once = useSubmitOnce()

  const mutation = useMutation({
    mutationFn: (values: ContactFormValues) =>
      createContact(organization.id, toContactWrite(values), once.requestId),
    onSuccess: async (contactId, values) => {
      toast.success(`Guardamos a ${`${values.firstName} ${values.lastName}`.trim()}.`)
      await queryClient.invalidateQueries({ queryKey: contactKeys.all(organization.id) })
      void navigate(`${listPath}/${contactId}`, { replace: true })
    },
    onError: (error) => setFormError(contactErrorMessage(error)),
  })

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <title>{`Nuevo contacto · ${organization.name} · CierreFlow`}</title>
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to={listPath}>
          <ArrowLeftIcon aria-hidden="true" />
          Contactos
        </Link>
      </Button>
      <div className="space-y-1">
        <PageTitle>Nuevo contacto</PageTitle>
        <p className="text-muted-foreground">Solo el nombre es obligatorio.</p>
      </div>
      <Card>
        <CardContent>
          <ContactForm
            organizationId={organization.id}
            // Por omisión, quien lo crea queda como responsable.
            defaultValues={{ ...emptyContactForm, ownerId: user?.id ?? '' }}
            submitLabel="Guardar contacto"
            loadingText="Guardando…"
            isSubmitting={mutation.isPending}
            formError={formError}
            cancelTo={listPath}
            onSubmit={(values) =>
              void once.run(() => {
                setFormError(null)
                return mutation.mutateAsync(values)
              })
            }
          />
        </CardContent>
      </Card>
    </div>
  )
}

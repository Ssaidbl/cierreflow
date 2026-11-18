import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { MailIcon } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { BrandMark } from '@/components/shared/brand'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/features/auth/use-auth'
import { createOrganization } from '@/features/organizations/api'
import { INDUSTRIES, MEXICAN_STATES } from '@/features/organizations/catalogs'
import { myOrganizationsQueryKey, useMyOrganizations } from '@/features/organizations/hooks'
import {
  createOrganizationSchema,
  type CreateOrganizationValues,
} from '@/features/organizations/schemas'
import { INVITATION_PATH, readPendingInvitation } from '@/features/team/invitation-link'
import { toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

export function CreateOrganizationPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const organizations = useMyOrganizations()
  const [formError, setFormError] = useState<string | null>(null)
  // Quien llegó por un enlace de invitación probablemente no necesita crear un negocio.
  const [hasPendingInvitation] = useState(() => readPendingInvitation() !== null)

  const form = useForm<CreateOrganizationValues>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: { name: '', industry: '', city: '', state: '', phone: '' },
    mode: 'onTouched',
  })

  const mutation = useMutation({
    mutationFn: createOrganization,
    onSuccess: async ({ organizationId, detailsSaved }) => {
      await queryClient.invalidateQueries({ queryKey: myOrganizationsQueryKey(user?.id ?? '') })
      if (detailsSaved) toast.success('¡Listo! Tu negocio está creado.')
      else
        toast.warning(
          'Tu negocio está creado, pero no pudimos guardar el sector o la ubicación. Podrás editarlos más adelante.',
        )
      void navigate(`/app/${organizationId}`, { replace: true })
    },
    onError: (error) => setFormError(toUserMessage(error)),
  })

  async function signOut() {
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) {
      toast.error(toUserMessage(error))
      return
    }
    // Sin `replace`: si después presiona "atrás", la ruta protegida lo regresa a /login.
    void navigate('/login')
  }

  function onSubmit(values: CreateOrganizationValues) {
    setFormError(null)
    mutation.mutate(values)
  }

  const hasOrganizations = (organizations.data?.length ?? 0) > 0

  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-muted/40 px-4 py-10">
      <title>Crea tu negocio · CierreFlow</title>
      <div className="mb-6 flex items-center gap-2 text-lg font-semibold">
        <BrandMark />
        CierreFlow
      </div>
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl font-semibold">Crea tu negocio</h1>
          </CardTitle>
          <CardDescription>
            Con esto preparamos tu espacio: un embudo de ventas listo para usar y tu equipo. Solo el
            nombre es obligatorio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {hasPendingInvitation && (
            <Alert className="mb-6">
              <MailIcon aria-hidden="true" />
              <AlertTitle>Tienes una invitación pendiente</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>Si te invitaron a un negocio, no necesitas crear uno: acepta la invitación.</p>
                <Button asChild size="sm">
                  <Link to={INVITATION_PATH}>Ver mi invitación</Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
            <FieldGroup>
              <FormAlert message={formError} />
              <TextField
                control={form.control}
                name="name"
                label="Nombre del negocio"
                placeholder="Por ejemplo: Taller Hernández"
                autoComplete="organization"
                autoFocus
              />
              <Controller
                control={form.control}
                name="industry"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="organization-industry">Sector (opcional)</FieldLabel>
                    <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="organization-industry"
                        aria-invalid={fieldState.invalid}
                        onBlur={field.onBlur}
                      >
                        <SelectValue placeholder="Elige a qué se dedica" />
                      </SelectTrigger>
                      <SelectContent>
                        {INDUSTRIES.map((industry) => (
                          <SelectItem key={industry} value={industry}>
                            {industry}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                  </Field>
                )}
              />
              <div className="grid gap-6 sm:grid-cols-2">
                <TextField
                  control={form.control}
                  name="city"
                  label="Ciudad (opcional)"
                  autoComplete="address-level2"
                />
                <Controller
                  control={form.control}
                  name="state"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="organization-state">Estado (opcional)</FieldLabel>
                      <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger
                          id="organization-state"
                          aria-invalid={fieldState.invalid}
                          onBlur={field.onBlur}
                        >
                          <SelectValue placeholder="Elige un estado" />
                        </SelectTrigger>
                        <SelectContent>
                          {MEXICAN_STATES.map((state) => (
                            <SelectItem key={state} value={state}>
                              {state}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                    </Field>
                  )}
                />
              </div>
              <TextField
                control={form.control}
                name="phone"
                label="Teléfono del negocio (opcional)"
                type="tel"
                autoComplete="tel"
                placeholder="55 1234 5678"
                description="Si es de otro país, agrega la lada, por ejemplo +1 415 555 0100."
              />
              <SubmitButton
                isLoading={mutation.isPending}
                loadingText="Creando tu negocio…"
                className="w-full"
              >
                Crear mi negocio
              </SubmitButton>
              <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                {hasOrganizations && (
                  <Link to="/app" className="text-foreground underline underline-offset-4">
                    Cancelar y volver
                  </Link>
                )}
                <p>
                  {user?.email && <>Entraste como {user.email}. </>}
                  <button
                    type="button"
                    className="text-foreground underline underline-offset-4"
                    onClick={() => void signOut()}
                  >
                    Cerrar sesión
                  </button>
                </p>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}

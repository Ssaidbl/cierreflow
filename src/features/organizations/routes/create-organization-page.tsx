import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlertIcon, MailIcon } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SceneShell } from '@/components/shared/scene-shell'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/use-auth'
import { createOrganization } from '@/features/organizations/api'
import { MEXICAN_STATES } from '@/features/organizations/catalogs'
import { myOrganizationsQueryKey, useMyOrganizations } from '@/features/organizations/hooks'
import {
  createOrganizationSchema,
  type CreateOrganizationValues,
} from '@/features/organizations/schemas'
import { DEFAULT_SECTOR } from '@/features/sectors/api'
import { useBusinessSectors } from '@/features/sectors/hooks'
import { stagesSummary } from '@/features/sectors/template-preview'
import { INVITATION_PATH, readPendingInvitation } from '@/features/team/invitation-link'
import { toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'
import { useSubmitOnce } from '@/hooks/use-submit-once'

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
    defaultValues: { name: '', sector: DEFAULT_SECTOR, city: '', state: '', phone: '' },
    mode: 'onTouched',
  })
  const sectors = useBusinessSectors()
  const selectedSector = useWatch({ control: form.control, name: 'sector' })
  const sector = sectors.data?.find((item) => item.code === selectedSector)

  const once = useSubmitOnce()
  const mutation = useMutation({
    mutationFn: (values: CreateOrganizationValues) => createOrganization(values, once.requestId),
    onSuccess: async ({ organizationId, detailsSaved }) => {
      await queryClient.invalidateQueries({ queryKey: myOrganizationsQueryKey(user?.id ?? '') })
      if (detailsSaved) toast.success('¡Listo! Tu negocio está creado.')
      else
        toast.warning(
          'Tu negocio está creado, pero no pudimos guardar la ubicación o el teléfono. Podrás editarlos más adelante.',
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
    return once.run(() => {
      setFormError(null)
      return mutation.mutateAsync(values)
    })
  }

  const hasOrganizations = (organizations.data?.length ?? 0) > 0

  return (
    <SceneShell
      scene="onboarding"
      tagline="Prepara el espacio de tu negocio y empieza a vender en orden."
    >
      <title>Crea tu negocio · CierreFlow</title>
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold tracking-tight">Crea tu negocio</h1>
          </CardTitle>
          <CardDescription>
            Con esto preparamos tu espacio: un embudo de ventas y mensajes de WhatsApp listos para
            usar según tu giro. Solo el nombre y el giro son obligatorios.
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
                name="sector"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="organization-sector">Giro del negocio</FieldLabel>
                    {sectors.isPending ? (
                      <Skeleton
                        className="h-9"
                        aria-busy="true"
                        aria-label="Cargando la lista de giros"
                      />
                    ) : sectors.isError ? (
                      // Sin la lista no se puede elegir, pero el negocio se puede crear con el giro por defecto.
                      <Alert variant="destructive">
                        <CircleAlertIcon aria-hidden="true" />
                        <AlertDescription className="space-y-3">
                          <p>
                            No pudimos cargar la lista de giros. Si continúas, tu negocio queda como
                            «Servicios en general» y podrás cambiar el giro después en
                            Configuración.
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void sectors.refetch()}
                          >
                            Intentar de nuevo
                          </Button>
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger
                          id="organization-sector"
                          aria-invalid={fieldState.invalid}
                          aria-describedby={
                            sector
                              ? 'organization-sector-description organization-sector-stages'
                              : 'organization-sector-description'
                          }
                          onBlur={field.onBlur}
                        >
                          <SelectValue placeholder="Elige a qué se dedica" />
                        </SelectTrigger>
                        <SelectContent>
                          {sectors.data.map((item) => (
                            <SelectItem key={item.code} value={item.code}>
                              {item.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <FieldDescription id="organization-sector-description">
                      Preparamos tu embudo y tus mensajes de WhatsApp según tu giro. Podrás
                      cambiarlos después.
                    </FieldDescription>
                    {sector && (
                      <FieldDescription
                        id="organization-sector-stages"
                        data-testid="sector-stages-preview"
                      >
                        Etapas: {stagesSummary(sector.stages)}
                      </FieldDescription>
                    )}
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
                  <Link to="/app" className="link">
                    Cancelar y volver
                  </Link>
                )}
                <p>
                  {user?.email && <>Entraste como {user.email}. </>}
                  <button type="button" className="link" onClick={() => void signOut()}>
                    Cerrar sesión
                  </button>
                </p>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </SceneShell>
  )
}

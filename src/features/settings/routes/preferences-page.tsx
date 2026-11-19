import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
import { FormAlert } from '@/components/shared/form-alert'
import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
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
import { useGettingStartedHidden } from '@/features/onboarding/visibility'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import {
  updateOrganizationPreferences,
  type OrganizationPreferences,
} from '@/features/settings/api'
import { organizationSettingsKey, useOrganizationPreferences } from '@/features/settings/hooks'
import {
  preferencesSchema,
  toPreferencesUpdate,
  type PreferencesValues,
} from '@/features/settings/schemas'
import { findTimeZone, MEXICAN_TIME_ZONES } from '@/features/settings/time-zones'
import { toUserMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

function PreferencesForm({
  organizationId,
  preferences,
}: {
  organizationId: string
  preferences: OrganizationPreferences
}) {
  const queryClient = useQueryClient()
  const zoneId = useId()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<PreferencesValues>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: {
      timezone: preferences.timezone,
      followUpDays: String(preferences.follow_up_default_days),
    },
    mode: 'onTouched',
  })
  const selectedZone = useWatch({ control: form.control, name: 'timezone' })
  // Una zona guardada que no está en la lista (p. ej. puesta a mano en la base) se conserva como opción.
  const zones = findTimeZone(preferences.timezone)
    ? MEXICAN_TIME_ZONES
    : [
        { id: preferences.timezone, label: preferences.timezone, city: preferences.timezone },
        ...MEXICAN_TIME_ZONES,
      ]

  const mutation = useMutation({
    mutationFn: (values: PreferencesValues) =>
      updateOrganizationPreferences(organizationId, toPreferencesUpdate(values)),
    onSuccess: async (_, values) => {
      form.reset(values)
      // Refresca la zona del layout (y con ella todas las fechas) y los días que propone "Nueva oportunidad".
      await queryClient.invalidateQueries({ queryKey: organizationSettingsKey(organizationId) })
      toast.success('Guardamos las preferencias.')
    },
    onError: (error) => setFormError(toUserMessage(error)),
  })

  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          setFormError(null)
          mutation.mutate(values)
        })(event)
      }
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <Controller
          control={form.control}
          name="timezone"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={zoneId}>Zona horaria del negocio</FieldLabel>
              <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger
                  id={zoneId}
                  aria-invalid={fieldState.invalid}
                  aria-describedby={`${zoneId}-description`}
                  onBlur={field.onBlur}
                  className="w-full"
                >
                  <SelectValue placeholder="Elige una zona" />
                </SelectTrigger>
                <SelectContent>
                  {zones.map((zone) => (
                    <SelectItem key={zone.id} value={zone.id}>
                      {zone.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription id={`${zoneId}-description`}>
                Todas las fechas y horas de CierreFlow (vencimientos, seguimientos, historial y los
                periodos del Inicio) se muestran y se capturan en esta zona, para todo tu equipo.
                {selectedZone && (
                  <span className="mt-1 block">
                    Hora actual en esa zona:{' '}
                    <span className="font-medium text-foreground" data-testid="zone-now">
                      {formatDateTime(new Date(), selectedZone)}
                    </span>
                  </span>
                )}
              </FieldDescription>
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
        <TextField
          control={form.control}
          name="followUpDays"
          label="Días para proponer el próximo seguimiento"
          inputMode="numeric"
          maxLength={3}
          className="w-24"
          description="Al crear una oportunidad, proponemos el próximo seguimiento dentro de estos días, a las 10:00. Usa 0 para proponerlo hoy."
        />
        <SubmitButton
          isLoading={mutation.isPending}
          loadingText="Guardando…"
          disabled={mutation.isPending || !form.formState.isDirty}
          className="w-fit"
        >
          Guardar preferencias
        </SubmitButton>
      </FieldGroup>
    </form>
  )
}

const LOCALES: Record<string, string> = { 'es-MX': 'Español (México)' }
const CURRENCIES: Record<string, string> = { MXN: 'Peso mexicano (MXN)' }

export function PreferencesPage() {
  const { organization } = useCurrentOrganization()
  const preferences = useOrganizationPreferences(organization.id)

  return (
    <div className="space-y-6">
      <title>{`Preferencias · ${organization.name} · CierreFlow`}</title>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Preferencias</h2>
          </CardTitle>
          <CardDescription>
            Cómo trabaja tu negocio con las fechas y los seguimientos.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {preferences.isError ? (
            <ErrorState error={preferences.error} onRetry={() => void preferences.refetch()} />
          ) : preferences.isPending ? (
            <div className="space-y-4" aria-busy="true" aria-label="Cargando las preferencias">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-24" />
            </div>
          ) : (
            <PreferencesForm
              key={preferences.dataUpdatedAt}
              organizationId={organization.id}
              preferences={preferences.data}
            />
          )}
        </CardContent>
      </Card>
      {preferences.data && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-base font-semibold">Idioma y moneda</h2>
            </CardTitle>
            <CardDescription>
              CierreFlow funciona en español de México y con montos en pesos. Por ahora no se pueden
              cambiar.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <KeyValueList>
              <KeyValueRow label="Idioma">
                {LOCALES[preferences.data.locale] ?? preferences.data.locale}
              </KeyValueRow>
              <KeyValueRow label="Moneda">
                {CURRENCIES[preferences.data.currency] ?? preferences.data.currency}
              </KeyValueRow>
            </KeyValueList>
          </CardContent>
        </Card>
      )}
      <GettingStartedVisibilityCard organizationId={organization.id} />
    </div>
  )
}

/** "Cómo empezar" en el menú: comodidad de cada persona en este navegador, no del negocio. */
function GettingStartedVisibilityCard({ organizationId }: { organizationId: string }) {
  const { user } = useAuth()
  const [hidden, setHidden] = useGettingStartedHidden(user?.id ?? '', organizationId)
  return (
    <Card data-testid="getting-started-visibility">
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Guía "Cómo empezar"</h2>
        </CardTitle>
        <CardDescription>
          {hidden
            ? 'Está oculta del menú. Este ajuste es solo tuyo y solo en este navegador.'
            : 'Aparece en el menú con los primeros pasos. Este ajuste es solo tuyo y solo en este navegador.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            setHidden(!hidden)
            toast.success(
              hidden
                ? '"Cómo empezar" vuelve a aparecer en el menú.'
                : 'Ocultamos "Cómo empezar" del menú.',
            )
          }}
        >
          {hidden ? 'Mostrar en el menú' : 'Ocultar del menú'}
        </Button>
        <Button asChild variant="ghost">
          <Link to={`/app/${organizationId}/como-empezar`}>Abrir la guía</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

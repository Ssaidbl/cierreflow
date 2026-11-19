import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Controller, useForm, type Control } from 'react-hook-form'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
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
import { MEXICAN_STATES } from '@/features/organizations/catalogs'
import { myOrganizationsQueryKey, useCurrentOrganization } from '@/features/organizations/hooks'
import type { BusinessSector } from '@/features/sectors/api'
import { useBusinessSectors } from '@/features/sectors/hooks'
import { updateBusinessDetails, type BusinessDetails } from '@/features/settings/api'
import { businessKey, useBusinessDetails } from '@/features/settings/hooks'
import { businessSchema, toBusinessUpdate, type BusinessValues } from '@/features/settings/schemas'
import { toUserMessage } from '@/lib/errors'
import { formatPhone } from '@/lib/phone'

// Radix Select no admite un valor vacío: "Sin especificar" se guarda como null.
const NONE = '__none__'

function CatalogSelect({
  control,
  name,
  label,
  options,
  placeholder,
}: {
  control: Control<BusinessValues>
  name: 'state'
  label: string
  options: readonly string[]
  placeholder: string
}) {
  const id = useId()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        // Un valor guardado antes que no está en la lista se conserva como opción.
        const all =
          field.value && !options.includes(field.value) ? [field.value, ...options] : options
        return (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Select
              name={field.name}
              value={field.value || NONE}
              onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
            >
              <SelectTrigger id={id} aria-invalid={fieldState.invalid} onBlur={field.onBlur}>
                <SelectValue placeholder={placeholder} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Sin especificar</SelectItem>
                {all.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )
      }}
    />
  )
}

/** Giro del negocio (business_sectors). Cambiarlo no toca el embudo: eso lo hace "Aplicar plantilla de mi giro". */
function SectorSelect({
  control,
  sectors,
}: {
  control: Control<BusinessValues>
  sectors: BusinessSector[]
}) {
  const id = useId()
  return (
    <Controller
      control={control}
      name="sector"
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={id}>Giro</FieldLabel>
          <Select name={field.name} value={field.value} onValueChange={field.onChange}>
            <SelectTrigger
              id={id}
              aria-invalid={fieldState.invalid}
              aria-describedby={`${id}-description`}
              onBlur={field.onBlur}
            >
              <SelectValue placeholder="Elige a qué se dedica" />
            </SelectTrigger>
            <SelectContent>
              {sectors.map((sector) => (
                <SelectItem key={sector.code} value={sector.code}>
                  {sector.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription id={`${id}-description`}>
            Cambiar el giro no cambia tu embudo. Para usar las etapas y los mensajes de tu giro, ve
            a Configuración → Embudo y aplica la plantilla.
          </FieldDescription>
          {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
        </Field>
      )}
    />
  )
}

function BusinessForm({
  organizationId,
  details,
  sectors,
}: {
  organizationId: string
  details: BusinessDetails
  sectors: BusinessSector[]
}) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<BusinessValues>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      name: details.name,
      sector: details.sector,
      city: details.city ?? '',
      state: details.state ?? '',
      phone: details.business_phone ? formatPhone(details.business_phone) : '',
      taxId: details.tax_id ?? '',
      addressLine: details.address_line ?? '',
      postalCode: details.postal_code ?? '',
    },
    mode: 'onTouched',
  })

  const mutation = useMutation({
    mutationFn: (values: BusinessValues) =>
      updateBusinessDetails(organizationId, toBusinessUpdate(values)),
    onSuccess: async (_, values) => {
      form.reset(values)
      await Promise.all([
        // También el giro que muestra Configuración → Embudo.
        queryClient.invalidateQueries({ queryKey: businessKey(organizationId) }),
        // El nombre aparece en el selector de negocios y en el encabezado.
        queryClient.invalidateQueries({ queryKey: myOrganizationsQueryKey(user?.id ?? '') }),
      ])
      toast.success('Guardamos los datos del negocio.')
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
        <TextField
          control={form.control}
          name="name"
          label="Nombre del negocio"
          autoComplete="organization"
        />
        <SectorSelect control={form.control} sectors={sectors} />
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="city"
            label="Ciudad"
            autoComplete="address-level2"
          />
          <CatalogSelect
            control={form.control}
            name="state"
            label="Estado"
            options={MEXICAN_STATES}
            placeholder="Elige un estado"
          />
        </div>
        <TextField
          control={form.control}
          name="phone"
          label="Teléfono del negocio"
          type="tel"
          autoComplete="tel"
          placeholder="55 1234 5678"
          description="Si es de otro país, agrega la lada, por ejemplo +1 415 555 0100."
        />
        <TextField
          control={form.control}
          name="taxId"
          label="RFC (opcional)"
          autoComplete="off"
          placeholder="ABC010203XY9"
          className="uppercase"
          description="El del negocio, sin espacios ni guiones (los quitamos si los escribes)."
        />
        <TextField
          control={form.control}
          name="addressLine"
          label="Dirección (opcional)"
          autoComplete="street-address"
          placeholder="Calle, número y colonia"
        />
        <TextField
          control={form.control}
          name="postalCode"
          label="Código postal (opcional)"
          autoComplete="postal-code"
          inputMode="numeric"
          maxLength={5}
          className="w-32"
        />
        <SubmitButton
          isLoading={mutation.isPending}
          loadingText="Guardando…"
          disabled={mutation.isPending || !form.formState.isDirty}
          className="w-fit"
        >
          Guardar cambios
        </SubmitButton>
      </FieldGroup>
    </form>
  )
}

export function BusinessSettingsPage() {
  const { organization } = useCurrentOrganization()
  const details = useBusinessDetails(organization.id)
  const sectors = useBusinessSectors()

  return (
    <Card>
      <title>{`Datos del negocio · ${organization.name} · CierreFlow`}</title>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">Datos del negocio</h2>
        </CardTitle>
        <CardDescription>
          Así aparece tu negocio para tu equipo. Solo el nombre y el giro son obligatorios; el RFC y
          la dirección sirven para tus cotizaciones y facturas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {details.isError || sectors.isError ? (
          <ErrorState
            error={details.error ?? sectors.error}
            onRetry={() => {
              if (details.isError) void details.refetch()
              if (sectors.isError) void sectors.refetch()
            }}
          />
        ) : details.isPending || sectors.isPending ? (
          <div className="space-y-4" aria-busy="true" aria-label="Cargando los datos del negocio">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : (
          <BusinessForm
            key={details.dataUpdatedAt}
            organizationId={organization.id}
            details={details.data}
            sectors={sectors.data}
          />
        )}
      </CardContent>
    </Card>
  )
}

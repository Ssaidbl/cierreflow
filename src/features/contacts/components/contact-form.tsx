import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Controller, useForm, useWatch, type Control } from 'react-hook-form'
import { Link } from 'react-router'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { findDuplicates } from '@/features/contacts/api'
import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import { DuplicateAlert } from '@/features/contacts/components/duplicate-alert'
import { contactKeys, useDuplicateCheck } from '@/features/contacts/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import {
  contactFormSchema,
  duplicateKeys,
  type ContactFormValues,
} from '@/features/contacts/schemas'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

// Radix Select no admite el valor vacío: "Sin …" se representa con este valor y se guarda como null.
const NONE = '__none__'

function SelectField({
  control,
  name,
  label,
  placeholder,
  noneLabel,
  options,
}: {
  control: Control<ContactFormValues>
  name: 'source' | 'ownerId'
  label: string
  placeholder: string
  noneLabel: string
  options: { value: string; label: string }[]
}) {
  const id = useId()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Select
            name={field.name}
            value={field.value === '' ? NONE : field.value}
            onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
          >
            <SelectTrigger id={id} aria-invalid={fieldState.invalid} onBlur={field.onBlur}>
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{noneLabel}</SelectItem>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
        </Field>
      )}
    />
  )
}

type ContactFormProps = {
  organizationId: string
  defaultValues: ContactFormValues
  /** Al editar: el propio contacto no cuenta como duplicado. */
  contactId?: string
  submitLabel: string
  loadingText: string
  isSubmitting: boolean
  formError: string | null
  cancelTo: string
  onSubmit: (values: ContactFormValues) => void
}

export function ContactForm({
  organizationId,
  defaultValues,
  contactId,
  submitLabel,
  loadingText,
  isSubmitting,
  formError,
  cancelTo,
  onSubmit,
}: ContactFormProps) {
  const queryClient = useQueryClient()
  const team = useTeamMembers(organizationId)
  const notesId = useId()
  const [checking, setChecking] = useState(false)
  const [blockedError, setBlockedError] = useState<string | null>(null)

  const form = useForm<ContactFormValues>({
    resolver: zodResolver(contactFormSchema),
    defaultValues,
    mode: 'onTouched',
  })

  // Aviso de duplicado mientras se escribe (con una pausa para no consultar en cada tecla).
  const [email, phone, firstName, lastName] = useWatch({
    control: form.control,
    name: ['email', 'phone', 'firstName', 'lastName'],
  })
  // Se aplaza cada texto por separado: un objeto nuevo en cada render reiniciaría la pausa sin fin.
  const debouncedEmail = useDebouncedValue(email, 400)
  const debouncedPhone = useDebouncedValue(phone, 400)
  const debouncedName = useDebouncedValue(`${firstName.trim()} ${lastName.trim()}`.trim(), 400)
  // Al editar, un nombre sin cambios no es un aviso nuevo.
  const unchangedName =
    contactId !== undefined &&
    debouncedName === `${defaultValues.firstName} ${defaultValues.lastName}`.trim()
  const duplicateKeysToCheck = {
    ...duplicateKeys({ email: debouncedEmail, phone: debouncedPhone }),
    displayName: debouncedName && !unchangedName ? debouncedName : null,
  }
  const duplicates = useDuplicateCheck(organizationId, duplicateKeysToCheck, contactId)

  async function handleValid(values: ContactFormValues) {
    setBlockedError(null)
    setChecking(true)
    try {
      // Última revisión justo antes de guardar. La base tiene la última palabra (índice único).
      const keys = { ...duplicateKeys(values), displayName: null }
      const matches = await queryClient.fetchQuery({
        queryKey: contactKeys.duplicates(organizationId, keys, contactId),
        queryFn: () => findDuplicates(organizationId, keys, contactId),
        staleTime: 0,
      })
      if (matches.length > 0) {
        setBlockedError(
          'No guardamos el contacto porque ya existe otro con el mismo correo o teléfono.',
        )
        return
      }
    } catch {
      // Si la revisión previa falla, se intenta guardar: la base rechaza el duplicado con un mensaje claro.
    } finally {
      setChecking(false)
    }
    onSubmit(values)
  }

  const teamOptions = (team.data ?? []).map((member) => ({
    value: member.userId,
    label: member.fullName ? `${member.fullName} (${member.email})` : member.email,
  }))
  // Un responsable que ya no está en el equipo no aparece en la lista: se muestra como opción para no perderlo.
  const currentOwner = form.getValues('ownerId')
  if (currentOwner && team.data && !teamOptions.some((option) => option.value === currentOwner)) {
    teamOptions.push({ value: currentOwner, label: 'Persona que ya no está en el equipo' })
  }

  return (
    <form noValidate onSubmit={(event) => void form.handleSubmit(handleValid)(event)}>
      <FieldGroup>
        <FormAlert message={blockedError ?? formError} />
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="firstName"
            label="Nombre"
            autoComplete="off"
            autoFocus
          />
          <TextField
            control={form.control}
            name="lastName"
            label="Apellidos (opcional)"
            autoComplete="off"
          />
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="email"
            label="Correo (opcional)"
            type="email"
            inputMode="email"
            autoComplete="off"
            placeholder="nombre@empresa.com"
          />
          <TextField
            control={form.control}
            name="phone"
            label="Teléfono (opcional)"
            type="tel"
            autoComplete="off"
            placeholder="55 1234 5678"
            description="Si es de otro país, agrega la lada, por ejemplo +1 415 555 0100."
          />
        </div>
        {duplicates.data && (
          <DuplicateAlert organizationId={organizationId} matches={duplicates.data} />
        )}
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="companyName"
            label="Empresa (opcional)"
            autoComplete="off"
          />
          <TextField
            control={form.control}
            name="jobTitle"
            label="Puesto (opcional)"
            autoComplete="off"
          />
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <SelectField
            control={form.control}
            name="source"
            label="¿Cómo llegó? (opcional)"
            placeholder="Elige una opción"
            noneLabel="Sin especificar"
            options={Object.entries(CONTACT_SOURCES).map(([value, label]) => ({ value, label }))}
          />
          <SelectField
            control={form.control}
            name="ownerId"
            label="Responsable (opcional)"
            placeholder={team.isPending ? 'Cargando tu equipo…' : 'Elige a alguien'}
            noneLabel="Sin responsable"
            options={teamOptions}
          />
        </div>
        <Controller
          control={form.control}
          name="notes"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={notesId}>Notas generales (opcional)</FieldLabel>
              <Textarea
                {...field}
                id={notesId}
                rows={4}
                aria-invalid={fieldState.invalid}
                aria-describedby={`${notesId}-description`}
              />
              <FieldDescription id={`${notesId}-description`}>
                Datos que conviene tener a la mano. Para registrar llamadas o visitas usa el
                historial del contacto.
              </FieldDescription>
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" asChild>
            <Link to={cancelTo}>Cancelar</Link>
          </Button>
          <SubmitButton isLoading={isSubmitting || checking} loadingText={loadingText}>
            {submitLabel}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

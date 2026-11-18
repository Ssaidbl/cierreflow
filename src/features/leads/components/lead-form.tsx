import { zodResolver } from '@hookform/resolvers/zod'
import { useId } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { Stage } from '@/features/leads/api'
import { ContactPicker } from '@/features/leads/components/contact-picker'
import { leadFormSchema, type LeadFormValues } from '@/features/leads/schemas'
import { teamOptions, useTeamMembers } from '@/features/organizations/team'

// Radix Select no admite el valor vacío: "Sin responsable" se representa con este valor y se guarda como null.
const NONE = '__none__'

type LeadFormProps = {
  organizationId: string
  stages: Stage[]
  defaultValues: LeadFormValues
  submitLabel: string
  loadingText: string
  isSubmitting: boolean
  formError: string | null
  cancelTo: string
  onSubmit: (values: LeadFormValues, isLostStage: boolean) => void
}

export function LeadForm({
  organizationId,
  stages,
  defaultValues,
  submitLabel,
  loadingText,
  isSubmitting,
  formError,
  cancelTo,
  onSubmit,
}: LeadFormProps) {
  const team = useTeamMembers(organizationId)
  const id = useId()
  const form = useForm<LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    defaultValues,
    mode: 'onTouched',
  })
  const stageId = useWatch({ control: form.control, name: 'stageId' })
  const isLostStage = stages.find((stage) => stage.id === stageId)?.stage_type === 'lost'

  const owners = teamOptions(team.data)
  // Un responsable que ya no está en el equipo no aparece en la lista: se muestra para no perderlo.
  const currentOwner = form.getValues('ownerId')
  if (currentOwner && team.data && !owners.some((option) => option.value === currentOwner)) {
    owners.push({ value: currentOwner, label: 'Persona que ya no está en el equipo' })
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void form.handleSubmit((values) => onSubmit(values, isLostStage))(event)}
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <Controller
          control={form.control}
          name="contactId"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-contact`}>Contacto</FieldLabel>
              <ContactPicker
                organizationId={organizationId}
                value={field.value}
                onChange={(value) => {
                  field.onChange(value)
                  if (value) void form.trigger('contactId')
                }}
                inputId={`${id}-contact`}
                invalid={fieldState.invalid}
                describedBy={fieldState.invalid ? `${id}-contact-error` : undefined}
              />
              {fieldState.invalid && (
                <FieldError id={`${id}-contact-error`} errors={[fieldState.error]} />
              )}
            </Field>
          )}
        />
        <TextField
          control={form.control}
          name="title"
          label="Servicio de interés"
          placeholder="Por ejemplo: afinación mayor"
          autoComplete="off"
        />
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            control={form.control}
            name="value"
            label="Valor estimado sin IVA (MXN) (opcional)"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            description="En pesos, sin IVA. Por ejemplo 12,500.00."
          />
          <Controller
            control={form.control}
            name="nextFollowUp"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${id}-follow-up`}>Próximo seguimiento (opcional)</FieldLabel>
                <Input
                  {...field}
                  id={`${id}-follow-up`}
                  type="datetime-local"
                  aria-invalid={fieldState.invalid}
                  aria-describedby={`${id}-follow-up-description`}
                />
                <FieldDescription id={`${id}-follow-up-description`}>
                  Si no pones fecha, la oportunidad aparece como pendiente.
                </FieldDescription>
                {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
              </Field>
            )}
          />
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <Controller
            control={form.control}
            name="stageId"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${id}-stage`}>Etapa</FieldLabel>
                <Select name={field.name} value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id={`${id}-stage`}
                    aria-invalid={fieldState.invalid}
                    onBlur={field.onBlur}
                  >
                    <SelectValue placeholder="Elige una etapa" />
                  </SelectTrigger>
                  <SelectContent>
                    {stages.map((stage) => (
                      <SelectItem key={stage.id} value={stage.id}>
                        {stage.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name="ownerId"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${id}-owner`}>Responsable (opcional)</FieldLabel>
                <Select
                  name={field.name}
                  value={field.value === '' ? NONE : field.value}
                  onValueChange={(value) => field.onChange(value === NONE ? '' : value)}
                >
                  <SelectTrigger
                    id={`${id}-owner`}
                    aria-invalid={fieldState.invalid}
                    onBlur={field.onBlur}
                  >
                    <SelectValue
                      placeholder={team.isPending ? 'Cargando tu equipo…' : 'Elige a alguien'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Sin responsable</SelectItem>
                    {owners.map((option) => (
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
        </div>
        {isLostStage && (
          <Controller
            control={form.control}
            name="lostReason"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor={`${id}-lost-reason`}>Motivo de pérdida (opcional)</FieldLabel>
                <Textarea
                  {...field}
                  id={`${id}-lost-reason`}
                  rows={3}
                  placeholder="Por ejemplo: eligió otro taller por precio"
                  aria-invalid={fieldState.invalid}
                />
                {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
              </Field>
            )}
          />
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="outline" asChild>
            <Link to={cancelTo}>Cancelar</Link>
          </Button>
          <SubmitButton isLoading={isSubmitting} loadingText={loadingText}>
            {submitLabel}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

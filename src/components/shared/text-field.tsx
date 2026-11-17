import { useId, type ComponentProps } from 'react'
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form'

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

type TextFieldProps<T extends FieldValues> = {
  control: Control<T>
  name: FieldPath<T>
  label: string
  description?: string
} & Omit<ComponentProps<'input'>, 'name' | 'defaultValue' | 'value' | 'onChange' | 'onBlur'>

/** Campo de texto con etiqueta, ayuda y error en línea, conectado a React Hook Form. */
export function TextField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  id,
  ...inputProps
}: TextFieldProps<T>) {
  const autoId = useId()
  const inputId = id ?? autoId
  const descriptionId = `${inputId}-description`
  const errorId = `${inputId}-error`

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
          <Input
            {...inputProps}
            {...field}
            value={field.value ?? ''}
            // Un campo vacío que nadie ha llenado no muestra error al perder el foco (se valida al escribir
            // o al enviar). Evita además que el mensaje empuje la página justo cuando se hace clic en un enlace.
            onBlur={() => {
              if (field.value) field.onBlur()
            }}
            id={inputId}
            aria-invalid={fieldState.invalid}
            aria-describedby={
              [description && descriptionId, fieldState.invalid && errorId]
                .filter(Boolean)
                .join(' ') || undefined
            }
          />
          {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
          {fieldState.invalid && <FieldError id={errorId} errors={[fieldState.error]} />}
        </Field>
      )}
    />
  )
}

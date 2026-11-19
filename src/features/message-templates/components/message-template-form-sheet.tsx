import { zodResolver } from '@hookform/resolvers/zod'
import { PlusIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import type { MessageTemplate } from '@/features/message-templates/api'
import {
  isDuplicateTemplateNameError,
  messageTemplateErrorMessage,
} from '@/features/message-templates/errors'
import {
  useCreateMessageTemplate,
  useUpdateMessageTemplate,
} from '@/features/message-templates/mutations'
import {
  DUPLICATE_TEMPLATE_NAME,
  isDuplicateTemplateName,
  messageTemplateSchema,
  TEMPLATE_BODY_MAX,
  type MessageTemplateValues,
} from '@/features/message-templates/schemas'
import { TEMPLATE_VARIABLES } from '@/features/message-templates/variables'
import type { ReturnFocusHandlers } from '@/hooks/use-return-focus'
import { useSubmitOnce } from '@/hooks/use-submit-once'
import { cn } from '@/lib/utils'

export type MessageTemplateSheetMode =
  { kind: 'create' } | { kind: 'edit'; template: MessageTemplate }

/** Crear o editar una plantilla de mensaje en un panel lateral (solo Owner y Admin llegan aquí). */
export function MessageTemplateFormSheet({
  organizationId,
  templates,
  mode,
  open,
  onOpenChange,
  returnFocus,
}: {
  organizationId: string
  /** Las plantillas del negocio: para avisar en línea si el nombre ya existe. */
  templates: readonly MessageTemplate[]
  mode: MessageTemplateSheetMode
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Sin SheetTrigger (lo abren "Nueva plantilla" y el lápiz de cada una): al cerrar, el foco vuelve a ese botón. */
  returnFocus: ReturnFocusHandlers
}) {
  const isEdit = mode.kind === 'edit'
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* Ancho completo en el celular (la lista de variables necesita espacio); más ancho que el normal en
          escritorio. Con el mismo prefijo data-[side=right] que la base, para reemplazar sus medidas. */}
      <SheetContent
        className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
        onOpenAutoFocus={returnFocus.onOpenAutoFocus}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      >
        <SheetHeader>
          <SheetTitle>{isEdit ? 'Editar plantilla' : 'Nueva plantilla'}</SheetTitle>
          <SheetDescription>
            {isEdit
              ? 'Los cambios se usan desde el próximo mensaje. Lo que ya se registró no cambia.'
              : 'Escribe el mensaje una vez y úsalo cada vez que le escribas a un cliente.'}
          </SheetDescription>
        </SheetHeader>
        {open && (
          <MessageTemplateForm
            // Un formulario nuevo cada vez que cambia la plantilla.
            key={isEdit ? mode.template.id : 'new'}
            organizationId={organizationId}
            templates={templates}
            mode={mode}
            onDone={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function MessageTemplateForm({
  organizationId,
  templates,
  mode,
  onDone,
}: {
  organizationId: string
  templates: readonly MessageTemplate[]
  mode: MessageTemplateSheetMode
  onDone: () => void
}) {
  const id = useId()
  const create = useCreateMessageTemplate(organizationId)
  const update = useUpdateMessageTemplate(organizationId)
  const once = useSubmitOnce()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<MessageTemplateValues>({
    resolver: zodResolver(messageTemplateSchema),
    defaultValues:
      mode.kind === 'edit'
        ? { name: mode.template.name, body: mode.template.body }
        : { name: '', body: '' },
    mode: 'onTouched',
  })
  const body = useWatch({ control: form.control, name: 'body' })
  const used = body.trim().length
  const isSubmitting = create.isPending || update.isPending

  // El cursor del mensaje: los botones de variables insertan ahí. Hasta que la persona entra al campo, se
  // agregan al final.
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const caretKnown = useRef(false)

  function insertVariable(key: string) {
    const token = `{${key}}`
    const current = form.getValues('body')
    const element = bodyRef.current
    let start = current.length
    let end = current.length
    let prefix = ''
    if (caretKnown.current && element) {
      start = Math.min(element.selectionStart, current.length)
      end = Math.min(Math.max(element.selectionEnd, start), current.length)
    } else if (current !== '' && !/\s$/.test(current)) {
      prefix = ' '
    }
    const next = `${current.slice(0, start)}${prefix}${token}${current.slice(end)}`
    // Se valida al momento (solo el mensaje): una variable conocida no causa errores nuevos, pero si el texto
    // ya era muy largo o tenía un error, el aviso queda al día.
    form.setValue('body', next, { shouldDirty: true, shouldValidate: true })
    const caret = start + prefix.length + token.length
    // Después de que React escriba el texto nuevo: el foco vuelve al mensaje, justo después de la variable.
    requestAnimationFrame(() => {
      const textarea = bodyRef.current
      if (!textarea) return
      textarea.focus()
      textarea.setSelectionRange(caret, caret)
      caretKnown.current = true
    })
  }

  async function submit(values: MessageTemplateValues) {
    setFormError(null)
    const exceptId = mode.kind === 'edit' ? mode.template.id : undefined
    if (isDuplicateTemplateName(values.name, templates, exceptId)) {
      form.setError('name', { message: DUPLICATE_TEMPLATE_NAME }, { shouldFocus: true })
      return
    }
    try {
      if (mode.kind === 'edit') {
        const unchanged = values.name === mode.template.name && values.body === mode.template.body
        if (!unchanged) await update.mutateAsync({ templateId: mode.template.id, values })
      } else {
        await create.mutateAsync(values)
      }
      onDone()
    } catch (error) {
      if (isDuplicateTemplateNameError(error)) {
        form.setError('name', { message: DUPLICATE_TEMPLATE_NAME }, { shouldFocus: true })
      } else {
        setFormError(messageTemplateErrorMessage(error))
      }
    }
  }

  return (
    <form
      noValidate
      className="px-4 pb-4"
      onSubmit={(event) =>
        void form.handleSubmit((values) => once.run(() => submit(values)))(event)
      }
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <TextField
          control={form.control}
          name="name"
          label="Nombre"
          placeholder="Por ejemplo: Confirmar cita"
          description="Así la eliges al escribirle a un cliente. Hasta 60 caracteres."
          autoComplete="off"
          autoFocus
        />
        <Controller
          control={form.control}
          name="body"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={`${id}-body`}>Mensaje</FieldLabel>
              <Textarea
                {...field}
                ref={(element) => {
                  field.ref(element)
                  bodyRef.current = element
                }}
                id={`${id}-body`}
                rows={6}
                className="min-h-32 max-h-80"
                onFocus={() => {
                  caretKnown.current = true
                }}
                aria-invalid={fieldState.invalid}
                aria-describedby={[
                  `${id}-body-description`,
                  `${id}-body-count`,
                  fieldState.invalid ? `${id}-body-error` : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
              <div className="flex items-start justify-between gap-3">
                <FieldDescription id={`${id}-body-description`} className="nth-last-2:mt-0">
                  Escríbelo como se lo mandarías a un cliente. Las palabras entre llaves, como{' '}
                  {'{nombre}'}, se cambian por sus datos.
                </FieldDescription>
                <p
                  id={`${id}-body-count`}
                  data-testid="message-template-body-count"
                  className={cn(
                    'shrink-0 text-sm text-muted-foreground tabular-nums',
                    used > TEMPLATE_BODY_MAX && 'font-medium text-destructive',
                  )}
                >
                  <span className="sr-only">Caracteres: </span>
                  {used}/{TEMPLATE_BODY_MAX}
                </p>
              </div>
              {fieldState.invalid && (
                <FieldError id={`${id}-body-error`} errors={[fieldState.error]} />
              )}
            </Field>
          )}
        />
        <FieldSet className="gap-3">
          <FieldLegend variant="label">Variables</FieldLegend>
          <FieldDescription>
            Toca una para agregarla donde está el cursor. Al escribirle a un cliente se cambia por
            su dato; si falta alguno, CierreFlow te avisa antes de abrir WhatsApp.
          </FieldDescription>
          <ul className="space-y-2.5" aria-label="Variables disponibles">
            {TEMPLATE_VARIABLES.map((variable) => (
              <li key={variable.key} className="flex items-start gap-3">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-34 shrink-0 justify-start font-mono"
                  aria-label={`Insertar {${variable.key}}`}
                  onClick={() => insertVariable(variable.key)}
                >
                  <PlusIcon aria-hidden="true" />
                  {`{${variable.key}}`}
                </Button>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{variable.label}.</span>{' '}
                  {variable.description}
                </p>
              </li>
            ))}
          </ul>
        </FieldSet>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancelar
          </Button>
          <SubmitButton isLoading={isSubmitting} loadingText="Guardando…">
            {mode.kind === 'edit' ? 'Guardar cambios' : 'Crear plantilla'}
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  )
}

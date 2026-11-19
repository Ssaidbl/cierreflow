import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLinkIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { BrandMark } from '@/components/shared/brand'
import { FormAlert } from '@/components/shared/form-alert'
import { LegalLinks } from '@/components/shared/legal-links'
import { PageTitle } from '@/components/shared/page-title'
import { SubmitButton } from '@/components/shared/submit-button'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldContent, FieldError, FieldGroup } from '@/components/ui/field'
import { useAuth } from '@/features/auth/use-auth'
import { useSignOut } from '@/features/auth/use-sign-out'
import { acceptTerms, type TermsStatus } from '@/features/legal/api'
import { TermsDraftNotice } from '@/features/legal/components/legal-layout'
import { formatLegalDate } from '@/features/legal/dates'
import { termsStatusQueryKey } from '@/features/legal/hooks'
import { acceptTermsSchema, type AcceptTermsValues } from '@/features/legal/schemas'
import { TERMS_REVIEWED, TERMS_VERSION, TermsContent } from '@/features/legal/terms-content'
import { toUserMessage } from '@/lib/errors'

const CHECKBOX_ID = 'aceptar-terminos'
const ERROR_ID = `${CHECKBOX_ID}-error`

/** Marco de pantalla completa de la aceptación (solo la marca: todavía no hay negocio ni menú). */
export function TermsGateShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-4 font-semibold sm:px-6">
          <BrandMark className="size-7" />
          CierreFlow
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  )
}

/**
 * La persona todavía no acepta la versión vigente de los Términos y condiciones: el texto completo, la casilla y
 * "Aceptar y continuar". Al aceptar, la base registra quién, qué versión y cuándo (public.accept_terms) y se
 * muestra lo que había pedido abrir.
 */
export function TermsAcceptanceScreen({ status }: { status: TermsStatus }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const signOut = useSignOut()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<AcceptTermsValues>({
    resolver: zodResolver(acceptTermsSchema),
    defaultValues: { accepted: false },
    mode: 'onSubmit',
  })

  const mutation = useMutation({
    mutationFn: () => acceptTerms(TERMS_VERSION),
    onSuccess: async () => {
      // Al volver a leer el estado, la aceptación ya está y se muestra la app.
      await queryClient.invalidateQueries({ queryKey: termsStatusQueryKey(user?.id ?? '') })
      toast.success('Gracias. Ya puedes usar CierreFlow.')
    },
    onError: (error) => setFormError(toUserMessage(error)),
  })

  function onSubmit() {
    setFormError(null)
    mutation.mutate()
  }

  const title = status.previouslyAccepted ? 'Actualizamos los términos' : 'Términos y condiciones'

  return (
    <TermsGateShell>
      <title>{`${title} · CierreFlow`}</title>
      <div className="space-y-3">
        <PageTitle>{title}</PageTitle>
        {status.previouslyAccepted && (
          <p className="text-pretty">
            <strong>Qué cambió:</strong> {status.summary}
          </p>
        )}
        <p className="text-pretty text-muted-foreground">
          Para usar CierreFlow, lee y acepta los Términos y condiciones (versión del{' '}
          {formatLegalDate(TERMS_VERSION)}). Si eres propietario de un negocio, también los aceptas
          en nombre de tu negocio.
        </p>
      </div>

      {!TERMS_REVIEWED && <TermsDraftNotice />}

      <div className="space-y-3">
        {/* Altura limitada para que la casilla y el botón queden cerca; con el teclado se desplaza con las flechas. */}
        <div
          role="region"
          aria-label="Texto de los Términos y condiciones"
          tabIndex={0}
          className="max-h-[50svh] overflow-y-auto rounded-xl border bg-card p-4 sm:p-6"
        >
          <TermsContent idPrefix="aceptar" />
        </div>
        <p className="text-sm">
          <Link
            to="/terminos"
            target="_blank"
            rel="noopener noreferrer"
            className="link inline-flex items-center gap-1"
          >
            Abrir en otra pestaña
            <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
          </Link>
        </p>
      </div>

      <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
        <FieldGroup>
          <FormAlert message={formError} />
          <Controller
            control={form.control}
            name="accepted"
            render={({ field, fieldState }) => (
              <Field orientation="horizontal" data-invalid={fieldState.invalid}>
                <Checkbox
                  ref={field.ref}
                  id={CHECKBOX_ID}
                  name={field.name}
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  onBlur={field.onBlur}
                  aria-invalid={fieldState.invalid}
                  aria-describedby={fieldState.invalid ? ERROR_ID : undefined}
                  className="mt-0.5"
                />
                <FieldContent>
                  <label htmlFor={CHECKBOX_ID} className="text-sm leading-snug">
                    Leí y acepto los Términos y condiciones y el{' '}
                    <Link
                      to="/privacidad"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="link"
                    >
                      Aviso de privacidad
                    </Link>
                  </label>
                  {fieldState.invalid && <FieldError id={ERROR_ID} errors={[fieldState.error]} />}
                </FieldContent>
              </Field>
            )}
          />
          <div className="flex flex-col gap-3 sm:flex-row">
            <SubmitButton isLoading={mutation.isPending} loadingText="Guardando…">
              Aceptar y continuar
            </SubmitButton>
            <Button type="button" variant="outline" onClick={() => void signOut()}>
              Cerrar sesión
            </Button>
          </div>
        </FieldGroup>
      </form>

      <LegalLinks newTab className="justify-start" />
    </TermsGateShell>
  )
}

import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { FieldGroup } from '@/components/ui/field'
import { AuthCard } from '@/features/auth/components/auth-card'
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas'
import { toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

/** Se llega desde el enlace de recuperación (ya con sesión, ver /auth/confirmar). */
export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
    mode: 'onTouched',
  })

  async function onSubmit(values: ResetPasswordValues) {
    setFormError(null)
    const { error } = await supabase.auth.updateUser({ password: values.password })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    toast.success('Listo, tu contraseña se actualizó.')
    void navigate('/app', { replace: true })
  }

  return (
    <AuthCard title="Elige una contraseña nueva">
      <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
        <FieldGroup>
          <FormAlert message={formError} />
          <TextField
            control={form.control}
            name="password"
            label="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            description="Al menos 8 caracteres, con letras y números."
            autoFocus
          />
          <TextField
            control={form.control}
            name="confirmPassword"
            label="Confirma la contraseña nueva"
            type="password"
            autoComplete="new-password"
          />
          <SubmitButton
            isLoading={form.formState.isSubmitting}
            loadingText="Guardando…"
            className="w-full"
          >
            Guardar contraseña
          </SubmitButton>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}

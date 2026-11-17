import { z } from 'zod'

// Supabase Auth usa bcrypt, que solo considera los primeros 72 bytes.
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 72

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, { error: 'Escribe tu correo.' })
  .max(254, { error: 'El correo es demasiado largo.' })
  .pipe(z.email({ error: 'Escribe un correo válido, por ejemplo nombre@negocio.com.' }))

// Igual que `password_requirements = "letters_digits"` en supabase/config.toml:
// al menos una letra (a–z, A–Z) y al menos un número.
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, { error: `Usa al menos ${PASSWORD_MIN_LENGTH} caracteres.` })
  .max(PASSWORD_MAX_LENGTH, { error: `Usa como máximo ${PASSWORD_MAX_LENGTH} caracteres.` })
  .regex(/[A-Za-z]/, { error: 'Incluye al menos una letra.' })
  .regex(/[0-9]/, { error: 'Incluye al menos un número.' })

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, { error: 'Escribe tu nombre.' })
  .max(120, { error: 'El nombre puede tener hasta 120 caracteres.' })

const passwordsMatch = (data: { password: string; confirmPassword: string }) =>
  data.password === data.confirmPassword
const mismatch = { path: ['confirmPassword'], error: 'Las contraseñas no coinciden.' }

export const signUpSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, { error: 'Confirma tu contraseña.' }),
  })
  .refine(passwordsMatch, mismatch)

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { error: 'Escribe tu contraseña.' }),
})

export const forgotPasswordSchema = z.object({
  email: emailSchema,
})

export const resetPasswordSchema = z
  .object({
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, { error: 'Confirma tu contraseña.' }),
  })
  .refine(passwordsMatch, mismatch)

export type SignUpValues = z.infer<typeof signUpSchema>
export type SignInValues = z.infer<typeof signInSchema>
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>

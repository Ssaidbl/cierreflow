import { z } from 'zod'

import { fullNameSchema } from '@/features/auth/schemas'

export const profileSchema = z.object({
  fullName: fullNameSchema,
})

export type ProfileValues = z.infer<typeof profileSchema>

/** Código de 6 dígitos que Supabase envía por correo para confirmar un cambio de contraseña. */
export const verificationCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, { error: 'Escribe el código de 6 dígitos que te enviamos.' }),
})

export type VerificationCodeValues = z.infer<typeof verificationCodeSchema>

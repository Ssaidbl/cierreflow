import { z } from 'zod'

import { emailSchema } from '@/features/auth/schemas'

// Coincide con create_invitation: correo en minúsculas y sin espacios; rol admin o member (nunca owner).
export const invitationSchema = z.object({
  email: emailSchema,
  role: z.enum(['admin', 'member'], { error: 'Elige un rol.' }),
})

export type InvitationValues = z.infer<typeof invitationSchema>
export type InvitationFormValues = z.input<typeof invitationSchema>

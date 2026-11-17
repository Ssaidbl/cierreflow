import { z } from 'zod'

import { fullNameSchema } from '@/features/auth/schemas'

export const profileSchema = z.object({
  fullName: fullNameSchema,
})

export type ProfileValues = z.infer<typeof profileSchema>

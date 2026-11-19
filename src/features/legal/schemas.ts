import { z } from 'zod'

/** Pantalla de aceptación de los Términos y condiciones: la casilla es obligatoria. */
export const acceptTermsSchema = z.object({
  accepted: z.boolean().refine((value) => value, { error: 'Marca la casilla para continuar.' }),
})

export type AcceptTermsValues = z.infer<typeof acceptTermsSchema>

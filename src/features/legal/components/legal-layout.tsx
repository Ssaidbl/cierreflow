import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { CIERREFLOW_CONTACT_EMAIL, CIERREFLOW_CONTACT_URL } from '@/lib/contact'

/** Correo de contacto de CierreFlow (src/lib/contact.ts) como enlace. */
export function ContactEmailLink() {
  return (
    <a href={CIERREFLOW_CONTACT_URL} className="link">
      {CIERREFLOW_CONTACT_EMAIL}
    </a>
  )
}

/** Páginas públicas de textos legales (/terminos y /privacidad): marca, "Iniciar sesión" y el contenido. */
export function LegalPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 rounded-md font-semibold">
            <BrandMark className="size-7" />
            CierreFlow
          </Link>
          <Link to="/login" className="link text-sm">
            Iniciar sesión
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-10 px-4 py-10 sm:px-6">{children}</main>
    </div>
  )
}

/** Franja amarilla "Borrador pendiente de revisión legal" (mientras un abogado no revise el texto). */
export function DraftNotice({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Alert data-testid={testId} className="border-warning/40 bg-warning-soft">
      <TriangleAlertIcon aria-hidden="true" className="text-warning" />
      <AlertTitle className="text-warning">Borrador pendiente de revisión legal</AlertTitle>
      <AlertDescription className="text-foreground">{children}</AlertDescription>
    </Alert>
  )
}

/** Franja de borrador de los Términos y condiciones (/terminos y la pantalla de aceptación). */
export function TermsDraftNotice() {
  return (
    <DraftNotice testId="terms-draft">
      Estos términos son un borrador que todavía no revisa un abogado. Describen cómo funciona
      CierreFlow hoy, pero su redacción puede cambiar. Si tienes dudas, escríbenos a{' '}
      <ContactEmailLink />.
    </DraftNotice>
  )
}

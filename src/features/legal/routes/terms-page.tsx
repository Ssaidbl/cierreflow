import { PageTitle } from '@/components/shared/page-title'
import { LegalPageShell, TermsDraftNotice } from '@/features/legal/components/legal-layout'
import { formatLegalDate } from '@/features/legal/dates'
import { TERMS_REVIEWED, TERMS_VERSION, TermsContent } from '@/features/legal/terms-content'

/** /terminos: Términos y condiciones, públicos (con o sin sesión). BORRADOR hasta la revisión legal. */
export function TermsPage() {
  return (
    <LegalPageShell>
      <title>Términos y condiciones · CierreFlow</title>
      <div className="space-y-3">
        <PageTitle>Términos y condiciones</PageTitle>
        <p className="text-sm text-muted-foreground">
          Versión del <time dateTime={TERMS_VERSION}>{formatLegalDate(TERMS_VERSION)}</time>
        </p>
      </div>

      {!TERMS_REVIEWED && <TermsDraftNotice />}

      <TermsContent />
    </LegalPageShell>
  )
}

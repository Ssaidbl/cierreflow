import { PageTitle } from '@/components/shared/page-title'
import { LegalPageShell, TermsDraftNotice } from '@/features/legal/components/legal-layout'
import { describeTermsVersion, parseTermsVersion } from '@/features/legal/dates'
import { TERMS_REVIEWED, TERMS_VERSION, TermsContent } from '@/features/legal/terms-content'

/** /terminos: Términos y condiciones, públicos (con o sin sesión). BORRADOR hasta la revisión legal. */
export function TermsPage() {
  return (
    <LegalPageShell>
      <title>Términos y condiciones · CierreFlow</title>
      <div className="space-y-3">
        <PageTitle>Términos y condiciones</PageTitle>
        <p className="text-sm text-muted-foreground">
          <time dateTime={parseTermsVersion(TERMS_VERSION).day}>
            {/* "Versión 2 del 19 de noviembre de 2026" */}
            {describeTermsVersion(TERMS_VERSION).replace(/^v/, 'V')}
          </time>
        </p>
      </div>

      {!TERMS_REVIEWED && <TermsDraftNotice />}

      <TermsContent />
    </LegalPageShell>
  )
}

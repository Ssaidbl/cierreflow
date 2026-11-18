import { BellRingIcon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useMatch, useNavigate } from 'react-router'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'
import {
  describeFollowUps,
  FOLLOW_UP_CHANNELS,
  followUpsTitle,
  type FollowUpSummary,
} from '@/features/follow-ups/channels'
import { useFollowUpSummary, useRefreshFollowUpsOnWrites } from '@/features/follow-ups/hooks'
import { useIsMobile } from '@/hooks/use-mobile'
import { readSession, writeSession } from '@/lib/storage'

/**
 * Aviso de pendientes al entrar a un negocio: una vez por pestaña, persona y negocio (sessionStorage).
 * - No avisa en el Inicio (ya tiene el recuadro de pendientes) ni en "Seguimientos pendientes" (ya está la
 *   lista): entrar ahí cuenta como avisado.
 * - Escritorio: aviso flotante abajo a la derecha. Celular: recuadro dentro de la página, arriba del
 *   contenido (lo empuja, nunca lo tapa), que se cierra con un botón.
 *
 * Se coloca en el flujo de la página, arriba del contenido de cada pantalla.
 */
export function FollowUpNotifier({ organizationId }: { organizationId: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const onHome = useMatch({ path: '/app/:orgId', end: true }) !== null
  const onFollowUps = useMatch({ path: '/app/:orgId/seguimientos', end: true }) !== null
  const summary = useFollowUpSummary(organizationId)
  useRefreshFollowUpsOnWrites(organizationId)
  const [inlineSummary, setInlineSummary] = useState<FollowUpSummary | null>(null)
  const userId = user?.id
  const followUpsPath = `/app/${organizationId}/seguimientos`

  useEffect(() => {
    if (!summary.data || !userId) return
    const key = `cierreflow.followUpsNotified.${userId}.${organizationId}`
    if (readSession(key)) return
    writeSession(key, new Date().toISOString())
    if (onHome || onFollowUps) return
    for (const channel of FOLLOW_UP_CHANNELS) {
      channel.notify(summary.data, {
        open: () => void navigate(followUpsPath),
        inline: isMobile,
        showInline: setInlineSummary,
      })
    }
  }, [summary.data, userId, organizationId, onHome, onFollowUps, isMobile, navigate, followUpsPath])

  if (!inlineSummary || onHome || onFollowUps) return null
  return (
    <Alert className="mb-6" data-testid="follow-ups-inline-notice">
      <BellRingIcon aria-hidden="true" />
      <AlertTitle>{followUpsTitle(inlineSummary)}</AlertTitle>
      <AlertDescription>
        <p>{describeFollowUps(inlineSummary)}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" asChild>
            <Link to={followUpsPath} onClick={() => setInlineSummary(null)}>
              Ver pendientes
            </Link>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setInlineSummary(null)}>
            <XIcon aria-hidden="true" />
            Cerrar aviso
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

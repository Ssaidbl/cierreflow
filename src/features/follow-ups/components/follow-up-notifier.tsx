import { useEffect } from 'react'
import { useMatch, useNavigate } from 'react-router'

import { useAuth } from '@/features/auth/use-auth'
import { FOLLOW_UP_CHANNELS } from '@/features/follow-ups/channels'
import { useFollowUpSummary, useRefreshFollowUpsOnWrites } from '@/features/follow-ups/hooks'
import { readSession, writeSession } from '@/lib/storage'

/**
 * Aviso de pendientes al entrar a un negocio: una vez por pestaña, persona y negocio (sessionStorage). No avisa
 * si se entra directo a "Seguimientos pendientes", porque ya está viendo la lista.
 */
export function FollowUpNotifier({ organizationId }: { organizationId: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const onFollowUps = useMatch({ path: '/app/:orgId/seguimientos', end: true }) !== null
  const summary = useFollowUpSummary(organizationId)
  useRefreshFollowUpsOnWrites(organizationId)
  const userId = user?.id

  useEffect(() => {
    if (!summary.data || !userId) return
    const key = `cierreflow.followUpsNotified.${userId}.${organizationId}`
    if (readSession(key)) return
    writeSession(key, new Date().toISOString())
    if (onFollowUps) return
    for (const channel of FOLLOW_UP_CHANNELS) {
      channel.notify(summary.data, {
        open: () => void navigate(`/app/${organizationId}/seguimientos`),
      })
    }
  }, [summary.data, userId, organizationId, onFollowUps, navigate])

  return null
}

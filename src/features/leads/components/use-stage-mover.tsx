import { useState } from 'react'

import type { Lead, Stage } from '@/features/leads/api'
import { LostReasonDialog } from '@/features/leads/components/lost-reason-dialog'
import { useMoveLead } from '@/features/leads/mutations'

type PendingLostMove = { lead: Lead; stage: Stage }

/** Pasar a una etapa "perdida" pide el motivo (opcional); el resto se mueve de inmediato. */
export function useStageMover(organizationId: string) {
  const move = useMoveLead(organizationId)
  const [pendingLost, setPendingLost] = useState<PendingLostMove | null>(null)

  function requestMove(lead: Lead, stage: Stage) {
    if (stage.id === lead.stage_id) return
    if (stage.stage_type === 'lost') setPendingLost({ lead, stage })
    else move.mutate({ lead, stage })
  }

  const dialog = (
    <LostReasonDialog
      open={pendingLost !== null}
      leadTitle={pendingLost?.lead.title ?? ''}
      stageName={pendingLost?.stage.name ?? ''}
      onCancel={() => setPendingLost(null)}
      onConfirm={(lostReason) => {
        if (pendingLost) move.mutate({ ...pendingLost, lostReason })
        setPendingLost(null)
      }}
    />
  )

  return { requestMove, dialog, isPending: move.isPending }
}

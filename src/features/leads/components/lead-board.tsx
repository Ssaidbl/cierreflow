import { GripVerticalIcon, MessageCircleIcon } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lead, Stage } from '@/features/leads/api'
import { BOARD_CLOSED_DAYS } from '@/features/leads/catalogs'
import { FollowUpInfo } from '@/features/leads/components/lead-badges'
import { compareByFollowUp } from '@/features/leads/rules'
import { memberLabel, type TeamMember } from '@/features/organizations/team'
import { AddPhoneLink } from '@/features/whatsapp/components/add-phone-link'
import { isWhatsAppReady } from '@/features/whatsapp/link'
import { useIsMobile } from '@/hooks/use-mobile'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

type KeyboardMove = { leadId: string; targetIndex: number }

// Tipo propio en el dataTransfer: así una columna reconoce que se arrastra una tarjeta (y no un archivo o un
// texto) desde el primer dragover, sin depender del render de React.
const DRAG_TYPE = 'application/x-cierreflow-lead'
type FocusRequest = { leadId: string; stageId: string }

const KEYBOARD_INSTRUCTIONS =
  'Presiona Espacio para tomar la tarjeta. Con las flechas izquierda y derecha eliges la etapa; con Espacio la sueltas y con Escape cancelas.'

function LeadCard({
  lead,
  stages,
  team,
  now,
  isMobile,
  isDragging,
  isPicked,
  shouldFocus,
  instructionsId,
  onDragStart,
  onDragEnd,
  onHandleKeyDown,
  onHandleBlur,
  onFocused,
  onSelectStage,
  onWhatsApp,
}: {
  lead: Lead
  stages: Stage[]
  team: TeamMember[] | undefined
  now: Date
  isMobile: boolean
  isDragging: boolean
  isPicked: boolean
  shouldFocus: boolean
  instructionsId: string
  onDragStart: (event: DragEvent<HTMLLIElement>) => void
  onDragEnd: () => void
  onHandleKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
  onHandleBlur: () => void
  onFocused: () => void
  onSelectStage: (stage: Stage) => void
  /** "Enviar WhatsApp" al contacto; sin teléfono válido, en su lugar el enlace para agregarlo. Sin él, nada. */
  onWhatsApp?: () => void
}) {
  const handleRef = useRef<HTMLButtonElement>(null)
  // Presionar el botón de WhatsApp y mover un poco el mouse no debe arrastrar la tarjeta.
  const pressedAction = useRef(false)
  const selectId = useId()
  const owner = memberLabel(team, lead.owner_id)
  const contactLabel = lead.contact_name ?? lead.contact_first_name ?? 'el contacto'

  // Al soltar con el teclado la tarjeta cambia de columna (se vuelve a montar): el foco la sigue.
  useEffect(() => {
    if (!shouldFocus) return
    handleRef.current?.focus()
    onFocused()
  }, [shouldFocus, onFocused])

  return (
    <li
      draggable={!isMobile}
      onPointerDownCapture={() => {
        pressedAction.current = false
      }}
      onDragStart={(event) => {
        if (pressedAction.current) {
          event.preventDefault()
          return
        }
        onDragStart(event)
      }}
      onDragEnd={onDragEnd}
      data-lead-id={lead.id}
      className={cn(
        'space-y-2 rounded-lg border bg-card p-3 text-card-foreground shadow-card transition-shadow',
        !isMobile && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-50',
        isPicked && 'shadow-raised ring-2 ring-ring',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <Link
            to={`/app/${lead.organization_id}/oportunidades/${lead.id}`}
            draggable={false}
            className="font-medium break-words underline-offset-4 hover:text-sky-ink hover:underline focus-visible:underline"
          >
            {lead.title}
          </Link>
          <p className="truncate text-sm text-muted-foreground">
            {lead.contact_name ?? 'Contacto no disponible'}
            {lead.contact_company && ` · ${lead.contact_company}`}
          </p>
        </div>
        {onWhatsApp && lead.deleted_at === null && !isWhatsAppReady(lead.contact_phone) && (
          <AddPhoneLink
            organizationId={lead.organization_id}
            contactId={lead.contact_id}
            contactName={lead.contact_name ?? lead.contact_first_name}
            onPointerDown={() => {
              pressedAction.current = true
            }}
          />
        )}
        {onWhatsApp && lead.deleted_at === null && isWhatsAppReady(lead.contact_phone) && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            draggable={false}
            className="shrink-0 text-muted-foreground"
            aria-label={`Enviar WhatsApp a ${contactLabel}`}
            title="Enviar WhatsApp"
            onPointerDown={() => {
              pressedAction.current = true
            }}
            onClick={onWhatsApp}
          >
            <MessageCircleIcon aria-hidden="true" />
          </Button>
        )}
        {!isMobile && (
          <Button
            ref={handleRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 cursor-grab text-muted-foreground"
            aria-label={`Mover "${lead.title}" de ${lead.contact_name ?? 'contacto'}`}
            aria-describedby={instructionsId}
            aria-pressed={isPicked}
            onKeyDown={onHandleKeyDown}
            onBlur={onHandleBlur}
          >
            <GripVerticalIcon aria-hidden="true" />
          </Button>
        )}
      </div>
      <p className="numeric text-sm font-semibold">{formatCurrency(lead.value)}</p>
      <div className="text-xs">
        <FollowUpInfo lead={lead} now={now} />
      </div>
      {owner && <p className="truncate text-xs text-muted-foreground">{owner}</p>}
      {isMobile && (
        <div className="grid gap-1 pt-1">
          <Label htmlFor={selectId} className="text-xs text-muted-foreground">
            Mover a…
          </Label>
          <Select
            value={lead.stage_id}
            onValueChange={(stageId) => {
              const stage = stages.find((item) => item.id === stageId)
              if (stage && stage.id !== lead.stage_id) onSelectStage(stage)
            }}
          >
            <SelectTrigger
              id={selectId}
              size="sm"
              className="w-full"
              aria-label={`Mover "${lead.title}" a otra etapa`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {stages.map((stage) => (
                <SelectItem key={stage.id} value={stage.id}>
                  {stage.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </li>
  )
}

/**
 * ¿Hay más columnas fuera de la vista, a la izquierda o a la derecha? Se mide al desplazarse y al cambiar de
 * tamaño el tablero o su contenido.
 */
function useScrollEdges(ref: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ left: false, right: false })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const left = element.scrollLeft > 1
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1
      setEdges((current) =>
        current.left === left && current.right === right ? current : { left, right },
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    element.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', measure)
    }
  }, [ref])
  return edges
}

/**
 * Tablero Kanban. Sin orden manual: cada columna se ordena por próximo seguimiento (vencidas primero).
 * - Mouse: arrastrar y soltar (HTML5).
 * - Teclado: el botón de cada tarjeta la toma con Espacio, las flechas eligen la etapa y Espacio la suelta.
 * - Celular: en lugar de arrastrar, un selector "Mover a…" en cada tarjeta.
 */
export function LeadBoard({
  stages,
  leads,
  team,
  onMove,
  onWhatsApp,
}: {
  stages: Stage[]
  leads: Lead[]
  team: TeamMember[] | undefined
  onMove: (lead: Lead, stage: Stage) => void
  /** Abre "Enviar WhatsApp" para el contacto de la tarjeta (si no tiene un teléfono válido, hay un enlace para
   * agregarlo). */
  onWhatsApp?: (lead: Lead) => void
}) {
  const isMobile = useIsMobile()
  const instructionsId = useId()
  const [now] = useState(() => new Date())
  const [dragLeadId, setDragLeadId] = useState<string | null>(null)
  const [overStageId, setOverStageId] = useState<string | null>(null)
  const [keyboardMove, setKeyboardMove] = useState<KeyboardMove | null>(null)
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const columnRefs = useRef(new Map<string, HTMLElement>())
  const scrollerRef = useRef<HTMLDivElement>(null)
  const edges = useScrollEdges(scrollerRef)

  const clearFocusRequest = useCallback(() => setFocusRequest(null), [])

  const byStage = new Map<string, Lead[]>(stages.map((stage) => [stage.id, []]))
  for (const lead of leads) byStage.get(lead.stage_id)?.push(lead)
  for (const list of byStage.values()) list.sort(compareByFollowUp)

  const targetStageId =
    keyboardMove !== null ? stages[keyboardMove.targetIndex]?.id : (overStageId ?? undefined)

  function resetDrag() {
    setDragLeadId(null)
    setOverStageId(null)
  }

  function drop(lead: Lead, stage: Stage) {
    if (stage.id !== lead.stage_id) onMove(lead, stage)
  }

  function handleDrop(event: DragEvent<HTMLElement>, stage: Stage) {
    event.preventDefault()
    const leadId = event.dataTransfer.getData(DRAG_TYPE) || dragLeadId
    resetDrag()
    const lead = leads.find((item) => item.id === leadId)
    if (lead) drop(lead, stage)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, lead: Lead) {
    const currentIndex = stages.findIndex((stage) => stage.id === lead.stage_id)
    const isMoving = keyboardMove?.leadId === lead.id
    const isAction = event.key === ' ' || event.key === 'Enter'

    if (!isMoving) {
      if (!isAction) return
      event.preventDefault()
      setKeyboardMove({ leadId: lead.id, targetIndex: currentIndex })
      setAnnouncement(
        `Tomaste "${lead.title}". Está en ${stages[currentIndex]?.name ?? 'su etapa'}. Usa las flechas izquierda y derecha para elegir la etapa y presiona Espacio para soltarla, o Escape para cancelar.`,
      )
      return
    }

    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      const next = Math.min(stages.length - 1, Math.max(0, keyboardMove.targetIndex + step))
      const stage = stages[next]
      if (!stage) return
      setKeyboardMove({ leadId: lead.id, targetIndex: next })
      columnRefs.current
        .get(stage.id)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      setAnnouncement(`${stage.name}, etapa ${next + 1} de ${stages.length}.`)
    } else if (isAction) {
      event.preventDefault()
      const stage = stages[keyboardMove.targetIndex]
      setKeyboardMove(null)
      if (!stage || stage.id === lead.stage_id) {
        setAnnouncement(`"${lead.title}" se quedó en ${stages[currentIndex]?.name ?? 'su etapa'}.`)
        return
      }
      setAnnouncement(`Soltaste "${lead.title}" en ${stage.name}.`)
      setFocusRequest({ leadId: lead.id, stageId: stage.id })
      drop(lead, stage)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setKeyboardMove(null)
      setAnnouncement(
        `Cancelaste el movimiento. "${lead.title}" sigue en ${stages[currentIndex]?.name ?? 'su etapa'}.`,
      )
    }
  }

  return (
    <div className="space-y-2">
      <p id={instructionsId} className="sr-only">
        {KEYBOARD_INSTRUCTIONS}
      </p>
      <p aria-live="assertive" className="sr-only">
        {announcement}
      </p>
      <div className="relative">
        <div
          ref={scrollerRef}
          role="region"
          aria-label="Tablero de oportunidades"
          className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0"
        >
          <ol className="flex snap-x snap-mandatory gap-4 sm:snap-none lg:gap-3">
            {stages.map((stage) => {
              const stageLeads = byStage.get(stage.id) ?? []
              const total = stageLeads.reduce((sum, lead) => sum + lead.value, 0)
              const isTarget = targetStageId === stage.id
              const headingId = `${instructionsId}-${stage.id}`
              return (
                <li key={stage.id} className="w-72 shrink-0 snap-start lg:w-56">
                  <section
                    ref={(node) => {
                      if (node) columnRefs.current.set(stage.id, node)
                      else columnRefs.current.delete(stage.id)
                    }}
                    aria-labelledby={headingId}
                    data-stage-id={stage.id}
                    data-drop-target={isTarget || undefined}
                    onDragOver={(event) => {
                      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      if (overStageId !== stage.id) setOverStageId(stage.id)
                    }}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setOverStageId((current) => (current === stage.id ? null : current))
                      }
                    }}
                    onDrop={(event) => handleDrop(event, stage)}
                    className={cn(
                      'relative flex h-full flex-col rounded-xl border bg-muted/50 transition-colors',
                      isTarget && 'border-sky bg-sky-soft/70 ring-2 ring-sky/40',
                    )}
                  >
                    <header className="space-y-1 border-b px-3 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 id={headingId} className="truncate text-sm font-semibold">
                          {stage.name}
                        </h2>
                        <Badge variant="secondary">
                          {stageLeads.length}
                          <span className="sr-only"> oportunidades</span>
                        </Badge>
                      </div>
                      <p className="numeric text-xs text-muted-foreground">
                        {formatCurrency(total)}
                        {stage.stage_type !== 'open' && ` · últimos ${BOARD_CLOSED_DAYS} días`}
                      </p>
                    </header>
                    {stageLeads.length === 0 ? (
                      <p className="m-3 rounded-lg border border-dashed bg-card/50 p-4 text-center text-sm text-muted-foreground">
                        {isTarget ? 'Suelta aquí' : 'Sin oportunidades'}
                      </p>
                    ) : (
                      <ol
                        aria-label={`Oportunidades en ${stage.name}`}
                        className="flex flex-col gap-3 p-3"
                      >
                        {stageLeads.map((lead) => (
                          <LeadCard
                            key={lead.id}
                            lead={lead}
                            stages={stages}
                            team={team}
                            now={now}
                            isMobile={isMobile}
                            isDragging={dragLeadId === lead.id}
                            isPicked={keyboardMove?.leadId === lead.id}
                            shouldFocus={
                              focusRequest?.leadId === lead.id && focusRequest.stageId === stage.id
                            }
                            instructionsId={instructionsId}
                            onDragStart={(event) => {
                              event.dataTransfer.setData(DRAG_TYPE, lead.id)
                              event.dataTransfer.setData('text/plain', lead.title)
                              event.dataTransfer.effectAllowed = 'move'
                              setKeyboardMove(null)
                              setDragLeadId(lead.id)
                            }}
                            onDragEnd={resetDrag}
                            onHandleKeyDown={(event) => handleKeyDown(event, lead)}
                            onHandleBlur={() => {
                              if (keyboardMove?.leadId === lead.id) setKeyboardMove(null)
                            }}
                            onFocused={clearFocusRequest}
                            onSelectStage={(next) => drop(lead, next)}
                            onWhatsApp={onWhatsApp ? () => onWhatsApp(lead) : undefined}
                          />
                        ))}
                      </ol>
                    )}
                  </section>
                </li>
              )
            })}
          </ol>
        </div>
        {/* Pista de que hay más columnas: degradado del color del fondo en el borde (decorativo). */}
        <div
          aria-hidden="true"
          data-testid="board-more-left"
          data-visible={edges.left}
          className={cn(
            'pointer-events-none absolute inset-y-0 -left-4 w-10 bg-linear-to-r from-background to-transparent transition-opacity sm:left-0',
            edges.left ? 'opacity-100' : 'opacity-0',
          )}
        />
        <div
          aria-hidden="true"
          data-testid="board-more-right"
          data-visible={edges.right}
          className={cn(
            'pointer-events-none absolute inset-y-0 -right-4 w-16 bg-linear-to-l from-background via-background/70 to-transparent transition-opacity sm:right-0',
            edges.right ? 'opacity-100' : 'opacity-0',
          )}
        />
      </div>
    </div>
  )
}

export function LeadBoardSkeleton() {
  return (
    <div className="flex gap-4 overflow-hidden" aria-busy="true" aria-label="Cargando el tablero">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="w-72 shrink-0 space-y-3 rounded-xl border bg-muted/50 p-3 lg:w-56"
        >
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ))}
    </div>
  )
}

import {
  BellRingIcon,
  BriefcaseIcon,
  CalendarClockIcon,
  CalendarPlusIcon,
  ListPlusIcon,
  MessageCircleIcon,
  PartyPopperIcon,
  UserIcon,
} from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { formatCount, formatCurrency } from '@/lib/format'
import { PageTitle } from '@/components/shared/page-title'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/features/auth/use-auth'
import { describeFollowUps } from '@/features/follow-ups/channels'
import { useOverdueTasks, usePendingLeads } from '@/features/follow-ups/hooks'
import type { Lead } from '@/features/leads/api'
import { FollowUpInfo, StageBadge } from '@/features/leads/components/lead-badges'
import { usePipeline } from '@/features/leads/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { memberLabel, useTeamMembers } from '@/features/organizations/team'
import { TaskItem, TaskListSkeleton } from '@/features/tasks/components/task-item'
import { useTaskSheet } from '@/features/tasks/components/use-task-sheet'
import { AddPhoneLink } from '@/features/whatsapp/components/add-phone-link'
import { useWhatsAppComposer } from '@/features/whatsapp/components/use-whatsapp-composer'
import { isWhatsAppReady } from '@/features/whatsapp/link'

const ALL = 'todos'
const NONE = 'ninguno'
const count = new Intl.NumberFormat('es-MX')

/**
 * Seguimientos pendientes: las tareas vencidas y las oportunidades activas con el próximo seguimiento vencido
 * o sin fecha (CLAUDE.md, "Definiciones de negocio"). La pantalla para no perder ventas.
 */
export function FollowUpsPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const userId = user?.id ?? null
  const team = useTeamMembers(organization.id)
  const pipeline = usePipeline(organization.id)
  const sheet = useTaskSheet(organization.id)
  const whatsApp = useWhatsAppComposer(organization.id)
  const filterId = useId()
  const [params, setParams] = useSearchParams()
  const [now] = useState(() => new Date())

  const responsible = params.get('responsable')
  const filter = responsible === NONE ? 'none' : responsible || undefined
  const tasks = useOverdueTasks(organization.id, now, filter)
  const leads = usePendingLeads(organization.id, now, filter)

  const base = `/app/${organization.id}`
  const stageOf = (lead: Lead) => pipeline.data?.stages.find((stage) => stage.id === lead.stage_id)
  const isPending = tasks.isPending || leads.isPending
  const error = tasks.error ?? leads.error
  const total = (tasks.data?.total ?? 0) + (leads.data?.total ?? 0)

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <title>{`Seguimientos pendientes · ${organization.name} · CierreFlow`}</title>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <PageTitle
            detail={tasks.data && leads.data ? `${formatCount(total)} por atender` : undefined}
          >
            Seguimientos pendientes
          </PageTitle>
          <p className="text-muted-foreground">
            Lo que ya debió atenderse: tareas vencidas y oportunidades sin un próximo seguimiento al
            día. Atiéndelas para no perder ventas.
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={filterId} className="text-xs text-muted-foreground">
            Responsable
          </Label>
          <Select
            value={responsible ?? ALL}
            onValueChange={(value) =>
              setParams(
                (current) => {
                  const next = new URLSearchParams(current)
                  if (value === ALL) next.delete('responsable')
                  else next.set('responsable', value)
                  return next
                },
                { replace: true },
              )
            }
          >
            <SelectTrigger id={filterId} className="w-full sm:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todo el equipo</SelectItem>
              {(team.data ?? []).map((member) => (
                <SelectItem key={member.userId} value={member.userId}>
                  {member.userId === userId
                    ? `${member.fullName ?? member.email} (tú)`
                    : (member.fullName ?? member.email)}
                </SelectItem>
              ))}
              <SelectItem value={NONE}>Sin responsable</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {error ? (
        <ErrorState
          error={error}
          onRetry={() => {
            void tasks.refetch()
            void leads.refetch()
          }}
        />
      ) : isPending ? (
        <div className="grid gap-6">
          <Card>
            <CardContent>
              <TaskListSkeleton rows={3} label="Cargando tareas vencidas" />
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <TaskListSkeleton rows={3} label="Cargando oportunidades pendientes" />
            </CardContent>
          </Card>
        </div>
      ) : total === 0 ? (
        <EmptyState
          icon={PartyPopperIcon}
          title={filter ? 'Nada pendiente con este filtro' : 'Todo al día'}
          description={
            filter
              ? 'Prueba con otra persona o con "Todo el equipo".'
              : 'No hay tareas vencidas ni oportunidades sin seguimiento. Cuando algo se atrase, aparecerá aquí.'
          }
        />
      ) : (
        <>
          <p className="text-sm font-medium" aria-live="polite">
            {describeFollowUps({
              overdueTasks: tasks.data?.total ?? 0,
              pendingLeads: leads.data?.total ?? 0,
            })}
          </p>

          <section aria-labelledby="follow-ups-tasks">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  <h2 id="follow-ups-tasks" className="flex items-center gap-2">
                    <CalendarClockIcon
                      className="size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    Tareas vencidas ({count.format(tasks.data?.total ?? 0)})
                  </h2>
                </CardTitle>
                <CardDescription>Las más atrasadas primero.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {tasks.data && tasks.data.tasks.length > 0 ? (
                  <ul
                    // Enfocable solo desde el código: ahí vuelve el foco al cerrar el panel de tareas si el botón
                    // que lo abrió ya no está.
                    tabIndex={-1}
                    className="divide-y outline-none"
                    aria-label="Tareas vencidas"
                  >
                    {tasks.data.tasks.map((task) => {
                      const contactId = task.related_contact_id
                      return (
                        <TaskItem
                          key={task.id}
                          task={task}
                          now={now}
                          team={team.data}
                          userId={userId}
                          onEdit={sheet.openEdit}
                          actions={
                            contactId &&
                            (isWhatsAppReady(task.contact_phone) ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Enviar WhatsApp a ${task.contact_name ?? task.contact_first_name ?? 'el contacto'}`}
                                title="Enviar WhatsApp"
                                onClick={() => whatsApp.open({ contactId, leadId: task.lead_id })}
                              >
                                <MessageCircleIcon aria-hidden="true" />
                              </Button>
                            ) : (
                              <AddPhoneLink
                                organizationId={organization.id}
                                contactId={contactId}
                                contactName={task.contact_name ?? task.contact_first_name}
                              />
                            ))
                          }
                        />
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No hay tareas vencidas.</p>
                )}
                {tasks.data && tasks.data.total > tasks.data.tasks.length && (
                  <Button variant="link" size="sm" className="px-0" asChild>
                    <Link to={`${base}/tareas?vista=vencidas`}>
                      Ver las {count.format(tasks.data.total)} tareas vencidas
                    </Link>
                  </Button>
                )}
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="follow-ups-leads">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  <h2 id="follow-ups-leads" className="flex items-center gap-2">
                    <BellRingIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                    Oportunidades sin seguimiento al día ({count.format(leads.data?.total ?? 0)})
                  </h2>
                </CardTitle>
                <CardDescription>
                  Activas con el próximo seguimiento vencido (las más atrasadas primero) o sin fecha
                  (al final).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {leads.data && leads.data.leads.length > 0 ? (
                  <ul
                    tabIndex={-1}
                    className="divide-y outline-none"
                    aria-label="Oportunidades pendientes"
                  >
                    {leads.data.leads.map((lead) => {
                      const stage = stageOf(lead)
                      const owner = memberLabel(team.data, lead.owner_id)
                      return (
                        <li
                          key={lead.id}
                          data-lead-id={lead.id}
                          // Los botones van a la derecha solo si caben junto a 18rem de texto; si no (celular,
                          // tableta con el menú abierto), bajan debajo del texto.
                          className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0 flex-[1_1_18rem] space-y-1.5">
                            <Link
                              to={`${base}/oportunidades/${lead.id}`}
                              className="inline-flex items-center gap-1.5 text-sm font-medium break-words underline-offset-4 hover:underline"
                            >
                              <BriefcaseIcon
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                              {lead.title}
                            </Link>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                              {stage && <StageBadge name={stage.name} type={stage.stage_type} />}
                              <FollowUpInfo lead={lead} now={now} />
                              {lead.contact_name && (
                                <span className="inline-flex items-center gap-1">
                                  <UserIcon className="size-3.5" aria-hidden="true" />
                                  {lead.contact_name}
                                </span>
                              )}
                              <span className="numeric">{formatCurrency(lead.value)}</span>
                              <span>{owner ?? 'Sin responsable'}</span>
                            </div>
                          </div>
                          <div className="flex min-w-0 flex-wrap gap-2">
                            {isWhatsAppReady(lead.contact_phone) ? (
                              <Button
                                variant="outline"
                                size="sm"
                                aria-label={`Enviar WhatsApp a ${lead.contact_name ?? lead.contact_first_name ?? 'el contacto'}`}
                                onClick={() =>
                                  whatsApp.open({ contactId: lead.contact_id, leadId: lead.id })
                                }
                              >
                                <MessageCircleIcon aria-hidden="true" />
                                Enviar WhatsApp
                              </Button>
                            ) : (
                              lead.deleted_at === null && (
                                <AddPhoneLink
                                  organizationId={organization.id}
                                  contactId={lead.contact_id}
                                  contactName={lead.contact_name ?? lead.contact_first_name}
                                  variant="label"
                                />
                              )
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(event) =>
                                sheet.openCreate(
                                  event.currentTarget,
                                  { kind: 'lead', id: lead.id },
                                  `Oportunidad: ${lead.title}`,
                                )
                              }
                            >
                              <ListPlusIcon aria-hidden="true" />
                              Crear tarea
                            </Button>
                            <Button variant="outline" size="sm" asChild>
                              <Link to={`${base}/oportunidades/${lead.id}/editar`}>
                                <CalendarPlusIcon aria-hidden="true" />
                                Programar seguimiento
                              </Link>
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Todas las oportunidades activas tienen un seguimiento al día.
                  </p>
                )}
                {leads.data && leads.data.total > leads.data.leads.length && (
                  <Button variant="link" size="sm" className="px-0" asChild>
                    <Link to={`${base}/oportunidades/lista?seguimiento=pendiente`}>
                      Ver las {count.format(leads.data.total)} oportunidades pendientes
                    </Link>
                  </Button>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}
      {sheet.sheet}
      {whatsApp.sheet}
    </div>
  )
}

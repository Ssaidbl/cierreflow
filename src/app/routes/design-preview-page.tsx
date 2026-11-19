import {
  BellRingIcon,
  BriefcaseIcon,
  CalendarClockIcon,
  ContactIcon,
  PlusIcon,
  SearchIcon,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import { EmptyState } from '@/components/shared/empty-state'
import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { Landscape, PixelEdge } from '@/components/shared/landscape'
import { PageTitle } from '@/components/shared/page-title'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { LoginPage } from '@/features/auth/routes/login-page'
import type { Contact } from '@/features/contacts/api'
import { ContactsTable } from '@/features/contacts/components/contacts-table'
import {
  ClosingCard,
  MetricCard,
  PipelineValueCard,
  SalesCard,
} from '@/features/dashboard/components/dashboard-cards'
import type { Lead, Stage } from '@/features/leads/api'
import { StageBadge } from '@/features/leads/components/lead-badges'
import { LeadBoard } from '@/features/leads/components/lead-board'
import type { TeamMember } from '@/features/organizations/team'

// /design-preview: catálogo del sistema de diseño con los componentes REALES de la app y datos de muestra
// (claramente de prueba). Solo existe en desarrollo: el router no la registra en el build de producción.

const ORG = 'demo'
const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
const iso = (offsetDays: number) => new Date(now + offsetDays * DAY).toISOString()

const team: TeamMember[] = [
  {
    userId: 'u1',
    role: 'owner',
    fullName: 'Ana Demo',
    email: 'ana@example.com',
    joinedAt: iso(-90),
  },
  {
    userId: 'u2',
    role: 'member',
    fullName: 'Beto Demo',
    email: 'beto@example.com',
    joinedAt: iso(-30),
  },
]

const contact = (
  id: string,
  name: string,
  extra: Partial<Contact> & { created: number },
): Contact => ({
  id,
  organization_id: ORG,
  first_name: name.split(' ')[0] ?? name,
  last_name: null,
  display_name: name,
  email: null,
  phone: null,
  company_name: null,
  job_title: null,
  source: null,
  notes: null,
  owner_id: null,
  created_by: 'u1',
  created_at: iso(extra.created),
  updated_at: iso(extra.created),
  deleted_at: null,
  deleted_by: null,
  ...extra,
})

const contacts: Contact[] = [
  contact('c1', 'Lucía Demo Hernández', {
    created: -1,
    email: 'lucia@example.com',
    phone: '+525512345678',
    company_name: 'Taller Demo A',
    source: 'referral',
    owner_id: 'u1',
  }),
  contact('c2', 'Mario Demo Pérez', {
    created: -3,
    email: 'mario@example.com',
    phone: '+523398765432',
    source: 'whatsapp',
    owner_id: 'u2',
  }),
  contact('c3', 'Sofía Demo Ruiz', {
    created: -8,
    phone: '+528112349876',
    company_name: 'Refaccionaria Demo',
    source: 'website',
  }),
  contact('c4', 'Jorge Demo Luna', {
    created: -15,
    email: 'jorge@example.com',
    source: 'walk_in',
    owner_id: 'u1',
  }),
]

const stages: Stage[] = [
  { id: 's1', name: 'Nuevo', stage_type: 'open', position: 1 },
  { id: 's2', name: 'Contactado', stage_type: 'open', position: 2 },
  { id: 's3', name: 'Cotización enviada', stage_type: 'open', position: 3 },
  { id: 's4', name: 'Negociación', stage_type: 'open', position: 4 },
  { id: 's5', name: 'Ganado', stage_type: 'won', position: 5 },
  { id: 's6', name: 'Perdido', stage_type: 'lost', position: 6 },
]

const lead = (
  id: string,
  title: string,
  stageId: string,
  value: number,
  followUp: number | null,
  who: { contact: string; company?: string; owner?: string },
): Lead => {
  const stage = stages.find((item) => item.id === stageId)
  return {
    id,
    organization_id: ORG,
    contact_id: 'c1',
    pipeline_id: 'p1',
    stage_id: stageId,
    title,
    value,
    next_follow_up_at: followUp === null ? null : iso(followUp),
    owner_id: who.owner ?? null,
    status: stage?.stage_type ?? 'open',
    stage_changed_at: iso(-2),
    closed_at: stage?.stage_type === 'open' ? null : iso(-1),
    lost_reason: null,
    created_by: 'u1',
    created_at: iso(-5),
    updated_at: iso(-1),
    deleted_at: null,
    deleted_by: null,
    contact_name: who.contact,
    contact_company: who.company ?? null,
    // Sin teléfono: el catálogo no muestra el botón de WhatsApp (abriría un número inventado).
    contact_phone: null,
    contact_first_name: who.contact.split(' ')[0] ?? null,
  }
}

const initialLeads: Lead[] = [
  lead('l1', 'Afinación completa', 's1', 3500, 1, {
    contact: 'Mario Demo Pérez',
    owner: 'u2',
  }),
  lead('l2', 'Cambio de clutch', 's2', 8200, -2, {
    contact: 'Lucía Demo Hernández',
    company: 'Taller Demo A',
    owner: 'u1',
  }),
  lead('l3', 'Mantenimiento de flotilla', 's3', 42000, null, {
    contact: 'Sofía Demo Ruiz',
    company: 'Refaccionaria Demo',
  }),
  lead('l4', 'Frenos y suspensión', 's4', 12500, 3, { contact: 'Jorge Demo Luna', owner: 'u1' }),
  lead('l5', 'Verificación', 's5', 1800, null, { contact: 'Mario Demo Pérez' }),
]

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="eyebrow">
        {title}
      </h2>
      {children}
    </section>
  )
}

export function DesignPreviewPage() {
  const [leads, setLeads] = useState(initialLeads)
  // El formulario de inicio de sesión del final usa autoFocus: la vista empieza arriba de todos modos.
  useEffect(() => {
    const frame = requestAnimationFrame(() => window.scrollTo(0, 0))
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <>
      <title>Vista de diseño · CierreFlow</title>
      <div className="relative h-28 overflow-hidden sm:h-36">
        <Landscape scene="inicio" eager />
        <PixelEdge side="bottom" />
      </div>
      <main className="mx-auto max-w-6xl space-y-14 px-4 pt-6 pb-16 md:px-8">
        <div className="space-y-2">
          <PageTitle detail="solo en desarrollo">Vista de diseño</PageTitle>
          <p className="max-w-2xl text-muted-foreground">
            Los componentes reales de CierreFlow con datos de prueba. Los colores, tipografías,
            radios y sombras salen de los tokens de{' '}
            <code className="font-mono text-sm">src/index.css</code>.
          </p>
        </div>

        <Section id="preview-titles" title="Títulos">
          <Card>
            <CardContent className="space-y-6">
              <PageTitle detail="124 en total">Contactos</PageTitle>
              <PageTitle detail="Taller Demo A">Hola, Ana</PageTitle>
              <PageTitle>Nueva oportunidad</PageTitle>
            </CardContent>
          </Card>
        </Section>

        <Section id="preview-buttons" title="Botones">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Guardar cambios</Button>
            <Button variant="outline">Cancelar</Button>
            <Button variant="secondary">
              <PlusIcon data-icon="inline-start" aria-hidden="true" />
              Agregar
            </Button>
            <Button variant="ghost">Más opciones</Button>
            <Button variant="destructive">Eliminar</Button>
            <Button variant="link">Ver todo</Button>
            <Button disabled>Desactivado</Button>
            <Button size="sm">Pequeño</Button>
            <Button size="lg">Grande</Button>
          </div>
        </Section>

        <Section id="preview-fields" title="Campos">
          <Card>
            <CardContent>
              <FieldGroup className="grid gap-6 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="preview-name">Nombre</FieldLabel>
                  <Input id="preview-name" placeholder="Por ejemplo: Lucía Hernández" />
                  <FieldDescription>Como lo verá tu equipo.</FieldDescription>
                </Field>
                <Field data-invalid>
                  <FieldLabel htmlFor="preview-email">Correo</FieldLabel>
                  <Input
                    id="preview-email"
                    defaultValue="lucia@"
                    aria-invalid
                    aria-describedby="preview-email-error"
                  />
                  <FieldError id="preview-email-error">Escribe un correo válido.</FieldError>
                </Field>
                <Field>
                  <FieldLabel htmlFor="preview-source">Origen</FieldLabel>
                  <Select defaultValue="referral">
                    <SelectTrigger id="preview-source" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="referral">Recomendación</SelectItem>
                      <SelectItem value="website">Sitio web</SelectItem>
                      <SelectItem value="whatsapp">WhatsApp</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="preview-search">Buscar</FieldLabel>
                  <div className="relative">
                    <SearchIcon
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="preview-search"
                      type="search"
                      className="pl-9"
                      placeholder="Nombre"
                    />
                  </div>
                </Field>
                <Field className="md:col-span-2">
                  <FieldLabel htmlFor="preview-notes">Notas</FieldLabel>
                  <Textarea id="preview-notes" placeholder="Lo que conviene recordar" />
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>
        </Section>

        <Section id="preview-badges" title="Insignias">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Ganada</Badge>
            <Badge variant="destructive">Vencido</Badge>
            <Badge variant="warning">Sin seguimiento</Badge>
            <Badge variant="sky">Activa</Badge>
            <Badge variant="secondary">3</Badge>
            <Badge variant="outline">Administrador</Badge>
            <Badge>Propietario</Badge>
            <StageBadge name="Negociación" type="open" />
            <StageBadge name="Ganado" type="won" />
            <StageBadge name="Perdido" type="lost" />
          </div>
        </Section>

        <Section id="preview-table" title="Tabla">
          <ContactsTable organizationId={ORG} contacts={contacts} team={team} />
        </Section>

        <Section id="preview-metrics" title="Tarjetas de métrica">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              testId="preview-contacts"
              label="Contactos"
              value={124}
              hint="Contactos registrados (sin contar la papelera)."
              href="#preview-table"
              icon={ContactIcon}
            />
            <MetricCard
              testId="preview-active"
              label="Oportunidades activas"
              value={18}
              hint="En proceso: ni ganadas ni perdidas."
              href="#preview-kanban"
              icon={BriefcaseIcon}
              progress={{ value: 18, max: 31, caption: 'de 31 registradas' }}
            />
            <MetricCard
              testId="preview-pending"
              label="Oportunidades pendientes"
              value={5}
              hint="Activas con el seguimiento vencido o sin fecha."
              icon={BellRingIcon}
              progress={{ value: 5, max: 18, caption: 'de 18 activas', tone: 'danger' }}
            />
            <MetricCard
              testId="preview-overdue"
              label="Tareas vencidas"
              value={2}
              hint="Pendientes cuya fecha ya pasó."
              icon={CalendarClockIcon}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <SalesCard amount={68250} salesCount={7} />
            <ClosingCard won={7} lost={3} rate={0.7} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <PipelineValueCard
              organizationId={ORG}
              stages={[
                { stageId: 's1', name: 'Nuevo', leadCount: 6, totalValue: 21000 },
                { stageId: 's2', name: 'Contactado', leadCount: 5, totalValue: 38500 },
                { stageId: 's3', name: 'Cotización enviada', leadCount: 4, totalValue: 96000 },
                { stageId: 's4', name: 'Negociación', leadCount: 3, totalValue: 51250 },
              ]}
              isPending={false}
              error={null}
              onRetry={() => undefined}
            />
            <Card>
              <CardHeader>
                <CardTitle>
                  <h3 className="text-base font-semibold">Datos del contacto</h3>
                </CardTitle>
                <CardDescription>Filas etiqueta → valor dentro de una tarjeta.</CardDescription>
              </CardHeader>
              <CardContent>
                <KeyValueList>
                  <KeyValueRow label="Correo">lucia@example.com</KeyValueRow>
                  <KeyValueRow label="Teléfono" valueClassName="numeric">
                    55 1234 5678
                  </KeyValueRow>
                  <KeyValueRow label="Origen">Recomendación</KeyValueRow>
                  <KeyValueRow label="Responsable">Ana Demo</KeyValueRow>
                  <KeyValueRow label="Agregado">12 nov 2026</KeyValueRow>
                </KeyValueList>
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section id="preview-kanban" title="Tablero (Kanban)">
          <p className="text-sm text-muted-foreground">
            Funciona igual que en la app: arrastra una tarjeta, o toma su asa con Espacio y muévela
            con las flechas.
          </p>
          <LeadBoard
            stages={stages}
            leads={leads}
            team={team}
            onMove={(moved, stage) =>
              setLeads((current) =>
                current.map((item) =>
                  item.id === moved.id
                    ? { ...item, stage_id: stage.id, status: stage.stage_type }
                    : item,
                ),
              )
            }
          />
        </Section>

        <Section id="preview-empty" title="Estado vacío">
          <EmptyState
            icon={ContactIcon}
            scene="vacio-clientes"
            title="Todavía no tienes contactos"
            description="Agrega a tus contactos para darles seguimiento, crearles oportunidades y no perder ninguna venta."
            action={
              <Button asChild>
                <a href="#preview-table">
                  <PlusIcon data-icon="inline-start" aria-hidden="true" />
                  Ver la tabla de ejemplo
                </a>
              </Button>
            }
          />
        </Section>

        <Section id="preview-login" title="Inicio de sesión (la pantalla real, abajo)">
          <p className="text-sm text-muted-foreground">
            Debajo está el componente real de <code className="font-mono">/login</code>.
          </p>
        </Section>
      </main>
      <LoginPage />
    </>
  )
}

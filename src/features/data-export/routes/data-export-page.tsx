import { FileSpreadsheetIcon, FileTextIcon, Trash2Icon } from 'lucide-react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  EXPORT_ENTITIES,
  EXPORT_ENTITY_LABELS,
  exportProgressText,
  type ExportEntity,
  type ExportJob,
} from '@/features/data-export/catalogs'
import { ExportButton } from '@/features/data-export/components/export-button'
import { useDataExport } from '@/features/data-export/hooks'
import { useCurrentOrganization } from '@/features/organizations/hooks'

// Configuración → Exportar datos (Owner y Admin; SettingsLayout ya muestra la explicación a un member y la base
// lo vuelve a verificar en cada llamada). El archivo se arma en el navegador.

const CSV_DESCRIPTIONS: Record<ExportEntity, string> = {
  contacts: 'Nombre, teléfono, correo, empresa, origen y notas.',
  leads: 'Cliente, etapa, estado, valor y próximo seguimiento.',
  tasks: 'Estado, prioridad, fecha de vencimiento y responsables.',
  activities: 'Notas, llamadas, mensajes y cambios de etapa del historial.',
}

function statusText(job: ExportJob | null): string {
  if (!job) return ''
  const what =
    job.id === 'xlsx' ? 'el archivo de Excel' : `el CSV de ${EXPORT_ENTITY_LABELS[job.id].plural}`
  return `Descargando ${what}. ${exportProgressText(job)}`
}

export function DataExportPage() {
  const { organization } = useCurrentOrganization()
  const { job, start } = useDataExport(organization)

  return (
    <div className="space-y-6">
      <title>{`Exportar datos · ${organization.name} · CierreFlow`}</title>
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Exportar datos</h2>
        <p className="max-w-prose text-muted-foreground">
          Descarga una copia de la información de tu negocio cuando quieras. El archivo se arma en
          tu navegador; en la bitácora solo queda cuántos registros exportaste.
        </p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Trash2Icon className="size-4 shrink-0" aria-hidden="true" />
          No incluye lo que está en la papelera.
        </p>
      </div>

      {/* Avance para lectores de pantalla (el botón activo también lo muestra). */}
      <p role="status" className="sr-only">
        {statusText(job)}
      </p>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <FileSpreadsheetIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                Todo en un archivo de Excel
              </h3>
            </CardTitle>
            <CardDescription>
              Un solo archivo con cuatro hojas: Contactos, Oportunidades, Tareas y Actividades. Se
              abre en Excel, Google Sheets o Numbers.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ExportButton id="xlsx" job={job} onStart={start}>
              Descargar Excel (.xlsx)
            </ExportButton>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <FileTextIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                Por separado, en CSV
              </h3>
            </CardTitle>
            <CardDescription>
              Un archivo por tipo de información, para abrirlo en cualquier hoja de cálculo o
              pasarlo a otro sistema.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y rounded-lg border" aria-label="Archivos CSV">
              {EXPORT_ENTITIES.map((entity) => (
                <li
                  key={entity}
                  className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium">{EXPORT_ENTITY_LABELS[entity].title}</p>
                    <p className="text-sm text-muted-foreground">{CSV_DESCRIPTIONS[entity]}</p>
                  </div>
                  <ExportButton
                    id={entity}
                    job={job}
                    onStart={start}
                    variant="outline"
                    hiddenLabel={`de ${EXPORT_ENTITY_LABELS[entity].plural}`}
                    className="shrink-0"
                  >
                    Descargar CSV
                  </ExportButton>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

import { FileSpreadsheetIcon, FileTextIcon, Trash2Icon } from 'lucide-react'

import { PageTitle } from '@/components/shared/page-title'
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

// Exportar datos de un negocio (Owner y Admin). Lo usan Configuración → Exportar datos y /exportar/:orgId (la
// página fuera de la aceptación de los términos). Quien la muestra ya verificó el rol con las membresías propias;
// la base lo vuelve a verificar en cada llamada. El archivo se arma en el navegador.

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

/**
 * `titleLevel`: 2 dentro de Configuración (bajo su <h1>); 1 en una página propia, con el nombre del negocio al lado
 * del título. Los títulos de las tarjetas quedan un nivel abajo.
 */
export function DataExportPanel({
  organization,
  titleLevel = 2,
}: {
  organization: { id: string; name: string }
  titleLevel?: 1 | 2
}) {
  const { job, start } = useDataExport(organization)
  const CardHeading = titleLevel === 1 ? 'h2' : 'h3'

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {titleLevel === 1 ? (
          <PageTitle detail={organization.name}>Exportar datos</PageTitle>
        ) : (
          <h2 className="text-lg font-semibold tracking-tight">Exportar datos</h2>
        )}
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
              <CardHeading className="flex items-center gap-2 text-base font-semibold">
                <FileSpreadsheetIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                Todo en un archivo de Excel
              </CardHeading>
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
              <CardHeading className="flex items-center gap-2 text-base font-semibold">
                <FileTextIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                Por separado, en CSV
              </CardHeading>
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

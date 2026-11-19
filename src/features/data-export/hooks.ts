import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { exportData, exportFailureMessage } from '@/features/data-export/api'
import {
  describeExportCounts,
  EXPORT_ENTITIES,
  type ExportJob,
  type ExportJobId,
} from '@/features/data-export/catalogs'
import { buildXlsx, csvBlob, exportFileName } from '@/features/data-export/files'
import { buildExportTables } from '@/features/data-export/rows'
import { businessTimeZone } from '@/lib/datetime'
import { downloadBlob } from '@/lib/download'

/**
 * Una descarga a la vez. Primero los lotes de cada entidad, después se arma el archivo, luego start_data_export (la
 * entrada de la bitácora, solo si todo lo anterior salió bien) y al final la descarga. Todo o nada: si algo falla, no se descarga ningún archivo y se avisa con un toast.
 */
export function useDataExport(organization: { id: string; name: string }) {
  const [job, setJob] = useState<ExportJob | null>(null)
  // Evita una segunda descarga con un doble clic antes de que React pinte el estado.
  const running = useRef(false)

  async function start(id: ExportJobId) {
    if (running.current) return
    running.current = true
    const format = id === 'xlsx' ? 'xlsx' : 'csv'
    const entities = id === 'xlsx' ? EXPORT_ENTITIES : [id]
    setJob({ id, phase: 'fetching', done: 0 })
    try {
      const timeZone = businessTimeZone()
      const now = new Date()
      // El archivo se arma ANTES de registrar la exportación en la bitácora: si algo falla al armarlo, no queda un
      // "Exportó" de algo que no se descargó.
      const { prepared } = await exportData({
        organizationId: organization.id,
        format,
        entities,
        onProgress: ({ done }) => setJob({ id, phase: 'fetching', done }),
        prepare: async (rows) => {
          setJob((current) => current && { ...current, phase: 'building' })
          const tables = buildExportTables(rows, timeZone)
          const [first] = tables
          if (format === 'xlsx') {
            return {
              tables,
              blob: await buildXlsx(tables),
              fileName: exportFileName({ businessName: organization.name, format, now, timeZone }),
            }
          }
          if (!first || id === 'xlsx') throw new Error('No se armó la tabla del CSV.')
          return {
            tables,
            blob: csvBlob(first),
            fileName: exportFileName({
              businessName: organization.name,
              format,
              entity: id,
              now,
              timeZone,
            }),
          }
        },
      })
      downloadBlob(prepared.blob, prepared.fileName)
      // Lo que de verdad lleva el archivo (si alguien agregó algo mientras tanto, puede diferir de la bitácora).
      const exported = Object.fromEntries(
        prepared.tables.map((table) => [table.entity, table.rows.length]),
      )
      toast.success(`Listo: descargaste ${describeExportCounts(exported)}.`)
    } catch (error) {
      toast.error(exportFailureMessage(error))
    } finally {
      running.current = false
      setJob(null)
    }
  }

  return { job, start: (id: ExportJobId) => void start(id) }
}

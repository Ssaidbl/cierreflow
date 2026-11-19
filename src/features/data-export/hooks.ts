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
 * Una descarga a la vez. Primero los lotes de cada entidad, después start_data_export (la entrada de la bitácora,
 * solo si todo llegó) y al final el archivo. Todo o nada: si algo falla, no se descarga ningún archivo y se avisa con un toast.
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
      const { rows } = await exportData({
        organizationId: organization.id,
        format,
        entities,
        onProgress: ({ done }) => setJob({ id, phase: 'fetching', done }),
      })
      setJob((current) => current && { ...current, phase: 'building' })
      const timeZone = businessTimeZone()
      const now = new Date()
      const tables = buildExportTables(rows, timeZone)
      const [first] = tables
      if (format === 'xlsx') {
        const blob = await buildXlsx(tables)
        downloadBlob(
          blob,
          exportFileName({ businessName: organization.name, format, now, timeZone }),
        )
      } else if (first && id !== 'xlsx') {
        downloadBlob(
          csvBlob(first),
          exportFileName({ businessName: organization.name, format, entity: id, now, timeZone }),
        )
      } else {
        throw new Error('No se armó la tabla del CSV.')
      }
      // Lo que de verdad lleva el archivo (si alguien agregó algo mientras tanto, puede diferir del conteo inicial).
      const exported = Object.fromEntries(tables.map((table) => [table.entity, table.rows.length]))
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

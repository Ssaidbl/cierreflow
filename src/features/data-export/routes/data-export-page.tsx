import { DataExportPanel } from '@/features/data-export/components/data-export-panel'
import { useCurrentOrganization } from '@/features/organizations/hooks'

// Configuración → Exportar datos (Owner y Admin; SettingsLayout ya muestra la explicación a un member y la base
// lo vuelve a verificar en cada llamada). La misma descarga está en /exportar/:orgId para quien todavía no acepta
// los términos (src/features/data-export/routes/standalone-export-page.tsx).

export function DataExportPage() {
  const { organization } = useCurrentOrganization()

  return (
    <>
      <title>{`Exportar datos · ${organization.name} · CierreFlow`}</title>
      <DataExportPanel organization={organization} />
    </>
  )
}

import { parsePilotConfig, type PilotConfig } from '@/lib/pilot-config'

/** Configuración del piloto cerrado de este build (src/lib/pilot-config.ts). */
export const pilot: PilotConfig = parsePilotConfig(import.meta.env)

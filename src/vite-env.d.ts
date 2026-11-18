/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  /** "closed" activa el piloto cerrado (src/lib/pilot.ts). Sin definir en local. */
  readonly VITE_PILOT_MODE?: string
  readonly VITE_PILOT_CONTACT?: string
  readonly VITE_PILOT_CONTACT_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

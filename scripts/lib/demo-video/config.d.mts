export class DemoConfigError extends Error {}

export const TEMPLATE_VARIABLES: string[]
export const FOLLOW_UPS: ['vencido', 'programado', 'sin']
export const CLOSED_STAGES: string[]
export const MUSIC_STYLES: MusicStyle[]
export const DEFAULT_AUDIO: DemoAudio
export const MAX_CHARS_PER_LINE: number
export const DEFAULT_SUBTITLES: Record<SceneSubtitle, string>
export const MAX_WORDS_PER_LINE: number
export const EXTRA_CONTACT_NAMES: string[]

export type SceneSubtitle =
  'inicio' | 'tablero' | 'agregar' | 'seguimientos' | 'whatsapp' | 'ventas'
export type FollowUp = 'vencido' | 'programado' | 'sin'
export type MusicStyle = 'completa' | 'fondo'

export interface DemoAudio {
  lufs: number
  musica: MusicStyle
  efectosDb: number
  realceDb: number
}

export interface DemoOpportunity {
  cliente: string
  /** Lo que llena {nombre} (inicio de `cliente`); null = la primera palabra. */
  nombre: string | null
  servicio: string
  vehiculo: string
  titulo: string
  valor: number
  etapa: string
  seguimiento: FollowUp
  telefono: string
}

export interface DemoConfig {
  slug: string
  taller: string
  giro: string
  sector: string
  usuario: string
  oportunidades: DemoOpportunity[]
  nuevoCliente: { nombre: string; telefono: string; servicio: string; valor: number }
  plantilla: { nombre: string; texto: string }
  cierre: string
  cierreContacto: boolean
  etapas: { abiertas: string[]; ganada: string; perdida: string } | null
  etapaGanada: string
  audio: DemoAudio
  subtitulos: Record<SceneSubtitle, string>
  copiarA: string | null
  extras: { nombre: string; telefono: string }[]
}

export function fictionalPhone(index: number): string
export function digitsOnlyPhone(value: unknown): string
export function isFictionalPhone(value: unknown): boolean
export function splitSubtitle(text: string, maxWords?: number, maxChars?: number): string[]
export function slugFromPath(path: string): string
export function parseDemoConfig(raw: unknown, slug: string): DemoConfig
export function loadDemoConfig(path: string): DemoConfig

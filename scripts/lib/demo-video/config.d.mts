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
export const STORIES: DemoStory[]
export const QUOTE_SUBTITLES: Record<string, string>
export const DEFAULT_PROBLEM_CHAT: ProblemMessage[]

export type DemoStory = 'clasica' | 'cotizaciones'
export interface ProblemMessage {
  de: 'cliente' | 'taller'
  texto: string
  /** Lleva una foto (ícono de cámara) arriba del texto. */
  foto?: boolean
}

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
  /** Negativo: vencido hace N días; positivo: dentro de N días; null: sin fecha. */
  seguimientoDias: number | null
  /** Hace cuántos días se registró; null = el escalonado de siempre. */
  creadaHace: number | null
  /** La que se abre en Seguimientos. */
  abrir: boolean
  /** La que se mueve a la etapa ganada (historia "cotizaciones"). */
  ganar: boolean
  telefono: string
}

export interface DemoConfig {
  slug: string
  taller: string
  giro: string
  sector: string
  usuario: string
  historia: DemoStory
  /** El video abre con la portada "Así se vería … en CierreFlow" (siempre en "clasica"). */
  portada: boolean
  oportunidades: DemoOpportunity[]
  problema: { chat: ProblemMessage[] }
  nuevoCliente: { nombre: string; telefono: string; servicio: string; valor: number }
  plantilla: { nombre: string; texto: string }
  cierre: string
  cierreContacto: boolean
  etapas: { abiertas: string[]; ganada: string; perdida: string } | null
  etapaGanada: string
  audio: DemoAudio
  subtitulos: Record<string, string>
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

export interface Bus {
  left: Float32Array
  right: Float32Array
}
export type EffectType = 'pop' | 'whoosh' | 'key' | 'ding' | 'coin'

export const SAMPLE_RATE: number
export const BPM: number
export const MUSIC_BELOW_EFFECTS_DB: number
export const DUCK_DB: number
export const EFFECTS: Record<EffectType, (bus: Bus, t: number, seed: number) => void>

export function midiToHz(midi: number): number
export function dbToGain(db: number): number
export function gainToDb(gain: number): number
export function createBus(seconds: number): Bus
export function random(seed: number): () => number
export function addTone(bus: Bus, options: Record<string, unknown>): void
export function addNoise(bus: Bus, options: Record<string, unknown>): void
export function musicPlan(seconds: number): {
  beat: number
  bar: number
  bars: number
  origin: number
  outroStart: number
  finalStart: number
}
export interface MusicBoost {
  db?: number
  coverEnd?: number
  closingStart?: number
  ramp?: number
}
export const MUSIC_LEVELS: Record<
  'completa' | 'fondo',
  { melody: number; arpA: number; arpB: number; drums: number; outro: number }
>
export function musicBoost(t: number, boost?: MusicBoost): number
export function renderMusic(
  seconds: number,
  options?: {
    rmsDb?: number
    seed?: number
    style?: 'completa' | 'fondo'
    boost?: MusicBoost | null
  },
): Bus
export function renderEffects(seconds: number, events: { type: EffectType; t: number }[]): Bus
export function popPeakDb(): number
export function peak(bus: Bus): number
export function rms(bus: Bus): number
export function highpass(bus: Bus, hz: number): void
export function duckingGain(
  voice: Bus,
  options?: {
    thresholdDb?: number
    depthDb?: number
    attack?: number
    release?: number
    hold?: number
  },
): Float32Array
export function mixdown(
  seconds: number,
  buses: { music?: Bus | null; effects?: Bus | null; voice?: Bus | null },
): Bus
export function interleave(bus: Bus): Buffer
export function deinterleave(buffer: Buffer, seconds: number): Bus

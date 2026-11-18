#!/usr/bin/env node
/**
 * Convierte las ilustraciones de docs/design/paisajes/*.png en pixel art real para la interfaz.
 *
 *   pnpm pixelate              # procesa todas las escenas de SCENES
 *   pnpm pixelate login inicio # solo algunas (la paleta se sigue calculando con TODAS)
 *
 * Pasos:
 * 1. Recorta (si la escena lo pide) y lleva la imagen a una cuadrícula uniforme: cada celda toma la
 *    mediana de sus pixeles de origen (no un promedio, para no suavizar los bordes del dibujo).
 * 2. Si la escena tiene fondo liso (los estados vacíos), lo vuelve transparente rellenando desde los
 *    bordes y recorta al contenido.
 * 3. Calcula UNA paleta de PALETTE_SIZE colores compartida por todas las escenas (k-means en OKLab,
 *    cada escena pesa lo mismo) y lleva cada celda a su color más cercano, sin tramado.
 * 4. Escala con vecino más cercano por un entero y exporta WebP sin pérdida a src/assets/landscapes/.
 *    Falla si alguna pesa MAX_BYTES o más.
 *
 * Escribe además src/assets/landscapes/manifest.json (tamaños de la cuadrícula y del archivo, punto
 * focal para recortar en celular) y palette.json. Para una escena nueva: copia el PNG a
 * docs/design/paisajes/, agrégala a SCENES y vuelve a correr el script (cambia la paleta de todas, así
 * que se regeneran todas).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE_DIR = path.join(ROOT, 'docs/design/paisajes')
const OUT_DIR = path.join(ROOT, 'src/assets/landscapes')
const PALETTE_SIZE = 32
const MAX_BYTES = 200 * 1024

/**
 * grid: ancho × alto de la cuadrícula (pixeles "de verdad"). scale: factor entero del archivo final.
 * crop: rectángulo del original en pixeles. focus: punto que se conserva al recortar con
 * object-fit: cover (en %), lo usa <Landscape>; focusLg, el mismo punto desde 1024 px. cutout: fondo liso que se vuelve transparente.
 * mirror: espejo horizontal (después del recorte). skyRows: filas que se agregan arriba con el color más
 * común de la primera fila (el cielo plano), para dejar cielo limpio donde va texto.
 */
const SCENES = [
  // En el original el árbol ocupa la esquina superior izquierda; en espejo, ese lado queda con cielo libre
  // para el texto. El recorte deja fuera el árbol grande (su copa se sale por arriba y quedaría cortada al
  // extender el cielo) y las 90 filas de cielo extra dejan la frase sobre azul limpio, por encima de las
  // nubes, de 720 a 1080 px de alto (tests/e2e/design.spec.ts). En escritorio se ve desde arriba (focusLg);
  // en celular, la parte de abajo: montañas, ciudad y camino.
  {
    name: 'login',
    crop: { left: 662, top: 0, width: 1010, height: 941 },
    grid: [290, 270],
    scale: 4,
    mirror: true,
    skyRows: 90,
    focus: [50, 100],
    focusLg: [50, 0],
  },
  { name: 'onboarding', grid: [480, 270], scale: 4, focus: [55, 60] },
  // La franja del Inicio: solo la parte baja (nubes del horizonte, cerros y el campo de agaves).
  {
    name: 'inicio',
    crop: { left: 0, top: 440, width: 2172, height: 284 },
    grid: [420, 55],
    scale: 4,
    focus: [50, 70],
  },
  { name: 'vacio-clientes', grid: [160, 160], scale: 4, cutout: true },
  { name: 'vacio-oportunidades', grid: [160, 160], scale: 4, cutout: true },
  { name: 'vacio-tareas', grid: [160, 160], scale: 4, cutout: true },
  { name: 'sin-acceso', grid: [160, 160], scale: 4, focus: [50, 60] },
]

// ---------- color ----------

function srgbToLinear(c) {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
function linearToSrgb(v) {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(c * 255)))
}
function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}
const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2

// ---------- cuadrícula ----------

/** Lleva la imagen a gw×gh celdas; cada celda es la mediana por canal de su bloque de origen. */
async function toGrid(scene) {
  let pipeline = sharp(path.join(SOURCE_DIR, `${scene.name}.png`)).removeAlpha()
  if (scene.crop) pipeline = pipeline.extract(scene.crop)
  if (scene.mirror) pipeline = pipeline.flop()
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true })
  const [gw, gh] = scene.grid
  const out = new Uint8ClampedArray(gw * gh * 4)
  const rs = []
  const gs = []
  const bs = []
  const median = (arr) => arr.sort((x, y) => x - y)[arr.length >> 1]
  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * info.height) / gh)
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * info.height) / gh))
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * info.width) / gw)
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * info.width) / gw))
      rs.length = gs.length = bs.length = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * info.width + x) * 3
          rs.push(data[i])
          gs.push(data[i + 1])
          bs.push(data[i + 2])
        }
      }
      const o = (gy * gw + gx) * 4
      out[o] = median(rs)
      out[o + 1] = median(gs)
      out[o + 2] = median(bs)
      out[o + 3] = 255
    }
  }
  return { width: gw, height: gh, pixels: out }
}

/** Agrega `rows` filas arriba con el color más común de la primera fila (el cielo, que es plano). */
function extendSky(img, rows) {
  const { width, height, pixels } = img
  const source = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  const counts = new Map()
  for (let x = 0; x < width; x++) {
    const rgba = source.getUint32(x * 4)
    counts.set(rgba, (counts.get(rgba) ?? 0) + 1)
  }
  const [sky] = [...counts].sort((a, b) => b[1] - a[1])[0]
  const out = new Uint8ClampedArray(width * (height + rows) * 4)
  const view = new DataView(out.buffer)
  for (let i = 0; i < width * rows; i++) view.setUint32(i * 4, sky)
  out.set(pixels, width * rows * 4)
  return { width, height: height + rows, pixels: out }
}

/** Fondo liso → transparente: relleno desde los bordes con los colores parecidos al de la esquina. */
function cutoutBackground(img, tolerance = 14) {
  const { width, height, pixels } = img
  const ref = [pixels[0], pixels[1], pixels[2]]
  const near = (i) =>
    Math.abs(pixels[i] - ref[0]) +
      Math.abs(pixels[i + 1] - ref[1]) +
      Math.abs(pixels[i + 2] - ref[2]) <=
    tolerance * 3
  const seen = new Uint8Array(width * height)
  const stack = []
  for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x)
  for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1)
  while (stack.length) {
    const p = stack.pop()
    if (seen[p]) continue
    seen[p] = 1
    if (!near(p * 4)) continue
    pixels[p * 4 + 3] = 0
    const x = p % width
    const y = (p - x) / width
    if (x > 0) stack.push(p - 1)
    if (x < width - 1) stack.push(p + 1)
    if (y > 0) stack.push(p - width)
    if (y < height - 1) stack.push(p + width)
  }
}

/** Recorta al contenido opaco con un margen de `pad` celdas. */
function trim(img, pad = 2) {
  const { width, height, pixels } = img
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] === 0) continue
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
  }
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(width - 1, maxX + pad)
  maxY = Math.min(height - 1, maxY + pad)
  const w = maxX - minX + 1
  const h = maxY - minY + 1
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const from = ((minY + y) * width + minX) * 4
    out.set(pixels.subarray(from, from + w * 4), y * w * 4)
  }
  return { width: w, height: h, pixels: out }
}

// ---------- paleta compartida ----------

/** Generador determinista: la misma entrada produce siempre la misma paleta. */
function lcg(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

/** k-means ponderado en OKLab con arranque k-means++. points: [L,a,b,peso][] */
function kmeans(points, k, iterations = 24) {
  const rand = lcg(20261118)
  const centers = [points[Math.floor(rand() * points.length)].slice(0, 3)]
  const d = new Float64Array(points.length).fill(Infinity)
  while (centers.length < k) {
    const last = centers[centers.length - 1]
    let total = 0
    for (let i = 0; i < points.length; i++) {
      d[i] = Math.min(d[i], dist2(points[i], last))
      total += d[i] * points[i][3]
    }
    let target = rand() * total
    let chosen = points.length - 1
    for (let i = 0; i < points.length; i++) {
      target -= d[i] * points[i][3]
      if (target <= 0) {
        chosen = i
        break
      }
    }
    centers.push(points[chosen].slice(0, 3))
  }
  for (let it = 0; it < iterations; it++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const p of points) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < k; c++) {
        const dd = dist2(p, centers[c])
        if (dd < bestD) {
          bestD = dd
          best = c
        }
      }
      const s = sums[best]
      s[0] += p[0] * p[3]
      s[1] += p[1] * p[3]
      s[2] += p[2] * p[3]
      s[3] += p[3]
    }
    sums.forEach((s, c) => {
      if (s[3] > 0) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]
    })
  }
  return centers
}

function buildPalette(grids) {
  // Colores únicos de cada escena con su frecuencia; cada escena suma el mismo peso total, para que
  // los objetos pequeños de los estados vacíos no queden sin colores frente a los cielos grandes.
  const points = []
  for (const img of grids) {
    const counts = new Map()
    let opaque = 0
    for (let i = 0; i < img.pixels.length; i += 4) {
      if (img.pixels[i + 3] === 0) continue
      opaque++
      const key = (img.pixels[i] << 16) | (img.pixels[i + 1] << 8) | img.pixels[i + 2]
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    for (const [key, n] of counts) {
      const lab = rgbToOklab(key >> 16, (key >> 8) & 255, key & 255)
      points.push([...lab, n / opaque])
    }
  }
  return kmeans(points, PALETTE_SIZE)
    .map((lab) => ({ lab, rgb: oklabToRgb(lab) }))
    .sort((p, q) => q.lab[0] - p.lab[0])
}

function quantize(img, palette) {
  const cache = new Map()
  for (let i = 0; i < img.pixels.length; i += 4) {
    if (img.pixels[i + 3] === 0) continue
    const key = (img.pixels[i] << 16) | (img.pixels[i + 1] << 8) | img.pixels[i + 2]
    let rgb = cache.get(key)
    if (!rgb) {
      const lab = rgbToOklab(img.pixels[i], img.pixels[i + 1], img.pixels[i + 2])
      let best = palette[0]
      let bestD = Infinity
      for (const c of palette) {
        const dd = dist2(lab, c.lab)
        if (dd < bestD) {
          bestD = dd
          best = c
        }
      }
      rgb = best.rgb
      cache.set(key, rgb)
    }
    img.pixels[i] = rgb[0]
    img.pixels[i + 1] = rgb[1]
    img.pixels[i + 2] = rgb[2]
  }
}

// ---------- principal ----------

const hex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`

async function main() {
  const only = new Set(process.argv.slice(2))
  for (const name of only) {
    if (!SCENES.some((s) => s.name === name)) throw new Error(`Escena desconocida: ${name}`)
  }
  mkdirSync(OUT_DIR, { recursive: true })

  const grids = []
  for (const scene of SCENES) {
    let img = await toGrid(scene)
    if (scene.skyRows) img = extendSky(img, scene.skyRows)
    if (scene.cutout) {
      cutoutBackground(img)
      img = trim(img)
    }
    grids.push(img)
  }
  const palette = buildPalette(grids)

  const manifestPath = path.join(OUT_DIR, 'manifest.json')
  // Si solo se procesan algunas escenas, se conservan las entradas de las demás.
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}

  for (const [i, scene] of SCENES.entries()) {
    if (only.size && !only.has(scene.name)) continue
    const img = grids[i]
    quantize(img, palette)
    const width = img.width * scene.scale
    const height = img.height * scene.scale
    const buffer = await sharp(Buffer.from(img.pixels.buffer), {
      raw: { width: img.width, height: img.height, channels: 4 },
    })
      .resize(width, height, { kernel: 'nearest' })
      .webp({ lossless: true, effort: 6 })
      .toBuffer()
    if (buffer.length >= MAX_BYTES) {
      throw new Error(`${scene.name}.webp pesa ${buffer.length} bytes (máximo ${MAX_BYTES - 1}).`)
    }
    writeFileSync(path.join(OUT_DIR, `${scene.name}.webp`), buffer)
    const colors = new Set()
    for (let p = 0; p < img.pixels.length; p += 4) {
      if (img.pixels[p + 3]) colors.add(hex([img.pixels[p], img.pixels[p + 1], img.pixels[p + 2]]))
    }
    manifest[scene.name] = {
      grid: [img.width, img.height],
      scale: scene.scale,
      width,
      height,
      bytes: buffer.length,
      colors: colors.size,
      focus: scene.focus ?? [50, 50],
      focusLg: scene.focusLg ?? scene.focus ?? [50, 50],
      transparent: Boolean(scene.cutout),
    }
    console.log(
      `${scene.name}.webp  cuadrícula ${img.width}×${img.height}  archivo ${width}×${height}  ` +
        `${(buffer.length / 1024).toFixed(1)} KB  ${colors.size} colores`,
    )
  }

  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(
    path.join(OUT_DIR, 'palette.json'),
    `${JSON.stringify(
      palette.map((c) => hex(c.rgb)),
      null,
      2,
    )}\n`,
  )
  console.log(`Paleta compartida: ${palette.length} colores → src/assets/landscapes/palette.json`)
}

await main()

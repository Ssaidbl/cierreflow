/* global document, window, NodeFilter */
// Grabación de las 5 escenas en la app LOCAL con Playwright (celular 390×844, densidad 2). La pantalla se
// captura cuadro por cuadro con el screencast de Chromium (JPEG de alta calidad, con la hora de cada cuadro) y
// cada escena deja su inicio, su fin y sus acercamientos en un registro que usa compose.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { chromium } from '@playwright/test'

import { DEMO_STYLE, emojiFontStyle, installDemoOverlay } from './overlay.mjs'
import { isLocalUrl } from './local.mjs'

export const VIEWPORT = { width: 390, height: 844 }
export const DPR = 2
const EMOJI_PATH = '/__demo-video/emoji.ttf'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Ancho y alto de un JPEG (marcador SOF). */
export function jpegSize(bytes) {
  let i = 2
  while (i + 9 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1]
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) }
    }
    i += 2 + bytes.readUInt16BE(i + 2)
  }
  return null
}

/**
 * (En la página.) `window.__demoBusy()`: qué está cargando a la vista (skeleton, indicador girando, aviso emergente,
 * imagen sin cargar), o null si nada. Una escena no empieza a grabarse mientras haya algo.
 */
function installBusyCheck() {
  window.__demoBusy = () => {
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight
    }
    const el = [
      ...document.querySelectorAll(
        '[data-slot="skeleton"], .animate-pulse, .animate-spin, [aria-busy="true"], [data-sonner-toast]',
      ),
    ].find(visible)
    if (el) return el.outerHTML.slice(0, 200)
    const img = [...document.images].find((image) => !image.complete && visible(image))
    return img ? `imagen sin cargar: ${img.src.slice(0, 80)}` : null
  }
}

/**
 * (En la página, con `locator.evaluate`.) Plan de un acercamiento al elemento: escala y punto fijo (px CSS) para
 * zoompan. Nunca corta texto a lo ancho: toma el elemento, el texto y los campos que se ven encima (no lo que queda
 * detrás de un panel) dentro de la franja que se verá acercada, y baja la escala hasta que todo cabe con `margin` px a cada
 * lado. El elemento queda centrado en lo posible. null si no se puede acercar al menos 4 %.
 */
export function planZoom(
  el,
  { scale, width, height, margin, ignoreOutside = null, focus = null, include = null },
) {
  const box = el.getBoundingClientRect()
  /** Con `ignoreOutside` (p. ej. las columnas del tablero), no cuenta el texto de las otras: ya se ve cortado. */
  const ignored = (node) => {
    if (!ignoreOutside) return false
    const owner = (node.nodeType === 1 ? node : node.parentElement)?.closest(ignoreOutside)
    return !!owner && !owner.contains(el)
  }
  /** Punto fijo en un eje para que [start, end] quede dentro de [margin, view - margin] y centrado si se puede. */
  const anchor = (start, end, view, z) => {
    const lo = (end * z - (view - margin)) / (z - 1)
    const hi = (start * z - margin) / (z - 1)
    const centered = (((start + end) / 2) * z - view / 2) / (z - 1)
    // Si no cabe a lo alto, se muestra desde arriba.
    const p = lo <= hi ? Math.max(lo, Math.min(hi, centered)) : hi
    return Math.max(0, Math.min(view, p))
  }
  const onTop = (node, x, y) => {
    const hit = document.elementFromPoint(x, y)
    const owner = node.nodeType === 1 ? node : node.parentElement
    return !!hit && !!owner && (owner === hit || owner.contains(hit) || hit.contains(owner))
  }
  /**
   * Con `focus` solo cuenta el elemento acercado ("box": su caja con bordes; "text": su texto y sus campos): lo
   * que lo rodea puede salir del cuadro, como en un acercamiento de cámara. Sin `focus`, todo el texto visible.
   */
  const focusExtents = () => {
    if (focus === 'box') return { left: Math.max(0, box.left), right: Math.min(width, box.right) }
    let left = Infinity
    let right = -Infinity
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim()) continue
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.width < 1) continue
        left = Math.min(left, Math.max(0, rect.left))
        right = Math.max(right, Math.min(width, rect.right))
      }
    }
    for (const field of el.querySelectorAll('input, textarea, select, button, [role="combobox"]')) {
      const rect = field.getBoundingClientRect()
      left = Math.min(left, Math.max(0, rect.left))
      right = Math.max(right, Math.min(width, rect.right))
    }
    // `include`: otros elementos que también deben verse completos (p. ej. "3 oportunidades ganadas").
    for (const extra of include ? document.querySelectorAll(include) : []) {
      const rect = extra.getBoundingClientRect()
      left = Math.min(left, Math.max(0, rect.left))
      right = Math.max(right, Math.min(width, rect.right))
    }
    return right > left
      ? { left, right }
      : { left: Math.max(0, box.left), right: Math.min(width, box.right) }
  }
  /** Extremos izquierdo y derecho del texto visible entre y0 y y1. */
  const extents = (y0, y1) => {
    if (focus) return focusExtents()
    let left = Infinity
    let right = -Infinity
    const take = (node, rect) => {
      if (rect.width < 1 || rect.height < 1 || rect.bottom < y0 || rect.top > y1) return
      if (ignored(node)) return
      const cx = Math.max(1, Math.min(width - 1, rect.left + rect.width / 2))
      const cy = Math.max(1, Math.min(height - 1, rect.top + rect.height / 2))
      if (!onTop(node, cx, cy)) return
      left = Math.min(left, Math.max(0, rect.left))
      right = Math.max(right, Math.min(width, rect.right))
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement?.closest('#__demo-layer')) continue
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) take(node, rect)
    }
    for (const field of document.querySelectorAll(
      'input, textarea, select, button, [role="combobox"]',
    )) {
      take(field, field.getBoundingClientRect())
    }
    // El elemento acercado cabe completo a lo ancho (con sus bordes), no solo su texto.
    left = Math.min(left, Math.max(0, box.left))
    right = Math.max(right, Math.min(width, box.right))
    return { left, right }
  }
  let z = scale
  let px = width / 2
  let py = height / 2
  for (let i = 0; i < 6; i += 1) {
    py = anchor(box.top, box.bottom, height, z)
    const y0 = py - py / z
    const y1 = py + (height - py) / z
    const { left, right } = extents(y0, y1)
    if (!(right > left)) break
    const fit = Math.min(scale, (width - 2 * margin) / (right - left))
    px = anchor(left, right, width, Math.max(fit, 1.0001))
    if (fit >= z - 0.001) break
    z = fit
  }
  if (z < 1.04) return null
  return { scale: Number(z.toFixed(3)), x: Number(px.toFixed(1)), y: Number(py.toFixed(1)) }
}

/** Pseudoaleatorio con semilla: el ritmo al escribir varía, pero igual en cada corrida. */
function random(seed) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

export async function recordScenes({
  baseUrl,
  organizationId,
  email,
  password,
  config,
  workDir,
  emojiFont,
  log,
}) {
  const framesDir = join(workDir, 'frames')
  mkdirSync(framesDir, { recursive: true })
  // Sin esta bandera el screencast entrega cuadros de 390×844 aunque la página tenga densidad 2.
  const browser = await chromium.launch({ args: [`--force-device-scale-factor=${DPR}`] })
  try {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DPR,
      isMobile: true,
      hasTouch: true,
      locale: 'es-MX',
      timezoneId: 'America/Mexico_City',
      serviceWorkers: 'block',
      reducedMotion: 'no-preference',
    })
    // Solo la app local y Supabase local. Todo lo demás (incluido wa.me) se bloquea.
    const blocked = new Set()
    await context.route('**/*', async (route) => {
      const url = route.request().url()
      if (emojiFont && new URL(url).pathname === EMOJI_PATH) {
        return route.fulfill({ path: emojiFont, contentType: 'font/ttf' })
      }
      if (isLocalUrl(url)) return route.continue()
      blocked.add(new URL(url).origin)
      return route.abort('blockedbyclient')
    })
    // Hora (ms, el mismo reloj que las escenas) de cada toque y cada tecla, para sincronizar los efectos.
    const events = []
    await context.exposeBinding('__demoEvent', (_source, type, at) => {
      if (type === 'tap' || type === 'key') events.push({ type, at: Number(at) || Date.now() })
    })
    const css = DEMO_STYLE + (emojiFont ? emojiFontStyle(`${baseUrl}${EMOJI_PATH}`) : '')
    await context.addInitScript(installDemoOverlay, css)
    await context.addInitScript(() => {
      window.open = () => null
    })
    await context.addInitScript(installBusyCheck)

    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    const base = `${baseUrl}/app/${organizationId}`

    // Inicio de sesión (no se graba).
    await page.goto(`${baseUrl}/login`)
    await page.getByLabel('Correo').fill(email)
    await page.getByLabel('Contraseña').fill(password)
    await page.getByRole('button', { name: 'Iniciar sesión' }).click()
    await page.waitForURL(new RegExp(`/app/${organizationId}$`))
    await page.getByTestId('dashboard-sales-amount').waitFor()

    // Screencast: cada cuadro con su hora (ms); el mismo reloj que las marcas de las escenas y los eventos.
    const frames = []
    const writes = []
    const cdp = await context.newCDPSession(page)
    let frameSize = null
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      // Hora en que Chromium pintó el cuadro (no la de llegada, que va ~80 ms atrás): así un toque, que se anota
      // con la hora de la página, suena justo cuando aparece su círculo.
      const swap = (metadata?.timestamp ?? NaN) * 1000
      const arrived = Date.now()
      const at = Math.max(
        frames.at(-1)?.at ?? 0,
        Number.isFinite(swap) && Math.abs(arrived - swap) < 2000 ? swap : arrived,
      )
      const file = `f${String(frames.length).padStart(6, '0')}.jpg`
      const bytes = Buffer.from(data, 'base64')
      frameSize ??= jpegSize(bytes)
      frames.push({ file, at })
      writes.push(writeFile(join(framesDir, file), bytes))
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 88,
      maxWidth: VIEWPORT.width * DPR,
      maxHeight: VIEWPORT.height * DPR,
      everyNthFrame: 1,
    })

    const scenes = []
    const pick = random(20261120)
    /**
     * Antes de grabar una escena: nada cargando a la vista (skeletons, indicadores girando, avisos) y las imágenes
     * y fuentes listas. Si en 10 s no se calma, se avisa y se graba igual (la hoja de contacto lo mostrará).
     */
    const settle = async (key) => {
      try {
        await page.waitForFunction(() => !window.__demoBusy(), null, { timeout: 10_000 })
      } catch {
        log(
          `  ⚠ La escena "${key}" empezó con algo cargando: ${await page.evaluate(() => window.__demoBusy())}`,
        )
      }
      await page.evaluate(() => document.fonts.ready)
    }
    const runScene = async (key, seconds, prepare, act) => {
      await prepare()
      await settle(key)
      await sleep(600)
      const scene = { key, seconds, start: Date.now(), zooms: [], marks: {} }
      const at = async (second) => {
        const wait = scene.start + second * 1000 - Date.now()
        if (wait > 0) await sleep(wait)
      }
      const now = () => (Date.now() - scene.start) / 1000
      /**
       * Acercamiento a un elemento, de `from` a `to` segundos, sin cortar texto: la escala baja hasta que todo el
       * texto visible en la franja acercada (lo que está encima, no lo que queda detrás de un panel) cabe a lo
       * ancho, con un margen. El elemento queda centrado en lo posible. Si no se puede acercar al menos 4 %, no se
       * acerca.
       */
      /** `options`: { ignoreOutside, focus } (ver planZoom). */
      const zoom = async (locator, from, to, scale, options = {}) => {
        const plan = await locator.evaluate(planZoom, {
          scale,
          ...VIEWPORT,
          margin: 8,
          ignoreOutside: options.ignoreOutside ?? null,
          focus: options.focus ?? null,
          include: options.include ?? null,
        })
        if (!plan) return
        scene.zooms.push({ from, to, ...plan })
      }
      const type = async (text) => {
        for (const char of text) {
          await page.keyboard.type(char)
          await sleep(char === ' ' ? 120 + pick() * 90 : 55 + pick() * 70)
        }
      }
      /** Anota un efecto en este instante ("ding", "coin"). */
      const sound = (kind) => events.push({ type: kind, at: Date.now() })
      await act({ at, now, zoom, type, sound, mark: (name) => (scene.marks[name] = now()) })
      // Sin duración fija (null), la escena termina cuando termina su acción (un corte justo después de un toque).
      if (seconds !== null) await at(seconds)
      scene.end = Date.now()
      if (seconds === null) scene.seconds = (scene.end - scene.start) / 1000
      const extra = (scene.end - scene.start) / 1000 - scene.seconds
      if (extra > 0.05) log(`  ⚠ La escena "${key}" duró ${extra.toFixed(2)} s de más.`)
      scenes.push(scene)
    }

    const tapOn = (locator) => locator.tap()

    const BOARD = '[aria-label="Tablero de oportunidades"]'
    const COLUMN = `${BOARD} ol > li`
    const firstStage = config.etapas?.abiertas[0] ?? 'Nuevo'
    const boardReady = async () => {
      await page.goto(`${base}/oportunidades`)
      await page.getByRole('list', { name: `Oportunidades en ${firstStage}` }).waitFor()
      await page.getByText(config.oportunidades[0].titulo).first().waitFor()
    }
    /** scrollLeft del tablero que deja la columna de `stage` al inicio (con el mismo margen que la primera). */
    const columnLeft = (stage) =>
      page.evaluate((name) => {
        const scroller = document.querySelector('[aria-label="Tablero de oportunidades"]')
        const heading = [...(scroller?.querySelectorAll('h2') ?? [])].find(
          (h) => h.textContent.trim() === name,
        )
        const column = heading?.closest('li')
        const first = scroller?.querySelector('ol > li')
        if (!scroller || !column || !first) return null
        const pad =
          first.getBoundingClientRect().left -
          scroller.getBoundingClientRect().left +
          scroller.scrollLeft
        return (
          scroller.scrollLeft +
          column.getBoundingClientRect().left -
          scroller.getBoundingClientRect().left -
          pad
        )
      }, stage)
    /** Desliza el tablero (con el dedo visible) hasta la columna de `stage`. */
    const swipeTo = async (stage, ms = 1100) => {
      const left = await columnLeft(stage)
      if (left === null) throw new Error(`No encontré la columna "${stage}" en el tablero.`)
      await page.evaluate(
        ([l, t]) => window.__demo.swipe('[aria-label="Tablero de oportunidades"]', l, t),
        [left, ms],
      )
    }
    /** Encabezado (nombre, cuántas y total) de la columna de `stage`. */
    const columnHeader = (stage) =>
      page
        .locator(`${COLUMN} section`, {
          has: page.getByRole('heading', { name: stage, exact: true }),
        })
        .locator('header')

    if (config.historia === 'cotizaciones') {
      await recordQuoteStory({
        page,
        base,
        config,
        runScene,
        tapOn,
        boardReady,
        columnLeft,
        swipeTo,
        columnHeader,
        COLUMN,
      })
    } else {
      // 1) Inicio: "Hola… · Así va GT Body Shop".
      await runScene(
        'inicio',
        8,
        async () => {
          await page.goto(base)
          await page.getByTestId('dashboard-sales-amount').waitFor()
        },
        async ({ zoom }) => {
          const title = page.getByRole('heading', { level: 1 }).first()
          await zoom(title.locator('xpath=..'), 1.2, 6.6, 1.35)
        },
      )

      // 2) Tablero: las 4 oportunidades, deslizando de columna en columna.
      const stagesWithLeads = [...new Set(config.oportunidades.map((op) => op.etapa))]
      await runScene('tablero', 12, boardReady, async ({ at, sound }) => {
        const order = await page.evaluate(() =>
          [...document.querySelectorAll('[aria-label^="Oportunidades en "]')].map((el) =>
            el.getAttribute('aria-label').replace('Oportunidades en ', ''),
          ),
        )
        const targets = stagesWithLeads
          .filter((stage) => order.includes(stage))
          .sort((a, b) => order.indexOf(a) - order.indexOf(b))
          .slice(1)
        const plan = [1.6, 5.0, 8.4]
        for (const [index, stage] of targets.slice(0, plan.length).entries()) {
          await at(plan[index])
          const left = await columnLeft(stage)
          if (left !== null) {
            await page.evaluate(
              ([l]) => window.__demo.swipe('[aria-label="Tablero de oportunidades"]', l, 1300),
              [left],
            )
            // Moneda al llegar a la oportunidad ganada.
            if (stage === config.etapaGanada) sound('coin')
          }
        }
      })

      // 3) Agregar rápido: un cliente nuevo escrito a velocidad humana.
      const nuevo = config.nuevoCliente
      await runScene('agregar', 12, boardReady, async ({ at, zoom, type }) => {
        await at(0.7)
        await tapOn(page.getByRole('button', { name: 'Agregar rápido' }))
        const sheet = page.getByRole('dialog', { name: 'Agregar rápido' })
        await sheet.getByLabel('Nombre').waitFor()
        await sleep(450)
        await zoom(sheet, 1.6, 10.2, 1.12)
        await tapOn(sheet.getByLabel('Nombre'))
        await sleep(250)
        await type(nuevo.nombre)
        await tapOn(sheet.getByLabel('Teléfono'))
        await sleep(250)
        await type(nuevo.telefono)
        await tapOn(sheet.getByLabel('¿Qué le interesa?'))
        await sleep(250)
        await type(nuevo.servicio)
        if (nuevo.valor) {
          await tapOn(sheet.getByLabel('Valor estimado (opcional)'))
          await sleep(250)
          await type(String(nuevo.valor))
        }
        await sleep(350)
        await tapOn(sheet.getByRole('button', { name: 'Agregar', exact: true }))
        await sheet.waitFor({ state: 'hidden' })
        await page.getByText(nuevo.servicio).first().waitFor()
      })

      // 4) Seguimientos → la oportunidad vencida → Enviar WhatsApp → plantilla → mensaje listo.
      const vencida = config.oportunidades.find((op) => op.abrir)
      await runScene(
        'seguimientos',
        15,
        async () => {
          await page.goto(`${base}/seguimientos`)
          await page.getByRole('list', { name: 'Oportunidades pendientes' }).waitFor()
          await page.getByText(vencida.titulo).first().waitFor()
        },
        async ({ at, zoom, mark, sound }) => {
          const row = page.locator('li', { hasText: vencida.titulo }).first()
          await zoom(row, 1.0, 4.4, 1.3)
          await at(4.9)
          mark('whatsapp')
          await tapOn(row.getByRole('button', { name: `Enviar WhatsApp a ${vencida.cliente}` }))
          const sheet = page.getByRole('dialog', {
            name: new RegExp(`^Enviar WhatsApp a ${vencida.cliente.split(' ')[0]}`),
          })
          const template = sheet.getByLabel('Plantilla')
          await template.waitFor()
          await at(6.4)
          await tapOn(template)
          const option = page.getByRole('option', { name: config.plantilla.nombre })
          await option.waitFor()
          await at(7.6)
          await tapOn(option)
          const message = sheet.getByLabel('Mensaje')
          await page.waitForFunction(
            (selector) => (document.getElementById(selector)?.value ?? '').length > 20,
            await message.getAttribute('id'),
          )
          sound('ding') // la vista previa del mensaje ya está lista
          await zoom(message, 8.3, 11.6, 1.22)
          const open = sheet.getByRole('link', { name: /^Abrir WhatsApp/ })
          await open.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }))
          await at(11.9)
          await open.evaluate((el) => window.__demo.highlight(el, 3600))
          await zoom(open, 12.2, 15.6, 1.25)
        },
      )

      // 5) Inicio: lo vendido en el mes.
      await runScene(
        'ventas',
        8,
        async () => {
          await page.goto(base)
          await page.getByTestId('dashboard-sales-amount').waitFor()
        },
        async ({ zoom, at, sound }) => {
          const sales = page.getByTestId('dashboard-sales')
          await sales.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }))
          await at(1.0)
          await zoom(sales, 1.2, 8.6, 1.3)
          await at(1.3)
          sound('coin') // las ventas del mes quedan a la vista (y empieza el acercamiento)
        },
      )
    }

    await sleep(300)
    await cdp.send('Page.stopScreencast')
    await Promise.all(writes)
    await context.close()

    if (blocked.size > 0) log(`  Peticiones bloqueadas (no locales): ${[...blocked].join(', ')}`)
    if (!frameSize) throw new Error('El screencast no entregó cuadros.')
    const timeline = { frames, scenes, events, endAt: Date.now(), frameSize, viewport: VIEWPORT }
    writeFileSync(join(workDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
    return timeline
  } finally {
    await browser.close()
  }
}

/**
 * Historia "cotizaciones" (5 escenas grabadas; el problema y el cierre son imágenes de compose.mjs):
 * agregar → tablero con el dinero por etapa → Seguimientos + WhatsApp → mover una a la ganada → ventas en Inicio.
 * Los tiempos (segundos dentro de cada escena) dejan una pausa breve después de cada acción importante. Los
 * acercamientos van al monto, al total o al botón ("focus"): lo que los rodea puede salir del cuadro.
 */
async function recordQuoteStory({
  page,
  base,
  config,
  runScene,
  tapOn,
  boardReady,
  swipeTo,
  columnHeader,
  COLUMN,
}) {
  const openStages = config.etapas?.abiertas ?? [
    'Nuevo',
    'Contactado',
    'Cotización enviada',
    'Negociación',
  ]
  const nuevo = config.nuevoCliente
  const ganar = config.oportunidades.find((op) => op.ganar)
  const abrir = config.oportunidades.find((op) => op.abrir)
  const wonStage = config.etapaGanada
  const column = { ignoreOutside: COLUMN, focus: 'box' }
  const pause = (ms) => page.waitForTimeout(ms)
  /** Baja la página hasta que el resumen ("N oportunidades activas por $…") queda arriba: los acercamientos del
   * tablero ya no cortan el título ni la descripción de la página. */
  const summaryOnTop = (behavior = 'instant') =>
    page
      .getByText(/oportunidades? activas? por/)
      .first()
      .evaluate((el, how) => {
        window.scrollTo({
          top: window.scrollY + el.getBoundingClientRect().top - 14,
          behavior: how,
        })
      }, behavior)
  const centerOnPage = (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect()
      window.scrollTo({
        top: window.scrollY + r.top + r.height / 2 - window.innerHeight / 2,
        behavior: 'smooth',
      })
    })

  // b) Registrar una cotización en segundos, desde el celular. La escena se corta justo después de tocar
  // "Agregar" (mientras el panel se cierra, la app muestra un instante el aviso de contacto repetido con el nombre
  // recién guardado); la siguiente muestra la tarjeta ya en su etapa.
  await runScene('agregar', null, boardReady, async ({ at, zoom, type, now }) => {
    await at(0.7)
    await tapOn(page.getByRole('button', { name: 'Agregar rápido' }))
    const sheet = page.getByRole('dialog', { name: 'Agregar rápido' })
    await sheet.getByLabel('Nombre').waitFor()
    await pause(400)
    await tapOn(sheet.getByLabel('Nombre'))
    await pause(220)
    await type(nuevo.nombre)
    await pause(200)
    await tapOn(sheet.getByLabel('Teléfono'))
    await pause(220)
    await type(nuevo.telefono)
    await pause(200)
    const interest = sheet.getByLabel('¿Qué le interesa?')
    const zoomFrom = now()
    await tapOn(interest)
    await pause(220)
    await type(nuevo.servicio)
    await pause(200)
    const value = sheet.getByLabel('Valor estimado (opcional)')
    await tapOn(value)
    await pause(220)
    await type(String(nuevo.valor))
    await pause(500)
    // Lo que le interesa y el monto, más de cerca mientras se escriben.
    await zoom(value, zoomFrom, now() + 0.6, 1.18, { focus: 'box' })
    await tapOn(sheet.getByRole('button', { name: 'Agregar', exact: true }))
    await pause(300)
  })
  await runScene(
    'agregado',
    3.4,
    async () => {
      await page.getByRole('dialog', { name: 'Agregar rápido' }).waitFor({ state: 'hidden' })
      const card = page
        .getByRole('list', { name: `Oportunidades en ${openStages[0]}` })
        .locator('li', { hasText: nuevo.servicio })
      await card.waitFor()
      // La tarjeta nueva abajo, completa; arriba se ve el resumen y la otra tarjeta (sin espacio vacío debajo).
      await card.evaluate((el) => {
        const r = el.getBoundingClientRect()
        window.scrollTo({ top: Math.max(0, window.scrollY + r.bottom - window.innerHeight + 16) })
      })
    },
    async ({ zoom }) => {
      // La tarjeta nueva con su monto, ya en su etapa.
      const card = page
        .getByRole('list', { name: `Oportunidades en ${openStages[0]}` })
        .locator('li', { hasText: nuevo.servicio })
      await zoom(card, 0.2, 3.4, 1.3, column)
    },
  )

  // c) El tablero: cuánto hay en juego y cuánto en cada etapa.
  const boardFromSummary = async () => {
    await boardReady()
    await summaryOnTop()
  }
  await runScene('tablero', 13, boardFromSummary, async ({ at, zoom }) => {
    const summary = page.getByText(/oportunidades? activas? por/).first()
    await zoom(summary, 0.4, 2.9, 1.35, { focus: 'text' })
    await zoom(columnHeader(openStages[0]), 3.1, 4.7, 1.35, column)
    for (const [index, stage] of openStages.slice(1, 3).entries()) {
      const start = 5.0 + index * 4.1
      await at(start)
      await swipeTo(stage, 1000)
      await zoom(columnHeader(stage), start + 1.5, start + 3.9, 1.35, column)
    }
  })

  // d) + e) Seguimientos pendientes → Enviar WhatsApp → plantilla → mensaje listo.
  await runScene(
    'seguimientos',
    17.5,
    async () => {
      await page.goto(`${base}/seguimientos`)
      await page.getByRole('list', { name: 'Oportunidades pendientes' }).waitFor()
      await page.getByText(abrir.titulo).first().waitFor()
    },
    async ({ at, zoom, mark, sound }) => {
      // Primero el título de la página; luego baja a las oportunidades pendientes.
      await at(0.7)
      await page.locator('section[aria-labelledby="follow-ups-leads"]').evaluate((el) => {
        window.scrollTo({
          top: window.scrollY + el.getBoundingClientRect().top - 12,
          behavior: 'smooth',
        })
      })
      const row = page.locator('li', { hasText: abrir.titulo }).first()
      // El acercamiento se calcula cuando la página ya dejó de desplazarse.
      await at(1.7)
      await zoom(row, 1.9, 5.9, 1.3, { focus: 'box' })
      await at(6.3)
      mark('whatsapp')
      await tapOn(row.getByRole('button', { name: `Enviar WhatsApp a ${abrir.cliente}` }))
      const sheet = page.getByRole('dialog', {
        name: new RegExp(`^Enviar WhatsApp a ${(abrir.nombre ?? abrir.cliente).split(' ')[0]}`),
      })
      const template = sheet.getByLabel('Plantilla')
      await template.waitFor()
      await at(7.6)
      await tapOn(template)
      const option = page.getByRole('option', { name: config.plantilla.nombre })
      await option.waitFor()
      await at(8.7)
      await tapOn(option)
      const message = sheet.getByLabel('Mensaje')
      await page.waitForFunction(
        (selector) => (document.getElementById(selector)?.value ?? '').length > 20,
        await message.getAttribute('id'),
      )
      sound('ding')
      await zoom(message, 9.4, 13.4, 1.25, { focus: 'box' })
      const open = sheet.getByRole('link', { name: /^Abrir WhatsApp/ })
      await open.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }))
      await at(13.7)
      await open.evaluate((el) => window.__demo.highlight(el, 3800))
      await zoom(open, 13.9, 17.5, 1.3, { focus: 'box' })
    },
  )

  // f) Una cotización pasa a la ganada: el total de esa columna sube.
  await runScene(
    'ganar',
    12,
    async () => {
      await boardReady()
      // Empieza en la columna ganada (sin animación), para ver su total antes.
      await page.evaluate(
        ([selector, name]) => {
          const scroller = document.querySelector(selector)
          const heading = [...scroller.querySelectorAll('h2')].find(
            (h) => h.textContent.trim() === name,
          )
          const first = scroller.querySelector('ol > li')
          scroller.scrollLeft = heading.closest('li').offsetLeft - first.offsetLeft
        },
        ['[aria-label="Tablero de oportunidades"]', wonStage],
      )
      await summaryOnTop()
    },
    async ({ at, zoom, sound, now }) => {
      await zoom(columnHeader(wonStage), 0.3, 2.5, 1.35, column)
      await at(2.7)
      await swipeTo(ganar.etapa, 1000)
      const card = page
        .getByRole('list', { name: `Oportunidades en ${ganar.etapa}` })
        .locator('li', { hasText: ganar.titulo })
      const select = card.getByRole('combobox', { name: `Mover "${ganar.titulo}" a otra etapa` })
      await centerOnPage(card)
      await pause(700)
      // La tarjeta y su "Mover a…" de cerca, con tiempo para leer el monto antes y después del toque.
      await zoom(card, now(), 6.5, 1.3, column)
      await at(5.0)
      await tapOn(select)
      const option = page.getByRole('option', { name: wonStage, exact: true })
      await option.waitFor()
      await at(6.0)
      await tapOn(option)
      await card.waitFor({ state: 'detached' })
      await at(6.8)
      await summaryOnTop('smooth')
      await swipeTo(wonStage, 1000)
      await page
        .getByRole('list', { name: `Oportunidades en ${wonStage}` })
        .getByText(ganar.titulo)
        .waitFor()
      sound('coin')
      await zoom(columnHeader(wonStage), now(), 12, 1.35, column)
    },
  )

  // f) (sigue) En Inicio, lo vendido ya cuenta la nueva venta.
  await runScene(
    'ventas',
    6,
    async () => {
      await page.goto(base)
      await page.getByTestId('dashboard-sales-amount').waitFor()
      await page.getByTestId('dashboard-sales').evaluate((el) => {
        const r = el.getBoundingClientRect()
        window.scrollTo({ top: window.scrollY + r.top - 4 })
      })
    },
    async ({ zoom, at, sound }) => {
      const header = page.getByTestId('dashboard-sales').locator('[data-slot="card-header"]')
      await zoom(header, 0.4, 6, 1.5, {
        focus: 'text',
        include: '[data-testid="dashboard-sales"] [data-slot="card-content"] > :first-child',
      })
      await at(0.7)
      sound('coin')
    },
  )
}

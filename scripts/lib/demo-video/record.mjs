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
export function planZoom(el, { scale, width, height, margin }) {
  const box = el.getBoundingClientRect()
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
  /** Extremos izquierdo y derecho del texto visible entre y0 y y1. */
  const extents = (y0, y1) => {
    let left = Infinity
    let right = -Infinity
    const take = (node, rect) => {
      if (rect.width < 1 || rect.height < 1 || rect.bottom < y0 || rect.top > y1) return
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
      const zoom = async (locator, from, to, scale) => {
        const plan = await locator.evaluate(planZoom, { scale, ...VIEWPORT, margin: 8 })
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
      await at(seconds)
      scene.end = Date.now()
      const extra = (scene.end - scene.start) / 1000 - seconds
      if (extra > 0.05) log(`  ⚠ La escena "${key}" duró ${extra.toFixed(2)} s de más.`)
      scenes.push(scene)
    }

    const tapOn = (locator) => locator.tap()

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
    const firstStage = config.etapas?.abiertas[0] ?? 'Nuevo'
    const boardReady = async () => {
      await page.goto(`${base}/oportunidades`)
      await page.getByRole('list', { name: `Oportunidades en ${firstStage}` }).waitFor()
      await page.getByText(config.oportunidades[0].titulo).first().waitFor()
    }
    const stagesWithLeads = [...new Set(config.oportunidades.map((op) => op.etapa))]
    await runScene('tablero', 12, boardReady, async ({ at, sound }) => {
      const columnLeft = (stage) =>
        page.evaluate((name) => {
          const scroller = document.querySelector('[aria-label="Tablero de oportunidades"]')
          const list = document.querySelector(`[aria-label="Oportunidades en ${name}"]`)
          const column = list?.closest('li')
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
    const vencida = config.oportunidades.find((op) => op.seguimiento === 'vencido')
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

import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'

import { signIn } from './support/helpers'

// Sistema de diseño (docs/DESIGN.md): el texto que va sobre un paisaje debe cumplir WCAG AA (4.5:1) contra
// CADA pixel que tiene detrás, y los paisajes son decorativos y se ven pixelados.

type TextBox = { x: number; y: number; width: number; height: number; color: string; text: string }

const luminance = ([r = 0, g = 0, b = 0]: (number | undefined)[]) => {
  const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((value) => {
    const v = value / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

// Corre en el navegador. Va como texto porque las pruebas E2E no cargan los tipos del DOM (support/helpers.ts).
const TEXT_BOXES = `(selector) => {
  const root = document.querySelector(selector)
  if (!root) throw new Error('No existe ' + selector)
  const out = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const parent = node.parentElement
    if (!node.textContent.trim() || !parent) continue
    const style = getComputedStyle(parent)
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      if (rect.width === 0 || rect.height === 0) continue
      out.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: style.color, text: node.textContent.trim() })
    }
  }
  return out
}`

const horizontalOverflow = (page: Page) =>
  page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')

/** Peor contraste entre el texto de `selector` y el paisaje que tiene detrás (con el texto oculto). */
async function worstContrastOverScene(page: Page, selector: string) {
  await page.evaluate('document.fonts.ready.then(() => true)')
  // Sin esto se mediría contra el fondo si el paisaje todavía no se pinta (daría por bueno cualquier texto).
  await page.waitForFunction(
    `[...document.querySelectorAll('img[data-scene]')].every((img) => img.complete && img.naturalWidth > 0)`,
  )
  await page.evaluate(
    `Promise.all([...document.querySelectorAll('img[data-scene]')].map((img) => img.decode())).then(() => true)`,
  )
  const boxes = await page.evaluate<TextBox[]>(`(${TEXT_BOXES})(${JSON.stringify(selector)})`)
  expect(boxes.length).toBeGreaterThan(0)

  await page.addStyleTag({ content: `${selector} { visibility: hidden !important; }` })
  const shot = await page.screenshot()
  await page.addStyleTag({ content: `${selector} { visibility: visible !important; }` })
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })

  let worst = { ratio: Infinity, text: '' }
  // "Cielo azul limpio": azul intenso, sin el blanco ni el celeste de las nubes ni los verdes y grises.
  let notSky = 0
  for (const box of boxes) {
    const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(box.color)
    expect(rgb, `color de "${box.text}"`).not.toBeNull()
    const textLuminance = luminance([Number(rgb?.[1]), Number(rgb?.[2]), Number(rgb?.[3])])
    const x0 = Math.max(0, Math.floor(box.x))
    const y0 = Math.max(0, Math.floor(box.y))
    const x1 = Math.min(info.width, Math.ceil(box.x + box.width))
    const y1 = Math.min(info.height, Math.ceil(box.y + box.height))
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * info.channels
        const [r = 0, , b = 0] = [data[i], data[i + 1], data[i + 2]]
        const ratio = contrast(textLuminance, luminance([data[i], data[i + 1], data[i + 2]]))
        if (ratio < worst.ratio) worst = { ratio, text: box.text }
        if (!(b >= 200 && b - r >= 120)) notSky++
      }
    }
  }
  return { ...worst, notSky }
}

test.describe('login en escritorio: la frase va completa sobre cielo azul limpio', () => {
  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 1280, height: 720 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('/login')
      await expect(page.getByTestId('scene-text').getByText(/^Tus contactos/)).toBeVisible()
      const result = await worstContrastOverScene(page, '[data-testid="scene-text"]')
      expect(result.notSky, 'pixeles detrás del texto que no son cielo azul').toBe(0)
      expect(result.ratio).toBeGreaterThanOrEqual(4.5)
    })
  }
})

async function expectDecorativeScenes(page: Page) {
  const scenes = page.locator('img[data-scene]')
  await expect(scenes.first()).toBeVisible()
  for (const scene of await scenes.all()) {
    await expect(scene).toHaveAttribute('alt', '')
    await expect(scene).toHaveCSS('image-rendering', 'pixelated')
  }
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    for (const path of ['/login', '/registro']) {
      test(`${path}: el texto sobre el paisaje tiene contraste AA y no hay desborde`, async ({
        page,
      }) => {
        await page.goto(path)
        await expectDecorativeScenes(page)
        const worst = await worstContrastOverScene(page, '[data-testid="scene-text"]')
        expect(worst.ratio, `peor contraste en "${worst.text}"`).toBeGreaterThanOrEqual(4.5)
        expect(await horizontalOverflow(page)).toBe(0)
      })
    }

    test('crear tu negocio: el texto sobre el paisaje tiene contraste AA', async ({ page }) => {
      await signIn(page, 'member.a@example.com')
      await page.goto('/app/nuevo')
      await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
      await expectDecorativeScenes(page)
      const worst = await worstContrastOverScene(page, '[data-testid="scene-text"]')
      expect(worst.ratio, `peor contraste en "${worst.text}"`).toBeGreaterThanOrEqual(4.5)
      expect(await horizontalOverflow(page)).toBe(0)
    })
  })
}

test.describe('1280 px: tablas y tablero se leen completos', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('contactos: ningún nombre se parte en dos líneas y la tabla no se desplaza de lado', async ({
    page,
  }) => {
    await signIn(page, 'owner.a@example.com')
    await page.goto(`${new URL(page.url()).pathname}/contactos`)
    await expect(page.locator('tbody td:first-child a').first()).toBeVisible()
    // Un enlace en línea que se parte devuelve un rectángulo por renglón.
    const names = await page.evaluate<{ name: string; lines: number }[]>(
      `[...document.querySelectorAll('tbody td:first-child a')].map((link) => ({ name: link.textContent, lines: link.getClientRects().length }))`,
    )
    expect(names.length).toBeGreaterThan(0)
    for (const { name, lines } of names) expect(lines, `"${name}" ocupa ${lines} líneas`).toBe(1)
    expect(
      await page.evaluate<number>(
        `(() => { const table = document.querySelector('[data-slot="table-container"]'); return table.scrollWidth - table.clientWidth })()`,
      ),
    ).toBe(0)
  })

  test('Kanban: al menos 4 columnas completas y una pista de que hay más a la derecha', async ({
    page,
  }) => {
    await signIn(page, 'owner.a@example.com')
    await page.goto(`${new URL(page.url()).pathname}/oportunidades`)
    const board = page.getByRole('region', { name: 'Tablero de oportunidades' })
    await expect(page.locator('li[data-lead-id]').first()).toBeVisible()
    const boardBox = await board.boundingBox()
    if (!boardBox) throw new Error('No se ve el tablero')
    let complete = 0
    for (const column of await board.locator('[data-stage-id]').all()) {
      const box = await column.boundingBox()
      if (box && box.x >= boardBox.x - 1 && box.x + box.width <= boardBox.x + boardBox.width + 1) {
        complete += 1
      }
    }
    expect(complete).toBeGreaterThanOrEqual(4)

    const right = page.getByTestId('board-more-right')
    const left = page.getByTestId('board-more-left')
    await expect(right).toHaveAttribute('data-visible', 'true')
    await expect(right).toHaveCSS('opacity', '1')
    await expect(left).toHaveAttribute('data-visible', 'false')
    // Al llegar al final, la pista cambia de lado.
    await page.evaluate(
      `(() => { const board = document.querySelector('[aria-label="Tablero de oportunidades"]'); board.scrollTo({ left: board.scrollWidth }) })()`,
    )
    await expect(right).toHaveAttribute('data-visible', 'false')
    await expect(left).toHaveAttribute('data-visible', 'true')
  })
})

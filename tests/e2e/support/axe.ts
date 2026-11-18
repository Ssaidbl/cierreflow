import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

// Escaneo de accesibilidad con axe-core (decisión del usuario, 2026-11-18): WCAG 2.0, 2.1 y 2.2, niveles A y
// AA. La suite falla con cualquier violación "serious" o "critical" (ROADMAP sesión 9, criterio 1); las
// "moderate" y "minor" también se corrigen cuando aparecen (ver docs/PROGRESS.md).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

export type AxeFinding = { screen: string; rule: string; impact: string; targets: string[] }

/** Violaciones de axe en la página actual, ya resumidas (regla, impacto y hasta 5 elementos). */
export async function axeFindings(
  page: Page,
  screen: string,
  disableRules: string[] = [],
): Promise<AxeFinding[]> {
  // Espera a que no haya skeletons: se mide la pantalla con sus datos, no la de carga.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
  // Y a que terminen las animaciones de entrada (paneles y menús con fundido): a media animación el texto
  // todavía es semitransparente y axe mediría un contraste que nadie ve. Las infinitas no se esperan.
  // (expect.poll + evaluate: `waitForFunction` con texto usa eval y la CSP de la app lo bloquea).
  await expect
    .poll(() =>
      page.evaluate<boolean>(
        `document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity)`,
      ),
    )
    .toBe(true)
  let builder = new AxeBuilder({ page }).withTags(TAGS)
  if (disableRules.length > 0) builder = builder.disableRules(disableRules)
  const results = await builder.analyze()
  return results.violations.map((violation) => ({
    screen,
    rule: violation.id,
    impact: violation.impact ?? 'unknown',
    targets: violation.nodes.slice(0, 5).map((node) => node.target.join(' ')),
  }))
}

/** Falla si hay violaciones "serious" o "critical"; devuelve todas para el reporte. */
export async function expectAccessible(
  page: Page,
  screen: string,
  disableRules: string[] = [],
): Promise<AxeFinding[]> {
  const findings = await axeFindings(page, screen, disableRules)
  const blocking = findings.filter((f) => f.impact === 'serious' || f.impact === 'critical')
  // soft: escanea todas las pantallas aunque una falle, y la prueba falla al final con todas juntas.
  expect.soft(blocking, `Accesibilidad en "${screen}"`).toEqual([])
  return findings
}

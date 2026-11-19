// Lógica de scripts/check-worker-observability.mjs, aparte para probarla (tests/config/worker-observability.test.ts).

/** JSONC → objeto: quita comentarios de línea completos y comas finales (el formato de wrangler.jsonc). */
export function parseJsonc(text) {
  return JSON.parse(
    text
      .split('\n')
      .map((line) => line.replace(/^(\s*)\/\/.*$/, '$1'))
      .join('\n')
      .replace(/,(\s*[}\]])/g, '$1'),
  )
}

/**
 * Compara la configuración de observability que tiene el Worker en Cloudflare con la de wrangler.jsonc.
 * Exige registros encendidos y sin invocation logs (IP, cabeceras y URL de cada petición), y traces como en
 * wrangler.jsonc. `remote` es `result.observability` de GET …/script-settings (null si nunca se aplicó).
 */
export function evaluateObservability(remote, expected) {
  return [
    {
      name: 'Observability encendido',
      ok: remote?.enabled === true,
      detail: `enabled=${remote?.enabled}`,
    },
    {
      name: 'Logs encendidos',
      ok: remote?.logs?.enabled === true,
      detail: `logs.enabled=${remote?.logs?.enabled}`,
    },
    {
      name: 'Invocation logs apagados (sin IP, cabeceras ni URL)',
      ok: remote?.logs?.invocation_logs === false,
      detail: `logs.invocation_logs=${remote?.logs?.invocation_logs}`,
    },
    {
      name: 'Traces como en wrangler.jsonc',
      ok: (remote?.traces?.enabled ?? false) === (expected?.traces?.enabled ?? false),
      detail: `traces.enabled=${remote?.traces?.enabled}`,
    },
  ]
}

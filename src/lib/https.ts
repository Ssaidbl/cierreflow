// HTTPS obligatorio (prompt original §4). En workers.dev, `http://` responde 200 y los archivos estáticos no
// pasan por el Worker (correrlo en cada petición gastaría las 100,000 diarias del plan gratuito), así que la
// SPA se cambia a HTTPS antes de pintar nada. No protege contra alguien que intercepte la primera respuesta:
// eso lo resuelve HSTS con dominio propio (ROADMAP, "Lanzamiento abierto", paso 6). En local (localhost) no aplica.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

type LocationLike = Pick<Location, 'protocol' | 'hostname' | 'href'>

/** La misma dirección con https:, o null si ya es HTTPS o es local. */
export function httpsRedirectTarget(location: LocationLike): string | null {
  if (location.protocol !== 'http:' || LOCAL_HOSTS.has(location.hostname)) return null
  return `https:${location.href.slice('http:'.length)}`
}

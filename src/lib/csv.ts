// Escritura de CSV para Excel, compartida por todas las descargas (filas con error de la importación, exportar
// datos). La lectura de CSV vive en src/features/contacts/import/csv.ts.

// Inyección de fórmulas (docs/SECURITY.md §7): un texto que empieza con = + - @ (o tabulador o retorno) Excel lo
// interpreta como fórmula al abrir el CSV. Se le antepone un apóstrofo para que quede como texto.
const FORMULA_START = /^[=+\-@\t\r]/

export function escapeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value
}

function csvCell(value: string): string {
  const safe = escapeFormula(value)
  return /[",\r\n;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/**
 * Filas → CSV para Excel: UTF-8 con BOM (sin él, Excel en Windows muestra mal los acentos), separado por comas
 * y con saltos de línea CRLF. Cada celda se protege contra fórmulas.
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

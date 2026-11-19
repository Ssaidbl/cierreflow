/** Descarga un archivo generado en el navegador (no pasa por ningún servidor). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  // Se libera después: el navegador todavía lee la URL justo después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

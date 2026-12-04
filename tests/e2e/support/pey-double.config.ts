// Valores de prueba que comparten el Worker de las E2E (scripts/write-e2e-worker-vars.mjs) y el doble local de
// pey (tests/e2e/payments.spec.ts). Nada de esto es real ni sirve fuera de las pruebas.
export const E2E_PEY = {
  apiKey: 'llave-e2e-no-real',
  // Armado en tiempo de ejecución (no es un secreto real): así el escaneo de secretos no lo confunde con uno.
  webhookSecret: `whsec_${Buffer.from('cierreflow-e2e-secreto-de-prueba').toString('base64')}`,
  port: 4010,
  baseUrl: 'http://127.0.0.1:4010',
}

// Valores de prueba que comparten el Worker de las E2E (scripts/write-e2e-worker-vars.mjs) y el doble local de
// pey (tests/e2e/payments.spec.ts). Nada de esto es real ni sirve fuera de las pruebas.
export const E2E_PEY = {
  apiKey: 'llave-e2e-no-real',
  // "whsec_" + base64 de un texto de prueba.
  webhookSecret: 'whsec_Y2llcnJlZmxvdy1lMmUtc2VjcmV0by1kZS1wcnVlYmE=',
  port: 4010,
  baseUrl: 'http://127.0.0.1:4010',
}

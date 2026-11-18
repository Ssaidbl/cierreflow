import { z } from 'zod'

// La CSP (public/_headers) no permite `eval`. Zod 4 prueba `new Function('')` para compilar sus validadores
// y el navegador reporta una violación de la CSP cada vez. Sin JIT, Zod valida igual, sin esa prueba.
// Debe ejecutarse antes del primer parse: lo importan main.tsx y env.ts (que valida al cargarse).
z.config({ jitless: true })

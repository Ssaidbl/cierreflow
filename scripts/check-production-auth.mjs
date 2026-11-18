// Comprueba desde fuera, solo con la API pública de Auth, que el piloto cerrado está bien configurado:
//   1. el registro público está cerrado (`disable_signup`);
//   2. el proveedor de correo sigue encendido: sin él nadie puede iniciar sesión (sesión 9B: `[auth.email]
//      enable_signup = false` lo apagó y el login respondía "email_provider_disabled");
//   3. registrarse por la API falla con `signup_disabled`;
//   4. iniciar sesión con una cuenta que no existe falla con `invalid_credentials`, no con "login desactivado".
// No crea cuentas ni usa datos reales: el correo de prueba es de @example.com y no existe.
//
// Uso: SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=<llave publicable> pnpm check:prod-auth
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_PUBLISHABLE_KEY
if (!url || !key) {
  console.error(
    'Faltan SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY (la llave publicable, nunca la secreta).',
  )
  process.exit(2)
}
if (/^sb_secret_/.test(key)) {
  console.error('Esa es la llave secreta. Usa la publicable.')
  process.exit(2)
}

const headers = { apikey: key, 'Content-Type': 'application/json' }
const probe = { email: 'comprobacion-piloto@example.com', password: 'NoExiste2026' }
const results = []
const check = (name, ok, detail) => results.push({ name, ok, detail })

const settings = await (await fetch(`${url}/auth/v1/settings`, { headers })).json()
check(
  'Registro público cerrado',
  settings.disable_signup === true,
  `disable_signup=${settings.disable_signup}`,
)
check(
  'Inicio de sesión con correo encendido',
  settings.external?.email === true,
  `external.email=${settings.external?.email}`,
)

const signup = await fetch(`${url}/auth/v1/signup`, {
  method: 'POST',
  headers,
  body: JSON.stringify(probe),
})
const signupBody = await signup.json()
check(
  'Registro por la API rechazado',
  signupBody.error_code === 'signup_disabled',
  `${signup.status} ${signupBody.error_code ?? ''}`,
)

const login = await fetch(`${url}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers,
  body: JSON.stringify(probe),
})
const loginBody = await login.json()
check(
  'Login disponible (cuenta inexistente → credenciales inválidas)',
  login.status === 400 && loginBody.error_code === 'invalid_credentials',
  `${login.status} ${loginBody.error_code ?? ''}`,
)

for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FALLA'} ${r.name} (${r.detail})`)
process.exit(results.every((r) => r.ok) ? 0 : 1)

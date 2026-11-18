# Operación del piloto cerrado

Guía paso a paso para quien administra CierreFlow durante el piloto. No hace falta saber programar: todo se hace en el **panel de Supabase**, en el navegador.

## 0. Qué es el piloto cerrado

- La app está en **https://cierreflow.cierreflow.workers.dev**.
- **Nadie puede crear una cuenta por su cuenta.** El registro público está apagado en Supabase, y la app lo explica y muestra tu contacto. Las cuentas las creas tú en el panel.
- **La app no envía correos durante el piloto.** No hay proveedor de correo: por eso las cuentas se crean ya confirmadas y las contraseñas olvidadas las restableces tú.
- El contacto que muestra la app (en el login, la portada, "recuperar contraseña" y el aviso de privacidad) se fija al compilar con `VITE_PILOT_CONTACT` y `VITE_PILOT_CONTACT_URL` (`DEPLOYMENT.md` §2).

**Enlaces que vas a usar:**
- Panel de usuarios: https://supabase.com/dashboard/project/dpqcnkhzsamtifyxiaux/auth/users
- Editor de SQL: https://supabase.com/dashboard/project/dpqcnkhzsamtifyxiaux/sql/new

**Contraseñas temporales:** al menos 8 caracteres, con letras y números (por ejemplo `Piloto-2026-xk4`). Usa una distinta para cada persona y mándala por un canal privado (WhatsApp o una llamada), nunca en un grupo.

## 1. Crear la cuenta de un negocio piloto

1. Abre el **panel de usuarios** (enlace de arriba).
2. Presiona **Add user** → **Create new user**.
3. Escribe el **correo** de la persona dueña del negocio y una **contraseña temporal**.
4. **Marca "Auto Confirm User".** Es indispensable: sin correo, la persona no podría confirmar su cuenta.
5. Presiona **Create user**. Aparece en la lista sin el aviso "Waiting for verification".
6. Mándale a la persona:
   - la dirección: https://cierreflow.cierreflow.workers.dev/login
   - su correo y su contraseña temporal
   - este mensaje: *"Al entrar, crea tu negocio y luego cambia tu contraseña en Mi perfil (sección 2)."*

Al entrar por primera vez, la app la lleva a **"Crea tu negocio"**: escribe el nombre y queda como **propietaria**. Cada cuenta puede ser propietaria de máximo 2 negocios. Su nombre aparece como su correo hasta que lo escriba en **Mi perfil**.

## 2. Cómo cambia la persona su contraseña (al entrar)

Pásale estos pasos:

1. Entra con tu correo y la contraseña temporal.
2. Abajo a la izquierda, toca tu nombre o correo → **Mi perfil**. En el celular, primero abre el menú con el botón de arriba a la izquierda.
3. En **Contraseña**, escribe la nueva dos veces (al menos 8 caracteres, con letras y números) y toca **Cambiar contraseña**.
4. Debe aparecer "Tu contraseña se actualizó."

**Si la persona lleva más de 24 horas con la sesión abierta**, la app le pide cerrar sesión y volver a entrar: es una protección por si alguien más usa su computadora. Toca **Cerrar sesión**, entra otra vez con su contraseña actual y repite el paso 3.

## 3. Restablecer una contraseña olvidada

La persona te escribe porque no recuerda su contraseña. **Antes de cambiarla, confirma que de verdad es ella**: que te escriba desde el correo o el teléfono que ya conoces.

1. Abre el **Editor de SQL** (enlace de arriba).
2. Pega esto, cambiando **solo** lo que está entre comillas: la contraseña temporal nueva y el correo de la persona.

   ```sql
   update auth.users
   set encrypted_password = extensions.crypt('Piloto-2026-xk4', extensions.gen_salt('bf')),
       updated_at = now()
   where email = lower(trim('correo.de.la.persona@ejemplo.com'));
   ```

3. Presiona **Run**. Debe decir **"Success. 1 row affected"** (o "UPDATE 1"). Si dice **0**, el correo no coincide: revisa cómo está escrito en el panel de usuarios.
4. Mándale la contraseña temporal por un canal privado y pídele que la cambie en **Mi perfil** (sección 2).

Esto quedó probado en la base local: con la contraseña temporal entra y con la anterior ya no.

## 4. Agregar a un empleado

Primero creas la cuenta del empleado y después el negocio lo invita.

1. **Tú:** crea la cuenta del empleado como en la sección 1, con su correo, una contraseña temporal y **"Auto Confirm User"**.
2. **El propietario o un administrador del negocio**, dentro de CierreFlow:
   1. **Equipo** → **Invitar a alguien**.
   2. En **Correo de la persona** escribe **el mismo correo** con el que creaste la cuenta y elige el **Rol**: **Miembro** o **Administrador**. Un administrador solo puede invitar miembros.
   3. Presiona **Crear enlace de invitación** y luego **Copiar enlace**.
   4. Manda el enlace al empleado por un canal privado. Vence en 7 días y sirve una sola vez.
3. **El empleado:**
   1. Abre el enlace → **Iniciar sesión** con su correo y la contraseña temporal.
   2. Presiona **Aceptar invitación**.
   3. Cambia su contraseña en **Mi perfil** (sección 2).

**Límite del plan:** cada negocio admite **3 personas**, contando al propietario. Las invitaciones pendientes también ocupan lugar. El enlace solo funciona con la cuenta del correo invitado.

## 5. Borrar las 2 cuentas de prueba (Tienda A y Tienda B)

Antes de borrarlas, úsalas para la última comprobación del despliegue (`DEPLOYMENT.md` §8). Una cuenta propietaria de un negocio no se puede borrar directamente, porque todo negocio debe tener dueño. Por eso primero se borran sus negocios, **con todos sus datos**, y después la cuenta.

1. Abre el **Editor de SQL**.
2. Pega esto, cambiando el correo, y presiona **Run**. Hazlo una vez por cada cuenta de prueba:

   ```sql
   -- 1) Los negocios de los que la cuenta es propietaria (con sus contactos, oportunidades y tareas).
   delete from public.organizations
   where id in (
     select m.organization_id
     from public.organization_members m
     join auth.users u on u.id = m.user_id
     where u.email = lower(trim('correo.de.prueba@ejemplo.com')) and m.role = 'owner'
   );
   -- 2) La cuenta.
   delete from auth.users where email = lower(trim('correo.de.prueba@ejemplo.com'));
   ```

3. Comprueba en el **panel de usuarios** que la cuenta ya no aparece.

**Cuidado:** esto no se puede deshacer, salvo restaurando un respaldo (`RESPALDOS.md`). Revisa dos veces el correo antes de presionar Run. Lo mismo sirve para atender una solicitud de **cancelación** (derechos ARCO) de una cuenta entera.

Esto quedó probado en la base local: se borran el negocio, sus datos y la cuenta, y la cuenta ya no puede entrar.

## 6. Respaldos y cómo restaurar uno

Cada domingo se hace un respaldo cifrado de toda la base (`RESPALDOS.md`). Si un respaldo falla, GitHub te avisa por correo.

### Cuándo restaurar

Solo si se perdieron datos de producción o el proyecto de Supabase ya no sirve. **Nunca se restaura encima del proyecto de producción**: se crea un proyecto **nuevo** y la app se cambia a él. Pide ayuda en una sesión de trabajo si tienes dudas: es una operación delicada.

**Necesitas:**
- esta computadora con el proyecto (`~/cierreflow`) y Docker encendido;
- tu llave privada `~/cierreflow-respaldos.agekey`;
- la sesión de `gh`, `supabase` y `wrangler` iniciada (`DEPLOYMENT.md` §2).

### Paso a paso

**1. Crea el proyecto nuevo en Supabase** (plan Free): en https://supabase.com/dashboard presiona **New project**. Elige la región **West US (Oregon)**, la misma de antes, y una contraseña de base que guardes en tu gestor de contraseñas. Copia la referencia del proyecto nuevo (20 letras, aparece en la dirección del panel); abajo la llamamos `REF_NUEVO`.

**2. Descarga el respaldo que quieras restaurar** (normalmente el más reciente):

```bash
gh run list --workflow respaldo-semanal.yml --repo Ssaidbl/cierreflow --status success --limit 5
```

```bash
gh run download <ID-de-la-corrida> --repo Ssaidbl/cierreflow --dir ~/respaldo-descargado
```

**3. Descífralo y ábrelo.** Lo descifrado es información personal: solo en tu computadora.

```bash
cd ~/cierreflow && pnpm backup:decrypt ~/respaldo-descargado/<carpeta>/<archivo>.tar.gz.age ~/cierreflow-respaldos.agekey ~/restaurar.tar.gz
```

```bash
mkdir -p ~/restaurar && tar -xzf ~/restaurar.tar.gz -C ~/restaurar && tail -1 ~/restaurar/migraciones.txt && ls ~/cierreflow/supabase/migrations | tail -1
```

Los dos números del final deben ser iguales: la última migración del respaldo y la última del repo. **Si no coinciden, detente y pide ayuda**: el repo tiene una migración que la base respaldada todavía no tenía.

**4. Crea las tablas en el proyecto nuevo con las migraciones del repo.** No se usa el `schema.sql` del respaldo: la prueba mostró que deja permisos abiertos y no trae los triggers de las cuentas. `link` pide la contraseña del paso 1.

```bash
cd ~/cierreflow && pnpm exec supabase link --project-ref REF_NUEVO
```

```bash
pnpm exec supabase db push --remote
```

Desde aquí, los comandos de Supabase del repo apuntan al proyecto nuevo, que será el de producción.

**5. Carga los datos del respaldo.** Busca la cadena del *session pooler* del proyecto nuevo (**Connect → Session pooler**, con su contraseña) y pégala en el lugar indicado:

```bash
docker run --rm -i -v ~/restaurar:/r postgres:17 psql --single-transaction --variable ON_ERROR_STOP=1 --command 'SET session_replication_role = replica' --command 'DELETE FROM public.plans' --file /r/data.sql --dbname "<cadena del session pooler del proyecto NUEVO>"
```

Debe terminar sin ningún `ERROR`. Todo va en una sola transacción: si algo falla, no queda nada a medias y puedes repetirlo. `DELETE FROM public.plans` quita el plan que acaba de crear la migración, porque el respaldo trae el de producción con su mismo identificador.

**6. Configura Auth del proyecto nuevo:**
1. En `deploy/supabase-production/supabase/config.toml`, cambia el `project_id` por `REF_NUEVO`.
2. Corre:

```bash
pnpm exec supabase config diff --workdir deploy/supabase-production --remote=REF_NUEVO
```

```bash
pnpm exec supabase config push --workdir deploy/supabase-production --remote=REF_NUEVO
```

**7. Cambia la app al proyecto nuevo:** compila con la URL y la llave publicable del proyecto nuevo (las ves con `pnpm exec supabase projects api-keys --project-ref REF_NUEVO`) y despliega, como en `DEPLOYMENT.md` §2, pasos 4 y 5.

**8. Comprueba:**
- entra a la app con una cuenta que conozcas;
- las contraseñas son las de antes, porque viajan cifradas en el respaldo;
- todos tendrán que volver a iniciar sesión.

**9. Vuelve a encender los respaldos** con la conexión del proyecto nuevo:

```bash
gh secret set SUPABASE_DB_URL --repo Ssaidbl/cierreflow
```

**10. Borra lo descifrado:**

```bash
shred -u ~/restaurar.tar.gz ~/restaurar/* && rm -rf ~/restaurar ~/respaldo-descargado
```

### Prueba de restauración (sesión 9B)

El 2026-11-18 se restauró el respaldo real de producción en un proyecto de Supabase **local y temporal**, vacío como uno nuevo. Nunca se tocó producción ni la base de desarrollo. Resultados:
- **Primer intento**, cargando `schema.sql` como dice la guía general de Supabase: falló en Storage. Ya corregido, con el respaldo limitado a `auth` y `public`.
- **Segundo intento:** cargó sin errores, pero **las pruebas de seguridad fallaron**. `anon` quedaba con 133 privilegios sobre las tablas, `authenticated` podía cambiar columnas protegidas y faltaba el trigger que crea el perfil. Por eso esta guía **no** usa `schema.sql`.
- **Con este procedimiento** (migraciones y luego solo datos):
  - los 12 conteos coinciden con producción (cuentas, negocios, membresías, embudos, etapas, bitácora, 41 políticas de seguridad, 42 funciones…);
  - **pasan las 850 pruebas de seguridad (pgTAP)** contra la base restaurada;
  - una cuenta restaurada inicia sesión y solo ve su negocio.

Al terminar, lo descifrado se borró con `shred` y el proyecto temporal se eliminó con sus datos. Conviene repetir la prueba cada 3 meses (`RESPALDOS.md` §4).

## 7. Aviso de privacidad

La página https://cierreflow.cierreflow.workers.dev/privacidad es un **borrador** y lo dice en una franja amarilla. Cuando un abogado lo revise, avisa en una sesión de trabajo para:
- completar el nombre o la razón social del responsable y su domicilio (`src/features/legal/privacy-notice.ts`);
- confirmar los plazos de respuesta a las solicitudes ARCO;
- quitar la marca de borrador (`PRIVACY_NOTICE_REVIEWED = true`) y volver a desplegar.

**Solicitudes ARCO durante el piloto:**
- *Acceso:* dile qué datos hay de la persona; los ves en el panel y en la app.
- *Rectificación:* la persona puede corregir casi todo en Mi perfil y en su negocio.
- *Cancelación:* sección 5.
- *Oposición:* deja de tratar sus datos (normalmente, cancelación de la cuenta).

Si quien escribe es **cliente de un negocio**, el responsable de sus datos es ese negocio: avísale al negocio y apóyalo.

## 8. Monitoreo: alertas y revisión de errores

**Alertas de caída (UptimeRobot, `MONITORING.md` §3):** llegan a `cierreflow.contacto@gmail.com`.

| Monitor caído | Qué revisar |
| --- | --- |
| "CierreFlow API" y "CierreFlow app" | Estado de Cloudflare (https://www.cloudflarestatus.com). Si hubo un despliegue reciente: `pnpm exec wrangler deployments list` y volver a la versión anterior con `pnpm exec wrangler rollback`. |
| Solo "CierreFlow API" | El Worker falla pero la app carga: `pnpm exec wrangler tail` o Observability (abajo). |
| Solo "Supabase Auth" | Estado de Supabase (https://status.supabase.com) y si el proyecto quedó pausado (correo de Supabase o panel). |

**Revisión de errores dos veces por semana (Workers Logs no manda alertas y solo guarda 3 días):** cada lunes y cada jueves, en Cloudflare → Workers & Pages → `cierreflow` → **Observability**, filtra `event = "unhandled_error"` de los últimos 3 días (es lo que guarda el plan gratuito). Si hay alguno, anota `path` y `error.message` (ya vienen sin datos personales) y abre una tarea para corregirlo. Ninguno: no hay nada que hacer.

## 9. Cuando termine el piloto

El paso al lanzamiento abierto (dominio, correo, CAPTCHA y registro abierto) está en `ROADMAP.md`, fase "Lanzamiento abierto".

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

## 6. Respaldos

Cada domingo se hace un respaldo cifrado de toda la base. La configuración, cómo descargarlos y cómo restaurarlos están en `RESPALDOS.md`. Si un respaldo falla, GitHub te avisa por correo.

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

## 8. Cuando termine el piloto

El paso al lanzamiento abierto (dominio, correo, CAPTCHA y registro abierto) está en `ROADMAP.md`, fase "Lanzamiento abierto".

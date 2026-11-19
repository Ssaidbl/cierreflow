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
   - la guía para el dueño (`GUIA-USUARIO.md`, con sus imágenes de `docs/guia-usuario/`). En la app, el menú **Cómo empezar** le muestra los primeros 5 pasos.
7. Sigue el plan de 4 semanas de `PILOTO-PLAN.md`: sesión de arranque, una llamada por semana y entrevista final.

Al entrar por primera vez, la app la lleva a **"Crea tu negocio"**: escribe el nombre, elige su **giro** (taller automotriz, clínica estética, barbería, gimnasio, agencia o servicios en general; con él se preparan sus etapas y 5 mensajes de WhatsApp, `PLANTILLAS-GIRO.md`) y queda como **propietaria**. Cada cuenta puede ser propietaria de máximo 2 negocios. Su nombre aparece como su correo hasta que lo escriba en **Mi perfil**.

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

## 5. Borrar una cuenta por completo

Sirve para dos cosas: quitar **cuentas de prueba** y atender una **solicitud de cancelación** (sección 5A).

**No uses el botón "Delete user" del panel.** Con una cuenta que es dueña de un negocio falla con *"Database error deleting user"*: la base no deja un negocio sin dueño. Es a propósito: un clic en el panel no debe poder borrar un negocio entero. Y con una cuenta que no es dueña, el botón sí la borra, pero deja su nombre y su correo en la bitácora de los negocios donde trabajaba.

### Qué se borra y qué se queda

| | Qué pasa |
| --- | --- |
| La cuenta | Se borra: correo, contraseña, nombre, sesiones y su registro de inicios de sesión. Ya no puede entrar. |
| Negocios donde es **la dueña** | Se borran **con todos sus datos**: contactos (también los de la papelera), oportunidades, notas, tareas, embudo, invitaciones y bitácora. Si alguien más trabajaba ahí, pierde el acceso a ese negocio (su cuenta y sus otros negocios se quedan). |
| Negocios donde es **administrador o miembro** | **No se borran.** Solo sale del equipo. Lo que creó ahí (contactos, oportunidades, notas, tareas) se queda, sin autor ni responsable. En la bitácora de ese negocio, sus acciones aparecen como hechas por **"Cuenta eliminada"** y se agrega una línea: *"Quitó a Cuenta eliminada del equipo"*. |
| Invitaciones a su correo | Se borran en todos los negocios. |
| Registro de la cancelación | Queda **una línea sin datos personales**: fecha, motivo, cuántos negocios se borraron y de cuántos salió. Tiene un **folio** (un número). |

**Cuidado:** esto no se puede deshacer, salvo restaurando un respaldo (sección 6). Los respaldos semanales guardan los datos borrados hasta **90 días** (`RESPALDOS.md`); después desaparecen también de ahí.

### Paso a paso

1. Abre el **Editor de SQL** (enlace de la sección 0).
2. **Vista previa (no borra nada).** Pega esto, cambia **solo** el correo y presiona **Run**:

   ```sql
   select * from private.account_deletion_preview('correo.de.la.persona@ejemplo.com');
   ```

   Aparece una tabla:
   - **Cuenta que se borra:** el correo y el nombre.
   - **Negocio que se borra con todos sus datos:** uno por renglón, con cuántos contactos, oportunidades y tareas tiene y cuántas personas más pierden acceso.
   - **Negocio del que solo sale:** uno por renglón, con su rol. Esos negocios se quedan.
   - **Para confirmar:** *"Negocios que se borran: N"*. Anota ese número.

   Si dice *"No hay ninguna cuenta con el correo …"*, revisa cómo está escrito en el **panel de usuarios**.

3. **Revisa la tabla con calma.** ¿Es la cuenta correcta? ¿Esos negocios se deben borrar? Si en un negocio que se borra trabaja más gente (*"Otras personas que pierden acceso"* mayor que 0) y el negocio debe seguir, **detente**: la dueña tiene que transferir la propiedad antes, en **Equipo**.
4. **Borrado.** Pega esto, cambiando el correo, el número de negocios del paso 2 y el motivo, y presiona **Run**:

   ```sql
   select * from private.delete_account('correo.de.la.persona@ejemplo.com', 2, 'test_account');
   ```

   - El número (`2` en el ejemplo) es el de *"Negocios que se borran"*. Si no coincide, no se borra nada y te pide repetir la vista previa: es una protección por si algo cambió entre los dos pasos.
   - El motivo es `'test_account'` para una cuenta de prueba o `'arco_request'` para una solicitud de cancelación.

   Responde con una fila: **folio**, negocios borrados y negocios de los que salió. **Anota el folio.** Los folios no siempre son seguidos (pueden saltar números); lo que importa es que cada uno es único.

5. Comprueba en el **panel de usuarios** que la cuenta ya no aparece.

Si algo falla a la mitad, no se borra nada: todo ocurre en un solo paso.

**Para ver el registro de cancelaciones:**

```sql
select * from public.account_deletions order by id;
```

Probado en la base local (`supabase/tests/database/980_account_deletion.test.sql`, 64 pruebas): la dueña de 2 negocios que además era administradora de otro, un miembro y una cuenta sin negocios. Después del borrado no queda su id, su correo ni su nombre en ninguna tabla, ningún negocio queda sin dueño y los negocios de otras personas conservan todos sus datos.

## 5A. Cómo atender una solicitud de cancelación (ARCO)

La persona te pide que borres su cuenta y sus datos. Respóndele lo antes posible: la ley fija un plazo máximo (hoy se maneja **20 días hábiles** para decirle si procede), que el abogado debe confirmar al revisar el aviso de privacidad (sección 7).

1. **Confirma que de verdad es ella.** Que te escriba desde el correo de su cuenta, o desde el teléfono que ya conoces. Nunca borres una cuenta por un mensaje de un correo distinto.
2. **Pregunta, si no está claro:**
   - si es **dueña** de un negocio y ahí trabaja más gente: borrar su cuenta **borra ese negocio para todos**. Si el negocio debe seguir, primero transfiere la propiedad a otra persona del equipo (**Equipo** → **Transferir la propiedad**) y luego se borra su cuenta;
   - si quien escribe es **cliente de un negocio** (aparece como contacto, no tiene cuenta): el responsable de esos datos es el negocio. Avísale al negocio y apóyalo; no uses este procedimiento.
3. **Haz la vista previa** (sección 5, paso 2) y revísala con la persona si hace falta: dile qué negocios se borran y de cuáles solo sale.
4. **Borra** con el motivo `'arco_request'` (sección 5, paso 4). Anota el **folio**.
5. **Respóndele** por el mismo medio, con algo como: *"Tu cuenta de CierreFlow y los datos de [negocios] se borraron el [fecha]. Folio de cancelación: [folio]. Las copias de respaldo cifradas se eliminan solas en un máximo de 90 días."*
6. **Guarda la solicitud y tu respuesta** (el correo o la conversación) fuera de CierreFlow. La base solo guarda el folio, la fecha y el motivo, sin datos de la persona; tu constancia de que la atendiste es esa conversación.

**Si alguna vez restauras un respaldo** (sección 6): el respaldo puede traer de vuelta cuentas que se cancelaron después de la fecha del respaldo. Revisa las solicitudes que guardaste en el paso 6 y repite el borrado de las que tengan fecha posterior al respaldo.

## 5B. Negocio de demostración "Taller Demo (CierreFlow)"

**Es solo para enseñar CierreFlow** a otros negocios. No es un negocio piloto y no se usa para atender clientes reales.

- **De quién es:** de la cuenta real del administrador de CierreFlow (se crea como en la sección 1, con su correo). Cuenta para su máximo de 2 negocios como propietario.
- **Giro:** taller automotriz. Así muestra las etapas y los mensajes de WhatsApp del giro (`PLANTILLAS-GIRO.md`).
- **Clientes de ejemplo:** se importan de `docs/ejemplos/clientes-demo-taller.csv` (Contactos → Importar). Son 10, todos con "(demo)" en el nombre, correos `@example.com` y teléfonos **+1 202 555 0101 a 0110**. Ese rango de Norteamérica está reservado para ficción: no son de nadie y WhatsApp no tiene a quién abrir.
- **Prueba de WhatsApp:** solo hacia el número del propio administrador. Se agrega un contacto "Mi número (demo)" con ese teléfono y se usa "Enviar WhatsApp" con él. **Nunca** se usa "Enviar WhatsApp" con un número que no sea el propio.
- **No se capturan datos de personas reales** en este negocio (fuera del número del administrador). Si alguien da sus datos durante una demostración, se registran en su propio negocio, no aquí.
- **No cuenta en el plan del piloto:** sus números no entran en las métricas de `PILOTO-PLAN.md`. Al consultarlas, se omite "Taller Demo (CierreFlow)".
- **Para dejarlo como nuevo antes de otra demostración:** borra los contactos y oportunidades de prueba que se hayan creado (Contactos y Oportunidades → Eliminar; la papelera los borra solos a los 30 días) y vuelve a importar el CSV si hace falta. Si alguna vez se quiere borrar el negocio completo, es la sección 5 con la cuenta del administrador, pero eso borra la cuenta también.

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
- *Cancelación:* sección 5A.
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

**Si en Settings → Observability ves los registros apagados**, o aparece el aviso *"Update your Wrangler configuration…"*, no lo cambies en el panel. Corre `pnpm check:worker-observability`:
- si dice **FALLA**, vuelve a desplegar con `pnpm deploy:worker` (`DEPLOYMENT.md` §2, pasos 4 y 5);
- si todo dice **OK**, avísame qué muestra el panel.

## 9. Cuando termine el piloto

Con la entrevista final y los números de `PILOTO-PLAN.md`, decide con cada negocio si sigue.


El paso al lanzamiento abierto (dominio, correo, CAPTCHA y registro abierto) está en `ROADMAP.md`, fase "Lanzamiento abierto".

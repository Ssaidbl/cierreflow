# Operación del piloto cerrado

Guía paso a paso para quien administra CierreFlow durante el piloto y con los primeros clientes que pagan (Plan Fundador, sección 5C). No hace falta saber programar: casi todo se hace en el **panel de Supabase**, en el navegador; asignar y renovar planes se hace con un comando en esta computadora.

## 0. Qué es el piloto cerrado

- La app está en **https://cierreflow.cierreflow.workers.dev**.
- **Nadie puede crear una cuenta por su cuenta.** El registro público está apagado en Supabase, y la app lo explica ("Acceso por invitación") y muestra tu contacto. Las cuentas las creas tú en el panel.
- **Términos y condiciones** (`/terminos`): cada persona los acepta la primera vez que entra y cada vez que cambian; la app no la deja pasar sin aceptarlos. La aceptación del propietario cuenta como la del negocio (sección 5C).
- **La app no envía correos durante el piloto.** No hay proveedor de correo: por eso las cuentas se crean ya confirmadas y las contraseñas olvidadas las restableces tú.
- El contacto que muestra la app en el login, la portada, "recuperar contraseña" y la invitación se fija al compilar con `VITE_PILOT_CONTACT` y `VITE_PILOT_CONTACT_URL` (`DEPLOYMENT.md` §2). Los Términos, el aviso de privacidad y "Plan y uso" usan siempre `cierreflow.contacto@gmail.com` (`src/lib/contact.ts`); si cambia el correo, hay que cambiarlo en los dos lugares.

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
   - este mensaje: *"Al entrar, lee y acepta los Términos y condiciones, crea tu negocio y luego cambia tu contraseña en Mi perfil (sección 2)."*
   - la guía para el dueño (`GUIA-USUARIO.md`, con sus imágenes de `docs/guia-usuario/`). En la app, el menú **Cómo empezar** le muestra los primeros 5 pasos.
7. Sigue el plan de 4 semanas de `PILOTO-PLAN.md`: sesión de arranque, una llamada por semana y entrevista final.

Al entrar por primera vez, la app le pide **aceptar los Términos y condiciones** (los lee ahí mismo, marca la casilla y presiona "Aceptar y continuar") y después la lleva a **"Crea tu negocio"**: escribe el nombre, elige su **giro** (taller automotriz, clínica estética, barbería, gimnasio, agencia o servicios en general; con él se preparan sus etapas y 5 mensajes de WhatsApp, `PLANTILLAS-GIRO.md`) y queda como **propietaria**. Cada cuenta puede ser propietaria de máximo 2 negocios. Su nombre aparece como su correo hasta que lo escriba en **Mi perfil**.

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

**Cuidado:** esto no se puede deshacer, salvo restaurando un respaldo (sección 6). Los respaldos diarios guardan los datos borrados hasta **90 días** (`RESPALDOS.md`); después desaparecen también de ahí.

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
   - El motivo es `'test_account'` para una cuenta de prueba, `'arco_request'` para una solicitud de cancelación (ARCO) o `'service_ended'` cuando un cliente canceló o dejó de pagar y ya pasaron sus 30 días para exportar (sección 5C).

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

## 5C. Alta de un cliente que pagó (Plan Fundador)

**El Plan Fundador** (`/terminos` §2): puesta en marcha de **$990 MXN** (un solo pago) y mensualidad de **$699 MXN**, fija durante 12 meses desde el alta; del mes 13 en adelante, **$799 MXN**. Todo **más IVA**, por transferencia, cada mes y por adelantado. Incluye lo mismo que el plan gratuito del piloto: 3 personas, 500 contactos, 200 oportunidades activas y 1 embudo.

**CierreFlow no cobra solo.** Tú recibes la transferencia y la registras con un comando; la app le muestra al cliente su plan y hasta qué fecha está pagado (Configuración → **Plan y uso**). Si la fecha pasa, el propietario y los administradores ven un aviso, pero **nada se bloquea**.

**Qué necesitas (una sola vez):** esta computadora con el proyecto (`~/cierreflow`) y tu sesión de Supabase iniciada (`pnpm exec supabase login`, `DEPLOYMENT.md` §2). **La primera vez después del despliegue**, prueba con una búsqueda, que no cambia nada: `pnpm admin:set-plan --produccion --buscar "a"`. Si falla, usa el Editor de SQL (al final de esta sección) y avisa en una sesión de trabajo. El comando usa **tu** sesión de Supabase, no una llave secreta: nadie puede cambiar un plan desde la app, ni siquiera el propietario del negocio (lo prueba `supabase/tests/database/995_founder_plan.test.sql`).

### Paso 1. Crea su cuenta

Como en la sección 1. Al entrar, la persona **acepta los Términos y condiciones** y crea su negocio con su giro. Su aceptación cuenta como la del negocio: **sin ella, el comando del paso 3 no deja asignar el plan** y te dice que se lo pidas.

### Paso 2. Cobra la puesta en marcha y el primer mes

Mándale los datos para la transferencia por WhatsApp o correo: $990 + $699, más IVA. Cuando el dinero esté en tu cuenta, anota el **folio** de la transferencia.

**Dilo antes de cobrar (Términos §3 y §4, versión 3 del 2026-11-21):** no hay garantía ni reembolsos. La puesta en marcha se paga una sola vez y **no es reembolsable**; la mensualidad se paga **por adelantado, mes a mes**, y **no se reembolsan periodos ya pagados**. Puede cancelar cuando quiera: la cancelación aplica al terminar el periodo ya pagado y no se le cobra el siguiente.

**Lo que prometen los Términos (versión 3) y tienes que cumplir:**
- **Puesta en marcha en máximo 2 días hábiles** después de recibir el pago (§1): su cuenta y las de su equipo, su negocio con su giro, la importación de su lista de clientes si te la comparte y la sesión para enseñarle.
- **Factura** (§2): si la pide, que te mande sus datos fiscales; la emites al recibir cada pago (fuera de CierreFlow).
- **Respuesta en máximo 1 día hábil** (§9) a cualquier mensaje, de lunes a viernes, excepto días festivos.

**"Pagado hasta"** es el último día que cubre el pago. La regla más simple: el **mismo día del mes siguiente**. Si paga el 19 de noviembre, queda pagado hasta el 19 de diciembre; su siguiente pago es para esa fecha.

### Paso 3. Asígnale el Plan Fundador

En la terminal de Ubuntu:

```bash
cd ~/cierreflow
```

Busca el negocio por su nombre (o por el correo del dueño) y copia su **id** (el texto largo con guiones):

```bash
pnpm admin:set-plan --produccion --buscar "Hojalatería"
```

Asigna el plan con la fecha y el folio:

```bash
pnpm admin:set-plan --produccion --negocio PEGA-AQUI-EL-ID --plan fundador --pagado-hasta 2026-12-19 --referencia "Transferencia folio 1234"
```

- El comando te muestra el negocio y qué va a cambiar (por ejemplo, *Plan: Gratis → Fundador* y *Pagado hasta: — → 19 de diciembre de 2026*) y te pide escribir **SI** para confirmar. Cualquier otra respuesta no cambia nada.
- En **referencia** escribe solo el folio de la transferencia, sin nombres ni números de cuenta.
- Al terminar dice *"Listo: … queda en el plan Fundador, pagado hasta el …"*. El cambio queda en la **Bitácora** del negocio, con autor **CierreFlow**.
- El cliente lo ve en Configuración → **Plan y uso**.

### Paso 4. Cada mes: registra su pago

Cuando llegue la mensualidad:

```bash
pnpm admin:set-plan --produccion --negocio PEGA-AQUI-EL-ID --renovar --referencia "Transferencia folio 5678"
```

`--renovar` suma un mes a la fecha que ya tenía (del 19 de diciembre al 19 de enero), aunque haya pagado unos días tarde: los meses van seguidos. Si quieres poner otra fecha, usa `--plan fundador --pagado-hasta AAAA-MM-DD` como en el paso 3.

**Para ver cómo está un negocio** (plan, estado, hasta cuándo está pagado, si el dueño aceptó los términos):

```bash
pnpm admin:set-plan --produccion --negocio PEGA-AQUI-EL-ID
```

**Consejo:** pon en tu calendario un recordatorio 3 días antes del "pagado hasta" de cada cliente.

**El mes 13:** el precio sube a $799 + IVA. Avísale al cliente un mes antes. "Plan y uso" le muestra desde qué fecha cuenta su precio fijo.

### Si no paga

Son los plazos de los Términos (§2), confirmados por ti el 2026-11-19. Si los cambias, hay que cambiar también los Términos (sección 7A):

1. **Si el pago no llega en su "pagado hasta":** avísale por WhatsApp. Desde el día siguiente, la app ya le muestra al propietario y a los administradores *"Tu plan venció el … Para renovarlo y seguir sin interrupciones, escríbenos a …"*; no se bloquea nada.
2. **Con 7 días de atraso:** mándale un recordatorio. Pregúntale si quiere seguir.
3. **Con 15 días de atraso:** puedes cancelar el servicio. Avísale por WhatsApp y correo que se cancela y que tiene **30 días para exportar sus datos**. Después cancela el plan. Como su pago ya venció, el servicio termina **ese mismo día** y sus 30 días cuentan desde el día siguiente (su "pagado hasta" no cambia):

   ```bash
   pnpm admin:set-plan --produccion --negocio PEGA-AQUI-EL-ID --cancelar
   ```

4. **Cuando pase su último día para exportar** (el comando `--cancelar` te dice la fecha: "Tiene hasta el … para exportar sus datos"; anótala en tu calendario), al día siguiente borra la cuenta y el negocio con la sección 5, con el motivo `'service_ended'`.

### Si cancela

**No hay garantía ni reembolsos** (Términos §3, versión 3 del 2026-11-21): ni de la puesta en marcha ni de periodos ya pagados, completos o en parte. Si alguien pide una devolución, la respuesta es que puede cancelar y no se le cobra el siguiente periodo.

- **Cancelación:** cuando te lo pida, cancela el plan con `--cancelar`. El servicio sigue normal hasta su "pagado hasta"; desde el día siguiente tiene **30 días para exportar sus datos**. El comando te dice las dos fechas y "Plan y uso" se las muestra al cliente. Mándaselas también por escrito.
- **Si pide terminar antes de su "pagado hasta"** (no es lo normal: lo que ya pagó lo puede seguir usando): confírmale por escrito que **no hay reembolso** de los días que deja sin usar y cancela con la fecha que pidió, entre hoy y su "pagado hasta". Sus 30 días para exportar empiezan al día siguiente:

  ```bash
  pnpm admin:set-plan --produccion --negocio PEGA-AQUI-EL-ID --cancelar --termina 2026-11-25
  ```
- **Recuérdale que puede exportar sus datos antes de cancelar** (y hasta 30 días después de que termine el servicio).
- **Exportar sus datos:** el propietario o un administrador del negocio entra a **Configuración → Exportar datos** (si no ha aceptado una versión nueva de los Términos, la pantalla de aceptación le ofrece "Descargar los datos de …" sin aceptarlos) y presiona **Descargar Excel (.xlsx)**: sale un archivo con 4 hojas (contactos, oportunidades, tareas y actividades). También hay CSV por separado. Si no puede entrar, restablece su contraseña (sección 3). Si no sabe cómo, háganlo juntos en una videollamada compartiendo su pantalla. **Tú no puedes entrar a su negocio** (está aislado, a propósito).
- **Al día siguiente de su último día para exportar:** borra con la sección 5 y el motivo `'service_ended'`. Si la persona lo pidió como solicitud ARCO, usa `'arco_request'` y la sección 5A.
- **Guarda** la solicitud de cancelación y tus respuestas fuera de CierreFlow, como en la sección 5A.

### Si el comando no funciona: el Editor de SQL

Lo mismo se puede hacer en el **Editor de SQL** del panel (sección 0), cambiando solo lo que está entre comillas:

```sql
select * from private.admin_find_organizations('Hojalatería');
select private.admin_set_plan('PEGA-AQUI-EL-ID', 'fundador', '2026-12-19', 'Transferencia folio 1234');
select private.admin_cancel_plan('PEGA-AQUI-EL-ID');                -- termina en su "pagado hasta"
select private.admin_cancel_plan('PEGA-AQUI-EL-ID', '2026-11-25');  -- solo si pidió terminar antes: termina ese día (sin reembolso)
```

El editor no te pide confirmar: revisa el id y la fecha antes de presionar **Run**.

## 6. Respaldos y cómo restaurar uno

Cada día (04:23, hora de la Ciudad de México) se hace un respaldo cifrado de toda la base (`RESPALDOS.md`). Si un respaldo falla, GitHub te avisa por correo.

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
gh run list --workflow respaldo-diario.yml --repo Ssaidbl/cierreflow --status success --limit 5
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

## 7A. Términos y condiciones

La página https://cierreflow.cierreflow.workers.dev/terminos también es un **borrador pendiente de revisión legal** (franja amarilla). El texto está en `src/features/legal/terms-content.tsx`. Vigente: **versión 3, del 21 de noviembre de 2026** (`2026-11-21.1`; la página dice "Versión del 21 de noviembre de 2026"): quita la garantía de 30 días y cualquier reembolso (§3 "Pagos y reembolsos" y §4 "Cancelación"). La anterior fue la versión 2 (`2026-11-19.2`). Confirmaste el límite de responsabilidad (12 meses, §10), el aviso previo de 15 días (§11) y la cobranza a 7 y 15 días (§2). Falta que el abogado revise todo el texto, en especial la jurisdicción en Monterrey (§12).

Cuando lo revise, se quita la marca de borrador (`TERMS_REVIEWED = true`) y se vuelve a desplegar.

**Quién aceptó y cuándo.** Cada aceptación guarda la cuenta, la versión y la fecha (`public.terms_acceptances`); nadie las puede cambiar ni borrar, salvo que se borre la cuenta. Para ver si el dueño de un negocio aceptó la versión vigente: `pnpm admin:set-plan --produccion --negocio <id>` (sección 5C), o en el Editor de SQL:

```sql
select * from private.organization_terms_status('PEGA-AQUI-EL-ID');
```

**Cambiar los términos** (siempre en una sesión de trabajo):
1. Se edita el texto y la versión (`TERMS_VERSION`, con la fecha en que entra en vigor; con `.1` a `.9` para distinguir las de un mismo día) en `terms-content.tsx`, y se crea una migración que inserta esa misma versión en `public.terms_versions` con un resumen de qué cambió (la app se lo muestra a cada persona). Ejemplo: `supabase/migrations/20261121100000_terms_version_3.sql`.
2. **Avisa a cada cliente con al menos 15 días naturales de anticipación** (§11 de los términos), por WhatsApp o correo, con el resumen del cambio.
3. El día que entra en vigor se aplica la migración y se despliega la app, en ese orden y seguidos. La próxima vez que cada persona entre, la app le pide aceptar la versión nueva.

## 7B. Si hay una vulneración de seguridad

Los Términos (§6) prometen avisar **sin demora** a cada negocio afectado si una vulneración de seguridad afecta los datos de sus clientes, explicando qué pasó y qué hicimos, para que pueda informar a sus clientes. Si sospechas una (por ejemplo, alguien entró con una cuenta que no era suya, un aviso de Supabase, Cloudflare o GitHub, o una llave expuesta):

1. **Contén primero:** cambia la contraseña de la cuenta afectada (sección 3), cierra sus sesiones y, si se expuso una llave, rótala en el panel del proveedor. Pide ayuda en una sesión de trabajo si no sabes cómo.
2. **Averigua el alcance:** qué negocios y qué datos (en la bitácora de cada negocio se ve quién cambió qué y cuándo).
3. **Avisa a cada propietario afectado** por WhatsApp y correo, el mismo día si es posible: qué pasó, qué datos, desde cuándo, qué hiciste y qué le recomiendas decirle a sus clientes.
4. **Guarda constancia** fuera de CierreFlow: fecha, qué pasó, a quién avisaste y cuándo.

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

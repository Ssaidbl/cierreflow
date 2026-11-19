# Plantillas por giro

Documento para revisar el contenido de las plantillas: qué etapas y qué mensajes de WhatsApp trae cada giro, con qué se llenan las variables y qué hace (y qué no hace) "Aplicar plantilla de mi giro". Los textos están copiados tal cual de la migración `supabase/migrations/20261119100000_pilot_capture_whatsapp_sectors.sql`.

## 1. Qué es una plantilla de giro

El **giro** es a qué se dedica el negocio: taller automotriz, clínica estética, barbería, gimnasio, agencia o servicios en general. Cada giro trae una **plantilla** con dos cosas:

- **Un embudo sugerido:** las etapas por las que pasa una venta en ese tipo de negocio. Siempre terminan en **Ganado** (venta registrada) y **Perdido**.
- **Cinco mensajes de WhatsApp** listos para usar: primer contacto, seguimiento de la cotización, recordatorio, reactivar a un cliente y agradecimiento.

Dónde se usa:

- **Al crear el negocio** ("Crea tu negocio" → **Giro del negocio**). El negocio nace con las etapas y los cinco mensajes de su giro. Si no se elige otro, queda "Servicios en general", que es el mismo embudo que tenía CierreFlow antes de los giros (Nuevo, Contactado, Cotización enviada, Negociación, Ganado y Perdido).
- **Configuración → Negocio → Giro** (propietario y administradores). Cambiar el giro **no cambia el embudo ni los mensajes**: solo dice cuál plantilla usar.
- **Configuración → Embudo → Plantilla de tu giro** (propietario y administradores). Muestra las etapas del giro y el botón **Aplicar plantilla de mi giro** (sección 6).

Al negocio se le copia la plantilla: después cada negocio cambia sus etapas y sus mensajes como quiera, y un cambio en el catálogo no toca a los negocios que ya existen.

El catálogo es el mismo para todos los negocios (tablas `business_sectors` y `sector_message_templates`). Cualquier persona con sesión lo puede leer y nadie lo puede cambiar desde la aplicación: solo con una migración (sección 5).

## 2. Los seis giros

Las etapas van en orden. Ganado y Perdido no forman parte del catálogo: se agregan siempre al final.

### 2.1 Taller automotriz (`auto_repair`)

Talleres mecánicos, eléctricos, de hojalatería y pintura.

**Etapas:** Nuevo → Diagnóstico → Cotización enviada → Autorizado → En reparación → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, soy {responsable} de {negocio}. Cuéntame qué le pasa a tu auto o qué servicio necesitas y con gusto te ayudo. |
| Seguimiento de cotización | Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la cotización de {servicio} por {monto}? Si tienes alguna duda, con gusto te la explico. |
| Recordatorio de servicio | Hola {nombre}, te escribo de {negocio} para recordarte tu cita para el servicio de tu auto. ¿Me confirmas si sigue en pie o si necesitas cambiarla? |
| Reactivar cliente | Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no te vemos por el taller. Si tu auto necesita algo, aquí estamos para ayudarte. |
| Agradecimiento | Hola {nombre}, gracias por confiarnos tu auto en {negocio}. Si conoces a alguien que necesite un taller, nos encantaría que nos recomendaras. |

### 2.2 Clínica estética (`aesthetic_clinic`)

Clínicas y consultorios de tratamientos estéticos.

**Etapas:** Nuevo → Valoración agendada → Valoración realizada → Cotización enviada → Tratamiento agendado → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, le saluda {responsable} de {negocio}. Con gusto le doy la información que necesite. ¿Qué tratamiento le interesa? |
| Seguimiento de cotización | Hola {nombre}, le saluda {responsable} de {negocio}. Quería saber si tiene alguna duda sobre la cotización de {servicio} por {monto}. Con gusto se la resuelvo. |
| Recordatorio de cita | Hola {nombre}, le escribimos de {negocio} para recordarle su cita. ¿Nos confirma si podrá asistir o si prefiere cambiarla? |
| Reactivar cliente | Hola {nombre}, le saluda {responsable} de {negocio}. Hace tiempo que no sabemos de usted y queríamos saludarle. Si en algún momento le podemos ayudar, aquí estamos. |
| Agradecimiento | Hola {nombre}, gracias por su confianza en {negocio}. Fue un gusto atenderle. Si conoce a alguien a quien le podamos ayudar, le agradeceríamos mucho su recomendación. |

### 2.3 Barbería (`barbershop`)

Barberías y estéticas con citas.

**Etapas:** Nuevo → Cita agendada → Cita confirmada → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, soy {responsable} de {negocio}. Dime qué día te queda bien y vemos qué horario tenemos libre para atenderte. |
| Seguimiento de cotización | Hola {nombre}, soy {responsable} de {negocio}. Te escribo por lo que platicamos de {servicio} por {monto}. ¿Tienes alguna duda o quieres que agendemos? |
| Recordatorio de cita | Hola {nombre}, te escribo de {negocio} para recordarte tu cita. ¿Me confirmas si vienes o si necesitas cambiar el horario? |
| Reactivar cliente | Hola {nombre}, ¿cómo estás? Soy {responsable} de {negocio}. Hace rato que no te vemos. Cuando quieras tu próximo corte, escríbeme y vemos un horario. |
| Agradecimiento | Gracias por venir a {negocio}, {nombre}. Fue un gusto atenderte. Si alguien te pregunta dónde te cortas el pelo, nos encantaría que nos recomendaras. |

### 2.4 Gimnasio (`gym`)

Gimnasios, estudios y clases.

**Etapas:** Nuevo → Clase de prueba agendada → Clase de prueba tomada → Plan ofrecido → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, soy {responsable} de {negocio}. Con gusto te platico de nuestras clases y planes. ¿Qué te gustaría lograr y qué horario te acomoda? |
| Seguimiento de plan | Hola {nombre}, soy {responsable} de {negocio}. ¿Qué te pareció la opción de {servicio} por {monto}? Si tienes alguna duda, con gusto te la resuelvo. |
| Recordatorio de clase | Hola {nombre}, te escribo de {negocio} para recordarte tu próxima clase. ¿Me confirmas si vienes o si necesitas cambiarla? |
| Reactivar cliente | Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no te vemos por aquí. Cuando quieras retomar, con gusto te ayudamos. |
| Agradecimiento | Gracias por entrenar con nosotros en {negocio}, {nombre}. Si alguien que conoces quiere empezar a entrenar, nos encantaría que nos recomendaras. |

### 2.5 Agencia (`agency`)

Agencias de marketing, diseño, publicidad o desarrollo.

**Etapas:** Nuevo → Reunión inicial → Propuesta enviada → Negociación → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, soy {responsable} de {negocio}. Me encantaría conocer tu proyecto. ¿Me cuentas qué necesitas para ver cómo te podemos ayudar? |
| Seguimiento de propuesta | Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la propuesta de {servicio} por {monto}? Si tienes comentarios o dudas, con gusto los platicamos. |
| Recordatorio de reunión | Hola {nombre}, te escribo de {negocio} para recordarte nuestra reunión. ¿Me confirmas si sigue en pie o si prefieres cambiarla? |
| Reactivar cliente | Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no platicamos. Si tienes algún proyecto en mente, aquí estamos para escucharte. |
| Agradecimiento | Hola {nombre}, gracias por confiar en {negocio} para tu proyecto. Fue un gusto trabajar contigo. Si alguien que conoces busca apoyo parecido, te agradeceríamos mucho la recomendación. |

### 2.6 Servicios en general (`general`)

Cualquier otro negocio de servicios.

**Etapas:** Nuevo → Contactado → Cotización enviada → Negociación → Ganado → Perdido

| Mensaje | Texto |
| --- | --- |
| Primer contacto | Hola {nombre}, soy {responsable} de {negocio}. Con gusto te ayudo con lo que necesites. ¿Me cuentas un poco más de lo que buscas? |
| Seguimiento de cotización | Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la cotización de {servicio} por {monto}? Si tienes alguna duda, con gusto te la resuelvo. |
| Recordatorio de cita | Hola {nombre}, te escribo de {negocio} para recordarte tu cita. ¿Me confirmas si sigue en pie o si necesitas cambiarla? |
| Reactivar cliente | Hola {nombre}, soy {responsable} de {negocio}. Hace tiempo que no sabemos de ti y queríamos saludarte. Si en algo te podemos ayudar, aquí estamos. |
| Agradecimiento | Hola {nombre}, gracias por tu confianza en {negocio}. Fue un gusto atenderte. Si conoces a alguien a quien le podamos ayudar, te agradeceríamos mucho la recomendación. |

## 3. Variables

Los mensajes llevan **variables** entre llaves. Al escribirle a un cliente desde CierreFlow, cada variable se cambia por el dato real antes de abrir WhatsApp; la persona revisa el texto y lo envía desde su WhatsApp. Solo existen estas cinco (lista en `src/features/message-templates/variables.ts`):

| Variable | Se llena con | Ejemplo |
| --- | --- | --- |
| `{nombre}` | El nombre del contacto, sin apellidos. | Lucía |
| `{negocio}` | El nombre del negocio en CierreFlow. | Taller Hernández |
| `{servicio}` | Lo que le interesa al cliente: el título de la oportunidad. | Afinación mayor |
| `{monto}` | El valor estimado de la oportunidad, en pesos. Solo si es mayor que cero. | $3,500.00 |
| `{responsable}` | Quien atiende la oportunidad; si no tiene, quien atiende al contacto; si tampoco, quien envía el mensaje. | Olga |

Si falta un dato (por ejemplo, `{servicio}` o `{monto}` al escribirle a un contacto que no tiene oportunidad, o una oportunidad con valor 0), la variable se queda escrita tal cual, CierreFlow lo avisa y no abre WhatsApp hasta que se quite o se escriba el dato. Así nunca sale un mensaje con huecos.

Qué variables usa cada tipo de mensaje en el catálogo:

| Mensaje | Variables |
| --- | --- |
| Primer contacto | `{nombre}`, `{responsable}`, `{negocio}` |
| Seguimiento (de cotización, plan o propuesta) | `{nombre}`, `{responsable}`, `{negocio}`, `{servicio}`, `{monto}` |
| Recordatorio (de cita, servicio, clase o reunión) | `{nombre}`, `{negocio}` |
| Reactivar cliente | `{nombre}`, `{responsable}`, `{negocio}` |
| Agradecimiento | `{nombre}`, `{negocio}` |

Por eso el seguimiento es el único que necesita una oportunidad con valor; los demás se pueden mandar desde la ficha de cualquier contacto.

## 4. Reglas que siguen los mensajes

- **Cortos:** entre 119 y 183 caracteres. Se leen de un vistazo en el celular.
- **Amables y en español de México:** saludo con el nombre, quién escribe y de qué negocio. La clínica estética habla de "usted"; los demás giros, de "tú".
- **Sin prometer nada:** no mencionan descuentos, promociones, garantías, precios fijos ni plazos de entrega. El monto solo aparece en el seguimiento y es el que el negocio ya registró en la oportunidad.
- **Terminan con una pregunta o una invitación sencilla**, para que el cliente sepa qué contestar ("¿Me confirmas si sigue en pie?").
- **Solo las cinco variables** de la sección 3.
- **No se envían solos.** CierreFlow abre WhatsApp con el texto listo (enlace oficial `wa.me`) y la persona decide si lo envía. CierreFlow no puede saber si se envió: la persona lo confirma y queda anotado como "registrado por" ella.

## 5. Cómo cambiarlos

| Qué | Dónde | Quién | A quién afecta |
| --- | --- | --- | --- |
| Los mensajes de tu negocio | Configuración → Mensajes | Propietario y administradores | Solo a tu negocio |
| Las etapas de tu embudo (renombrar, agregar, ordenar, eliminar) | Configuración → Embudo | Propietario y administradores | Solo a tu negocio |
| El giro de tu negocio | Configuración → Negocio → Giro | Propietario y administradores | Solo a tu negocio; no cambia el embudo hasta aplicar la plantilla |
| El catálogo (giros, sus etapas y sus mensajes) | Una migración nueva en `supabase/migrations/` | Desarrollo | Solo a los negocios que se creen o apliquen la plantilla después |

Para cambiar el catálogo:

1. Crear una migración nueva (no se edita la que ya se aplicó) con `update`, `insert` o `delete` sobre `public.business_sectors` y `public.sector_message_templates`.
2. Respetar los límites de las tablas: clave del giro con minúsculas y guion bajo (`^[a-z_]{2,40}$`), nombre de 1 a 60 caracteres, descripción de hasta 300, de 1 a 8 etapas abiertas (sin Ganado ni Perdido); mensajes de hasta 1,000 caracteres con nombre de 1 a 60, y como máximo un mensaje de cada tipo por giro (`first_contact`, `quote_follow_up`, `appointment_reminder`, `reactivation`, `thanks`).
3. Revisar el texto con las reglas de la sección 4 y actualizar este documento.

Un giro nuevo aparece automáticamente en "Crea tu negocio" y en Configuración → Negocio, en el orden de `sort_order`.

## 6. "Aplicar plantilla de mi giro"

Está en **Configuración → Embudo**, en la tarjeta **Plantilla de tu giro**. Usa el giro guardado en Configuración → Negocio. Antes de cambiar nada, muestra una vista previa con lo que **se agrega**, lo que **se quita** y lo que **se conserva**, y cómo queda el embudo. La vista previa usa las mismas reglas que la base de datos (función `apply_sector_template`), que vuelve a revisarlo todo al aplicar.

**Lo que hace:**

- **Conserva** cada etapa cuyo nombre es el de una etapa del giro, sin importar mayúsculas ni espacios al principio o al final ("cotización ENVIADA" cuenta como "Cotización enviada"). Se queda con su nombre, sus oportunidades y su historial. Si hay dos etapas con el mismo nombre, se conserva la primera.
- **Quita** las demás etapas abiertas, solo si no tienen oportunidades.
- **Agrega** las etapas del giro que falten.
- **Ordena** las etapas como las del giro; Ganado y Perdido quedan al final.
- **Agrega los mensajes del giro que te falten**, junto a los que ya tienes: cada mensaje recuerda de qué giro vino, así que un negocio que nació como "Servicios en general" y cambia a barbería recibe también los 5 de barbería. Si ya tienes un mensaje con el mismo nombre (sin importar mayúsculas), el nuevo lleva el giro entre paréntesis, por ejemplo "Primer contacto (Barbería)".
- **Respeta el máximo de 50 mensajes por negocio**: agrega solo los que caben y avisa cuántos no cupieron; las etapas se aplican igual.
- Al terminar dice qué hizo, por ejemplo: "Aplicamos la plantilla de Barbería: 2 etapas nuevas, 4 quitadas." Los cambios de etapas quedan en la bitácora (Configuración → Bitácora → Embudo).

**Lo que no hace:**

- **No quita una etapa con oportunidades**, aunque estén en la papelera. Si alguna etapa que se quitaría tiene oportunidades, no cambia nada: el diálogo dice cuáles y cuántas, con un enlace a la lista de oportunidades de esa etapa, y el botón "Aplicar plantilla" queda desactivado. Hay que mover esas oportunidades a otra etapa y volver a intentarlo; las de la papelera hay que restaurarlas y moverlas, o esperar a que se borren solas a los 30 días.
- **No mueve ni borra oportunidades.**
- **No toca Ganado ni Perdido** (ni su nombre ni su tipo). Si una de las dos se llama igual que una etapa del giro (por ejemplo, Ganado renombrada como "Autorizado" en un taller), no cambia nada y pide cambiarle el nombre primero: dos etapas del mismo embudo no pueden llamarse igual.
- **No borra ni cambia tus mensajes**, aunque sean de otro giro. Puedes borrar los que ya no uses en Configuración → Mensajes.
- **No cambia el giro.** Eso se hace en Configuración → Negocio, y cambiar el giro no cambia el embudo hasta aplicar la plantilla.
- **No hace nada la segunda vez.** Si el embudo ya tiene las etapas del giro y no falta ningún mensaje, el diálogo dice "Tu embudo ya tiene las etapas de tu giro." y no ofrece aplicar.
- Solo la ven el propietario y los administradores (la base también lo exige).

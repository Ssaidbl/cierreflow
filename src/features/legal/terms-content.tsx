import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { PRIVACY_RESPONSIBLE } from '@/features/legal/privacy-notice'
import { CIERREFLOW_CONTACT_EMAIL, CIERREFLOW_CONTACT_URL } from '@/lib/contact'

// Términos y condiciones (/terminos y la pantalla de aceptación). BORRADOR hasta que un abogado los revise
// (TERMS_REVIEWED). Cambiar el texto = versión nueva: TERMS_VERSION aquí y una migración que inserte la misma
// versión en public.terms_versions, desplegadas juntas (docs/OPERACION-PILOTO.md §7A). Al entrar, cada persona
// acepta la versión vigente (public.accept_terms).

/**
 * Versión vigente del texto: el día en que entra en vigor, con ".N" (1 a 9) para distinguir las de un mismo día.
 * Debe coincidir con la más reciente de public.terms_versions.
 *
 * Historial: '2026-11-19' (1), '2026-11-19.2' (2: plazos y garantía de 30 días) y '2026-11-21.1' (3: sin garantía
 * ni reembolsos; la cancelación aplica al terminar el periodo pagado. Migración 20261121100000_terms_version_3).
 */
export const TERMS_VERSION = '2026-11-21.1'

/** false mientras sea un BORRADOR. Cambiarlo a true solo cuando el usuario confirme la revisión legal. */
export const TERMS_REVIEWED = false

function ContactLink() {
  return (
    <a href={CIERREFLOW_CONTACT_URL} className="link">
      {CIERREFLOW_CONTACT_EMAIL}
    </a>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      <div className="space-y-3 text-pretty text-foreground/90">{children}</div>
    </section>
  )
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1 pl-6">{children}</ul>
}

/**
 * Texto completo de los Términos y condiciones. `idPrefix` evita ids repetidos si el texto aparece dos veces en la
 * misma página (los títulos de cada sección se usan como nombre accesible).
 */
export function TermsContent({ idPrefix = 'terminos' }: { idPrefix?: string }) {
  const id = (name: string) => `${idPrefix}-${name}`
  const { name, address } = PRIVACY_RESPONSIBLE
  return (
    <div className="space-y-10">
      <div className="space-y-3 text-pretty text-foreground/90">
        <p>
          Estos términos son el acuerdo entre CierreFlow y el negocio que lo contrata, y aplican
          también a cada persona que usa CierreFlow dentro de ese negocio. Están escritos para
          entenderse sin ser abogado.
        </p>
        <p data-testid="terms-responsible">
          <strong>Quién ofrece CierreFlow:</strong> {name}, con domicilio en {address}.{' '}
          <strong>Contacto:</strong> <ContactLink />.
        </p>
      </div>

      <Section id={id('servicio')} title="1. Qué es CierreFlow y qué incluye">
        <p>
          CierreFlow es un sistema en línea para que tu negocio lleve en un solo lugar a sus
          clientes, sus oportunidades de venta, sus tareas y el seguimiento de cada uno. Se usa
          desde el navegador, en la computadora o en el celular.
        </p>
        <p>El servicio incluye:</p>
        <List>
          <li>Cuentas para tu equipo y tu negocio con su embudo de ventas.</li>
          <li>
            Contactos, oportunidades, tareas, historial de seguimiento, recordatorios dentro de la
            aplicación y el panel de Inicio.
          </li>
          <li>
            Importar tu lista de clientes desde Excel o CSV, y exportar tus datos cuando quieras.
          </li>
          <li>
            Plantillas de mensajes y enlaces para escribirles a tus clientes por WhatsApp desde tu
            propio teléfono.
          </li>
          <li>Respaldos diarios y cifrados de la información.</li>
          <li>Soporte por WhatsApp y correo (sección 9).</li>
        </List>
        <p>
          El <strong>Plan Fundador</strong> incluye hasta 3 personas en el equipo, 500 contactos,
          200 oportunidades activas y 1 embudo de ventas. En Configuración → Plan y uso ves cuánto
          llevas usado.
        </p>
        <p>
          La <strong>puesta en marcha</strong> es la preparación inicial: creamos tu cuenta y las de
          tu equipo, dejamos listo tu negocio con las etapas y los mensajes de tu giro, importamos
          tu lista de clientes si nos la compartes y te damos una sesión para aprender a usarlo. La
          entregamos en un máximo de 2 días hábiles después de recibir tu pago.
        </p>
      </Section>

      <Section id={id('precio')} title="2. Plan Fundador: precio y pagos">
        <List>
          <li>
            <strong>Puesta en marcha:</strong> $990 MXN, en un solo pago. No es reembolsable
            (sección 3).
          </li>
          <li>
            <strong>Mensualidad:</strong> $699 MXN. Este precio se queda fijo durante 12 meses,
            contados desde tu alta. Del mes 13 en adelante, la mensualidad es de $799 MXN.
          </li>
          <li>Todos los precios son más IVA, que se agrega al facturar.</li>
          <li>
            Pagas por transferencia bancaria, cada mes y por adelantado. Te damos los datos para la
            transferencia por WhatsApp o correo.
          </li>
        </List>
        <p>
          Cada pago cubre un mes de servicio. En Configuración → Plan y uso ves hasta qué fecha está
          pagado tu plan.
        </p>
        <p>Si un pago no llega a tiempo:</p>
        <List>
          <li>te avisamos;</li>
          <li>con 7 días de atraso, te mandamos un recordatorio;</li>
          <li>
            con 15 días de atraso, podemos cancelar el servicio avisándote, y desde la cancelación
            tienes 30 días para exportar tus datos (sección 5).
          </li>
        </List>
        <p>Si necesitas factura, envíanos tus datos fiscales; la emitimos al recibir cada pago.</p>
        <p>
          Si tu negocio usa CierreFlow sin costo (por ejemplo, durante un piloto), los pagos no
          aplican hasta que contrates un plan de pago.
        </p>
      </Section>

      <Section id={id('reembolsos')} title="3. Pagos y reembolsos">
        <p>CierreFlow no tiene garantía de devolución ni reembolsos:</p>
        <List>
          <li>
            La <strong>puesta en marcha</strong> se paga una sola vez y no es reembolsable.
          </li>
          <li>
            La <strong>mensualidad</strong> se paga por adelantado, mes a mes. No hay reembolso de
            los periodos ya pagados, ni completos ni en parte.
          </li>
          <li>
            Si ya no quieres seguir, puedes cancelar cuando quieras (sección 4): no te cobramos el
            siguiente periodo.
          </li>
        </List>
      </Section>

      <Section id={id('cancelacion')} title="4. Cancelación">
        <p>
          Puedes cancelar cuando quieras, sin penalización y sin plazo forzoso: escríbenos por
          WhatsApp o a <ContactLink />.
        </p>
        <p>
          La cancelación aplica al terminar el periodo que ya pagaste: hasta ese día sigues usando
          CierreFlow normalmente y no te cobramos el siguiente periodo. Como la mensualidad se paga
          por adelantado, el periodo en curso no se reembolsa (sección 3).
        </p>
        <p>
          Puedes exportar tus datos antes de cancelar y hasta 30 días después de que termine el
          servicio (sección 5).
        </p>
      </Section>

      <Section id={id('tus-datos')} title="5. Tus datos son tuyos">
        <p>
          Todo lo que capturas en CierreFlow (clientes, oportunidades, tareas, notas e historial) es
          de tu negocio. Puedes exportarlo cuando quieras a Excel o CSV desde Configuración →
          Exportar datos; lo pueden hacer el propietario y los administradores del negocio.
        </p>
        <p>
          Si cancelas, tienes <strong>30 días naturales</strong> después de que termine el servicio
          para exportar tus datos. Pasado ese plazo los borramos por completo con nuestro
          procedimiento de cancelación: se borra tu negocio con todos sus datos y la cuenta del
          propietario. Las copias de respaldo cifradas se eliminan solas en un máximo de 90 días.
        </p>
      </Section>

      <Section id={id('encargado')} title="6. Los datos de tus clientes">
        <p>
          Los datos personales de tus clientes los decides capturar tú. Respecto de ellos, tu
          negocio es el <strong>responsable</strong> y CierreFlow es el <strong>encargado</strong>,
          en los términos de la Ley Federal de Protección de Datos Personales en Posesión de los
          Particulares. Por eso nos comprometemos a:
        </p>
        <List>
          <li>
            Tratarlos solo para darte el servicio y según tus instrucciones. No los usamos para nada
            más, no los vendemos y no los compartimos.
          </li>
          <li>
            Guardarlos con confidencialidad y con medidas de seguridad: conexión cifrada, separación
            entre negocios en la base de datos, contraseñas cifradas y respaldos cifrados.
          </li>
          <li>
            Usar solo estos subencargados: <strong>Supabase</strong> (base de datos y cuentas de
            acceso, con servidores en Estados Unidos), <strong>Cloudflare</strong> (aloja la
            aplicación) y <strong>GitHub</strong> (guarda los respaldos cifrados y no tiene la llave
            para leerlos). Si cambiamos alguno, te avisamos antes.
          </li>
          <li>
            Apoyarte cuando uno de tus clientes te pida ver sus datos, corregirlos o borrarlos.
          </li>
          <li>
            Avisarte sin demora si ocurre una vulneración de seguridad que afecte sus datos,
            explicándote qué pasó y qué hicimos, para que puedas informar a tus clientes.
          </li>
          <li>Borrarlos al terminar el servicio, como dice la sección 5.</li>
        </List>
        <p>
          Tú te comprometes a tener tu propio aviso de privacidad y el consentimiento que la ley te
          pida para guardar los datos de tus clientes y contactarlos.
        </p>
        <p>
          Cómo tratamos los datos de las personas que usan CierreFlow (tú y tu equipo) está en el{' '}
          <Link to="/privacidad" className="link">
            Aviso de privacidad
          </Link>
          .
        </p>
      </Section>

      <Section id={id('uso')} title="7. Uso aceptable">
        <List>
          <li>
            No captures datos personales sensibles, como información de salud, religión, origen
            étnico, orientación sexual u opiniones políticas, ni números de tarjeta o contraseñas.
          </li>
          <li>
            Los mensajes de WhatsApp los envías tú: CierreFlow prepara el texto y abre WhatsApp, y
            tú decides si lo mandas. Escribe solo a clientes que te dieron su consentimiento para
            contactarlos, y deja de escribirle a quien te lo pida.
          </li>
          <li>
            No uses CierreFlow para mandar publicidad que nadie pidió, para actividades ilegales ni
            para intentar ver datos de otros negocios.
          </li>
          <li>Cada persona usa su propia cuenta y cuida su contraseña.</li>
        </List>
        <p>
          Si alguien no cumple estas reglas, podemos suspender su acceso, avisándote antes salvo que
          haya un riesgo urgente.
        </p>
      </Section>

      <Section id={id('disponibilidad')} title="8. Disponibilidad">
        <p>
          Trabajamos para que CierreFlow esté disponible todo el tiempo, pero no podemos garantizar
          un 100%: puede haber interrupciones por mantenimiento o por fallas de nuestros
          proveedores. Si planeamos un mantenimiento, te avisamos antes cuando sea posible.
        </p>
      </Section>

      <Section id={id('soporte')} title="9. Soporte">
        <p>
          Respondemos por WhatsApp o correo (<ContactLink />) en máximo 1 día hábil (lunes a
          viernes, excepto días festivos).
        </p>
      </Section>

      <Section id={id('responsabilidad')} title="10. Límite de responsabilidad">
        <p>
          CierreFlow es una herramienta para organizar tu trabajo: las decisiones de venta y los
          mensajes a tus clientes son tuyos. En lo que la ley permita, nuestra responsabilidad total
          por cualquier reclamación relacionada con el servicio se limita a lo que nos pagaste en
          los 12 meses anteriores al hecho que la origine, y no respondemos por ventas o ganancias
          que dejes de obtener. Esto no limita los derechos que la ley te da y que no se pueden
          renunciar.
        </p>
      </Section>

      <Section id={id('cambios')} title="11. Cambios a estos términos">
        <p>
          Si cambiamos estos términos, te avisamos por WhatsApp o correo con al menos 15 días
          naturales de anticipación y publicamos la nueva versión en esta página. La próxima vez que
          entres a CierreFlow te pediremos aceptarla. Si no estás de acuerdo, puedes cancelar antes
          de que entre en vigor.
        </p>
      </Section>

      <Section id={id('jurisdiccion')} title="12. Ley aplicable y tribunales">
        <p>
          Estos términos se rigen por las leyes de México. Para cualquier controversia, tú y
          CierreFlow se someten a los tribunales competentes de Monterrey, Nuevo León, y renuncian a
          cualquier otro fuero que pudiera corresponderles.
        </p>
      </Section>

      <Section id={id('aceptacion')} title="13. Aceptación">
        <p>
          Cada persona acepta estos términos la primera vez que entra a CierreFlow y cada vez que
          cambian. La aceptación del propietario del negocio cuenta como la aceptación del negocio.
          Guardamos quién aceptó, qué versión y en qué fecha.
        </p>
      </Section>
    </div>
  )
}

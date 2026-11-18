import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { PageTitle } from '@/components/shared/page-title'
import { PilotContactLink } from '@/components/shared/pilot-contact'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  PRIVACY_NOTICE_REVIEWED,
  PRIVACY_NOTICE_UPDATED_AT,
  PRIVACY_RESPONSIBLE,
} from '@/features/legal/privacy-notice'
import { formatDate } from '@/lib/format'
import { pilot } from '@/lib/pilot'

function Pending({ children }: { children: ReactNode }) {
  return (
    <mark className="rounded-sm bg-warning-soft px-1 text-warning" data-testid="privacy-pending">
      {children}
    </mark>
  )
}

/** Correo o WhatsApp de contacto: el mismo del piloto cerrado. */
function Contact() {
  return pilot.closed ? <PilotContactLink /> : <Pending>[contacto pendiente de publicar]</Pending>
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

/**
 * Aviso de privacidad integral (Ley Federal de Protección de Datos Personales en Posesión de los Particulares,
 * DOF 20-03-2025). BORRADOR hasta que un abogado lo revise (PRIVACY_NOTICE_REVIEWED).
 */
export function PrivacyPage() {
  const { name, address } = PRIVACY_RESPONSIBLE
  return (
    <div className="min-h-svh bg-background text-foreground">
      <title>Aviso de privacidad · CierreFlow</title>
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 rounded-md font-semibold">
            <BrandMark className="size-7" />
            CierreFlow
          </Link>
          <Link to="/login" className="link text-sm">
            Iniciar sesión
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-10 px-4 py-10 sm:px-6">
        <div className="space-y-3">
          <PageTitle detail="integral">Aviso de privacidad</PageTitle>
          <p className="text-sm text-muted-foreground">
            Última actualización:{' '}
            <time dateTime={PRIVACY_NOTICE_UPDATED_AT}>
              {formatDate(`${PRIVACY_NOTICE_UPDATED_AT}T12:00:00Z`)}
            </time>
          </p>
        </div>

        {!PRIVACY_NOTICE_REVIEWED && (
          <Alert data-testid="privacy-draft" className="border-warning/40 bg-warning-soft">
            <TriangleAlertIcon aria-hidden="true" className="text-warning" />
            <AlertTitle className="text-warning">Borrador pendiente de revisión legal</AlertTitle>
            <AlertDescription className="text-foreground">
              Este aviso es un borrador que todavía no revisa un abogado. Describe lo que CierreFlow
              hace hoy con los datos, pero su redacción puede cambiar. Si tienes dudas, escríbenos a{' '}
              <Contact />.
            </AlertDescription>
          </Alert>
        )}

        <Section id="responsable" title="1. Quién es responsable de tus datos">
          <p>
            CierreFlow es un sistema para que los negocios lleven sus contactos, oportunidades de
            venta y tareas. El responsable del tratamiento de tus datos personales es{' '}
            {name ?? (
              <Pending>[nombre o razón social del responsable, pendiente de completar]</Pending>
            )}
            , con domicilio en{' '}
            {address ?? <Pending>[domicilio del responsable, pendiente de completar]</Pending>}.
            Para cualquier asunto de privacidad, escríbenos a <Contact />.
          </p>
        </Section>

        <Section id="datos" title="2. Qué datos tratamos">
          <p>
            <strong>Datos de las personas que usan CierreFlow</strong> (dueños, administradores y
            empleados de cada negocio): nombre, correo electrónico, contraseña (se guarda cifrada;
            nadie, ni nosotros, puede leerla), los negocios a los que perteneces y tu rol en cada
            uno, y un registro de quién hizo cada cambio y cuándo (la bitácora).
          </p>
          <p>
            <strong>Datos de cada negocio</strong> que el propio negocio decide capturar: nombre
            comercial, razón social, RFC, dirección, teléfono y correo del negocio.
          </p>
          <p>
            <strong>Datos de los clientes de cada negocio</strong>: nombre, correo, teléfono,
            empresa, puesto, notas, oportunidades de venta, tareas e historial de seguimiento. Estos
            datos los captura cada negocio sobre sus propios clientes.{' '}
            <strong>Respecto de ellos, el negocio es el responsable</strong> y CierreFlow actúa como
            encargado: los guarda y los procesa solo para prestarle el servicio, siguiendo sus
            instrucciones, y no los usa para nada más. Cada negocio solo puede ver los suyos.
          </p>
          <p>
            No pedimos datos personales sensibles (como salud, religión u origen étnico). Pedimos a
            los negocios no capturarlos en las notas.
          </p>
          <p>
            Para mantener tu sesión abierta, la aplicación guarda una llave de sesión en tu
            navegador. No usamos cookies de publicidad ni herramientas de rastreo o analítica.
          </p>
        </Section>

        <Section id="finalidades" title="3. Para qué los usamos">
          <p>Usamos los datos solo para estas finalidades, necesarias para el servicio:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Crear y administrar tu cuenta y darte acceso a los negocios donde participas.</li>
            <li>
              Guardar y mostrar a cada negocio sus contactos, oportunidades, tareas e historial.
            </li>
            <li>
              Proteger la cuenta y los datos: control de acceso, bitácora de cambios y respaldos.
            </li>
            <li>Darte soporte y atender tus solicitudes, incluidas las de derechos ARCO.</li>
          </ul>
          <p>
            No usamos tus datos para publicidad ni los vendemos. No tenemos finalidades secundarias.
          </p>
        </Section>

        <Section id="encargados" title="4. Dónde se guardan y quién nos ayuda">
          <p>
            Para operar CierreFlow usamos dos proveedores que tratan los datos por nuestra cuenta y
            solo para darnos su servicio (encargados):
          </p>
          <ul className="list-disc space-y-1 pl-6">
            <li>
              <strong>Supabase</strong>: base de datos y cuentas de acceso. Los datos se guardan en
              servidores ubicados en <strong>Estados Unidos</strong> (región de Oregón).
            </li>
            <li>
              <strong>Cloudflare</strong>: aloja la aplicación y la entrega a tu navegador desde su
              red de servidores en varios países.
            </li>
          </ul>
          <p>
            Además, guardamos una copia de seguridad cifrada de la base de datos una vez por semana,
            en un repositorio privado de GitHub; solo nosotros tenemos la llave para descifrarla.
          </p>
          <p>
            No compartimos tus datos con otras personas o empresas, salvo que una autoridad
            competente lo ordene conforme a la ley.
          </p>
        </Section>

        <Section id="conservacion" title="5. Cuánto tiempo los conservamos">
          <ul className="list-disc space-y-1 pl-6">
            <li>
              Los datos de tu cuenta y de tu negocio, mientras la cuenta esté activa o hasta que nos
              pidas cancelarlos.
            </li>
            <li>
              La <strong>bitácora de cambios se borra automáticamente a los 12 meses</strong>. Desde
              noviembre de 2026, en los contactos, las oportunidades y los datos del negocio guarda
              solo qué campos cambiaron, quién y cuándo, sin los valores.
            </li>
            <li>
              Lo que un negocio manda a la papelera (contactos y oportunidades){' '}
              <strong>se borra definitivamente a los 30 días</strong>, salvo que el negocio lo
              restaure antes. Los registros de uso del plan se borran a los 12 meses.
            </li>
            <li>
              Las copias de seguridad cifradas se conservan 90 días y después se borran
              automáticamente.
            </li>
          </ul>
        </Section>

        <Section id="arco" title="6. Tus derechos (ARCO) y cómo ejercerlos">
          <p>
            Tienes derecho a <strong>acceder</strong> a tus datos, <strong>rectificarlos</strong> si
            son inexactos, <strong>cancelarlos</strong> y <strong>oponerte</strong> a su tratamiento
            (derechos ARCO), así como a revocar tu consentimiento. Muchos datos los puedes corregir
            tú mismo en <strong>Mi perfil</strong> y en la configuración de tu negocio.
          </p>
          <p>
            Para ejercerlos, escríbenos a <Contact /> desde el correo de tu cuenta, con:
          </p>
          <ul className="list-disc space-y-1 pl-6">
            <li>tu nombre y el medio por el que quieres recibir la respuesta;</li>
            <li>qué derecho quieres ejercer y sobre qué datos;</li>
            <li>un documento que acredite tu identidad (o la de tu representante).</li>
          </ul>
          <p>
            Te responderemos dentro de los plazos que fija la ley. Ejercer estos derechos es
            gratuito.
            {!PRIVACY_NOTICE_REVIEWED && (
              <>
                {' '}
                <Pending>[Pendiente de la revisión legal: confirmar los plazos exactos]</Pending>
              </>
            )}
          </p>
          <p>
            <strong>Si eres cliente de un negocio que usa CierreFlow</strong>, ese negocio es el
            responsable de tus datos: dirígete a él. Si nos escribes a nosotros, le avisaremos y lo
            apoyaremos para que te responda.
          </p>
          <p>
            Si consideras que tu derecho a la protección de datos fue vulnerado, puedes acudir a la
            Secretaría Anticorrupción y Buen Gobierno, autoridad en la materia.
          </p>
        </Section>

        <Section id="seguridad" title="7. Cómo protegemos los datos">
          <p>
            La conexión siempre va cifrada (HTTPS). La base de datos impide que una persona vea los
            datos de un negocio al que no pertenece. Las contraseñas se guardan cifradas y los
            respaldos van cifrados.
          </p>
        </Section>

        <Section id="cambios" title="8. Cambios a este aviso">
          <p>
            Si cambiamos este aviso, publicaremos la nueva versión en esta misma página con su fecha
            de actualización.
          </p>
        </Section>
      </main>
    </div>
  )
}

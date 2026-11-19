-- Términos y condiciones, versión 2 (2026-11-19). Cambios pedidos por el usuario antes del primer despliegue:
-- puesta en marcha en máximo 2 días hábiles, plazos de cobranza (7 y 15 días), factura, devolución de la garantía en
-- máximo 10 días hábiles, aviso de vulneraciones de seguridad y respuesta de soporte en máximo 1 día hábil.
-- El texto está en src/features/legal/terms-content.tsx (TERMS_VERSION = '2026-11-19.2'). Pruebas: pgTAP 994.
--
-- Es la forma de cambiar los términos de aquí en adelante (docs/OPERACION-PILOTO.md §7A): una migración que agrega la
-- versión nueva y el texto nuevo en la app, desplegados juntos. Al entrar, cada persona acepta la versión vigente.

-- Más de una versión el mismo día: el día y ".N" (2 a 9). max(version) sigue dando la vigente como texto:
-- '2026-11-19' < '2026-11-19.2' < '2026-11-20'.
alter table public.terms_versions drop constraint terms_versions_version_check;
alter table public.terms_versions add constraint terms_versions_version_check
  check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[2-9])?$');

insert into public.terms_versions (version, summary)
values ('2026-11-19.2',
        'Agregamos plazos: la puesta en marcha se entrega en máximo 2 días hábiles; si un pago se atrasa, te mandamos un '
        'recordatorio a los 7 días y podemos cancelar a los 15; emitimos factura al recibir cada pago; la garantía se '
        'devuelve en máximo 10 días hábiles; te avisamos sin demora de una vulneración de seguridad; y respondemos en '
        'máximo 1 día hábil.');

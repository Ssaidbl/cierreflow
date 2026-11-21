-- Términos y condiciones, versión 3 (2026-11-21.1). Decisión de negocio del usuario (2026-11-21): se quita la
-- garantía de 30 días y cualquier reembolso por satisfacción. La política nueva:
--   · la puesta en marcha se paga una sola vez y no es reembolsable;
--   · la mensualidad se paga por adelantado, mes a mes;
--   · se puede cancelar cuando sea: la cancelación aplica al terminar el periodo ya pagado y no se cobra el siguiente;
--   · no hay reembolso de periodos ya pagados;
--   · los datos se pueden exportar antes de cancelar; el borrado sigue igual (Términos §5, aviso de privacidad y
--     docs/OPERACION-PILOTO.md §5).
-- El texto está en src/features/legal/terms-content.tsx (TERMS_VERSION = '2026-11-21.1'). Pruebas: pgTAP 994 y 995.
--
-- Quien aceptó la versión 2 tiene que aceptar la 3 al entrar: la vigente es max(version) y get_terms_status solo da
-- por aceptada esa (migración 20261119200000). Las aceptaciones anteriores se conservan.

-- La versión de un día también puede llevar ".1" (antes solo ".2" a ".9"). max(version) sigue dando la vigente como
-- texto: '2026-11-19.2' < '2026-11-21' < '2026-11-21.1' < '2026-11-21.2' < '2026-11-22'.
alter table public.terms_versions drop constraint terms_versions_version_check;
alter table public.terms_versions add constraint terms_versions_version_check
  check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[1-9])?$');

insert into public.terms_versions (version, summary)
values ('2026-11-21.1',
        'Quitamos la garantía de 30 días. La puesta en marcha se paga una sola vez y no es reembolsable. La '
        'mensualidad se paga por adelantado, mes a mes. Puedes cancelar cuando quieras: la cancelación aplica al '
        'terminar el periodo que ya pagaste y no se cobra el siguiente; no hay reembolso de periodos ya pagados. '
        'Puedes exportar tus datos antes de cancelar; el plazo para exportarlos después y su borrado no cambian.');

-- La descripción de la función hablaba de la garantía. La función no cambia: sigue pudiendo terminar el servicio
-- antes del último día pagado si el cliente lo pide, pero ya no hay nada que devolver.
comment on function private.admin_cancel_plan(uuid, date) is
  'Solo el administrador. Cancela el plan: el servicio sigue hasta "pagado hasta" (o hasta p_service_ends_on, entre '
  'hoy y esa fecha, si el cliente pide terminar antes; sin reembolso) y después hay 30 días para exportar los datos '
  '(Términos y condiciones §4 y §5). docs/OPERACION-PILOTO.md §5C.';

# Respaldos de la base de producción

Supabase Free no tiene respaldos descargables. Para no perder datos sin pagar el plan Pro, **un workflow de GitHub Actions respalda la base cada domingo**, la **cifra** y guarda solo el archivo cifrado. Costo: $0. El repositorio es privado y el respaldo usa una parte mínima de los 2,000 minutos al mes y de los 500 MB de artefactos que GitHub da gratis.

| Qué | Cómo |
| --- | --- |
| Cuándo | Domingos 04:23 (hora de la Ciudad de México), y a mano cuando quieras. |
| Qué incluye | Los datos de `auth` (cuentas de acceso) y `public` (la app), más el esquema y los roles como referencia (`supabase db dump`). También `migraciones.txt`, las migraciones aplicadas en producción en ese momento, y `commit.txt`, el commit del repo. Storage no se respalda: la app no lo usa y sus tablas vacías rompían la restauración. |
| Cifrado | [age](https://age-encryption.org) con la librería oficial en JavaScript (`age-encryption`). Se cifra con la **llave pública** (`deploy/backups/recipient.txt`, en el repo) y solo se descifra con la **llave privada**, que tienes tú. **La llave privada nunca está en GitHub ni en el repo**, así que GitHub no puede leer los respaldos. |
| Dónde | Artefacto del workflow "Respaldo semanal de producción", en el repo privado. **Solo se sube el `.age`**: un paso lo comprueba antes de subir y lo sin cifrar se borra del runner (`shred`). |
| Cuánto duran | 90 días (unos 12 respaldos); después GitHub los borra solo. |
| Archivos | `.github/workflows/respaldo-semanal.yml` y `scripts/backup-keys.mjs`. |

## 1. Configuración (una sola vez, la haces tú)

Todo en la terminal de Ubuntu, dentro del proyecto. Ningún comando te pide pegar nada en el chat.

**1. Crear las llaves.** La privada se guarda **fuera** del repo (el script se niega a guardarla dentro):

```bash
cd ~/cierreflow && pnpm backup:keygen ~/cierreflow-respaldos.agekey
```

Guarda una copia de `~/cierreflow-respaldos.agekey` fuera de la computadora, por ejemplo en tu gestor de contraseñas como nota segura. **Si la pierdes, nadie puede abrir los respaldos.** El comando también escribe la llave pública en `deploy/backups/recipient.txt`; esa sí va al repo, porque solo sirve para cifrar.

**2. Darle a GitHub la conexión a la base**, como secret cifrado del repositorio:
1. En el panel de Supabase: **Connect → Connection string → Session pooler**. Copia la cadena: `postgresql://postgres.dpqcnkhzsamtifyxiaux:[YOUR-PASSWORD]@aws-0-us-west-2.pooler.supabase.com:5432/postgres`.
2. Cambia `[YOUR-PASSWORD]` por la contraseña de la base. Si tiene caracteres como `@ : / ? #`, conviene cambiarla en el panel por una sin ellos: dentro de una URL esos caracteres rompen la cadena.
3. Corre este comando y, cuando lo pida, pega la cadena **en tu terminal** (no se ve al pegar):

```bash
gh secret set SUPABASE_DB_URL --repo Ssaidbl/cierreflow
```

Se usa el *session pooler* porque la conexión directa de Supabase Free solo funciona por IPv6, y los runners de GitHub usan IPv4.

**3. Primer respaldo, a mano**, después de que la llave pública esté en el repo:

```bash
gh workflow run respaldo-semanal.yml --repo Ssaidbl/cierreflow
```

```bash
gh run watch --repo Ssaidbl/cierreflow
```

## 2. Descargar y comprobar un respaldo

```bash
gh run list --workflow respaldo-semanal.yml --repo Ssaidbl/cierreflow --limit 5
```

```bash
gh run download <ID-de-la-corrida> --repo Ssaidbl/cierreflow --dir ~/respaldos-cierreflow
```

```bash
pnpm backup:verify ~/respaldos-cierreflow/<carpeta>/<archivo>.tar.gz.age ~/cierreflow-respaldos.agekey
```

`verify` solo comprueba que se descifra con tu llave; no escribe nada sin cifrar.

## 3. Restaurar (solo en una emergencia)

**El procedimiento paso a paso está en `OPERACION-PILOTO.md` §6.** En resumen: proyecto nuevo, migraciones del repo con `db push` y luego **solo** `data.sql`. **No restaures con `schema.sql`:** la prueba de restauración mostró que deja a `anon` y `authenticated` con privilegios que las migraciones quitan (133 privilegios de más y columnas protegidas editables) y que no trae los triggers de `auth.users`. Se guarda solo como referencia.

## 4. Prueba de restauración (cada 3 meses)

Se hace en un proyecto de Supabase **local y temporal**, nunca en producción ni en la base de desarrollo:
1. `supabase stop` en el proyecto, para liberar memoria.
2. `supabase init` en una carpeta temporal, con Storage encendido y lo demás apagado, y `supabase start`.
3. Pasos 3 a 5 de `OPERACION-PILOTO.md` §6, apuntando a `postgresql://postgres:postgres@127.0.0.1:54322/postgres` (en `docker run`, con `--network host`).
4. Copiar `supabase/tests` a esa carpeta y correr `supabase test db`: deben pasar todas.
5. `supabase stop --no-backup`, borrar lo descifrado con `shred` y volver a `supabase start` en el proyecto.

Resultado de la primera prueba (sesión 9B): `OPERACION-PILOTO.md` §6.

## 5. Si un respaldo falla

GitHub te avisa por correo cuando un workflow falla. Causas probables:

| Mensaje | Qué hacer |
| --- | --- |
| "Falta deploy/backups/recipient.txt" | Paso 1 de la configuración. |
| "Falta el secret SUPABASE_DB_URL" | Paso 2. |
| Error de conexión o de contraseña | La contraseña de la base cambió: repite el paso 2. |
| El proyecto de Supabase está en pausa | Supabase Free pausa un proyecto tras 1 semana sin actividad. Reactívalo en el panel. |

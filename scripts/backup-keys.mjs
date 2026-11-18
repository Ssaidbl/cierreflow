#!/usr/bin/env node
/**
 * Llaves de los respaldos (docs/RESPALDOS.md). Cifrado age (https://age-encryption.org) con la librería oficial
 * en JavaScript: el respaldo se cifra con la llave PÚBLICA (deploy/backups/recipient.txt, va en el repo) y solo
 * se descifra con la llave PRIVADA, que vive fuera del repo y de GitHub.
 *
 *   pnpm backup:keygen ~/cierreflow-respaldos.agekey      crea la llave privada y guarda la pública en el repo
 *   pnpm backup:decrypt <respaldo.age> <llave> <salida>   descifra un respaldo
 *   pnpm backup:verify <respaldo.age> <llave>             comprueba que se descifra (sin escribir nada)
 *   node scripts/backup-keys.mjs encrypt <entrada> <salida.age>   (lo usa el workflow)
 *   node scripts/backup-keys.mjs check                             (revisa la llave pública)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as age from 'age-encryption'

const ROOT = path.resolve(import.meta.dirname, '..')
const RECIPIENT_FILE = path.join(ROOT, 'deploy/backups/recipient.txt')
const AGE_HEADER = 'age-encryption.org/v1'

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function readRecipient() {
  if (!existsSync(RECIPIENT_FILE)) {
    fail('Falta deploy/backups/recipient.txt: genera las llaves con `pnpm backup:keygen <ruta>`.')
  }
  const recipient = readFileSync(RECIPIENT_FILE, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#'))
  if (!recipient || !/^age1[02-9ac-hj-np-z]{58}$/.test(recipient)) {
    fail('deploy/backups/recipient.txt no tiene una llave pública age válida (age1…).')
  }
  return recipient
}

function readIdentity(file) {
  if (!file || !existsSync(file)) fail(`No existe la llave privada: ${file ?? '(sin ruta)'}`)
  const identity = readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('AGE-SECRET-KEY-'))
  if (!identity) fail(`${file} no contiene una llave privada age (AGE-SECRET-KEY-…).`)
  return identity
}

async function keygen(target) {
  if (!target)
    fail(
      'Indica dónde guardar la llave privada, fuera del repo: pnpm backup:keygen ~/cierreflow-respaldos.agekey',
    )
  const file = path.resolve(target)
  if (file === ROOT || file.startsWith(`${ROOT}${path.sep}`)) {
    fail(
      'La llave privada NO puede guardarse dentro del repositorio. Usa una ruta fuera, p. ej. ~/cierreflow-respaldos.agekey',
    )
  }
  if (existsSync(file))
    fail(`${file} ya existe: no la sobrescribo (perderías acceso a los respaldos anteriores).`)
  const identity = await age.generateIdentity()
  const recipient = await age.identityToRecipient(identity)
  writeFileSync(
    file,
    `# Llave privada de los respaldos de CierreFlow. Sin ella no se pueden descifrar.\n# Guárdala también fuera de esta computadora (p. ej. en tu gestor de contraseñas). Nunca en Git.\n# Llave pública: ${recipient}\n${identity}\n`,
    { mode: 0o600, flag: 'wx' },
  )
  writeFileSync(
    RECIPIENT_FILE,
    `# Llave PÚBLICA para cifrar los respaldos (docs/RESPALDOS.md). Es seguro tenerla en el repo.\n${recipient}\n`,
  )
  console.log(`✔ Llave privada guardada en ${file} (solo tu usuario puede leerla).`)
  console.log(`✔ Llave pública guardada en deploy/backups/recipient.txt: ${recipient}`)
  console.log('  Guarda una copia de la llave privada fuera de esta computadora.')
}

async function encrypt(input, output) {
  if (!input || !output) fail('Uso: node scripts/backup-keys.mjs encrypt <entrada> <salida.age>')
  const encrypter = new age.Encrypter()
  encrypter.addRecipient(readRecipient())
  const ciphertext = await encrypter.encrypt(readFileSync(input))
  if (new TextDecoder().decode(ciphertext.slice(0, AGE_HEADER.length)) !== AGE_HEADER) {
    fail('El archivo cifrado no tiene la cabecera de age: no se escribe nada.')
  }
  writeFileSync(output, ciphertext, { mode: 0o600 })
  console.log(`✔ Cifrado: ${path.basename(output)} (${ciphertext.length} bytes)`)
}

async function decryptBytes(input, identityFile) {
  const data = readFileSync(input)
  if (new TextDecoder().decode(data.slice(0, AGE_HEADER.length)) !== AGE_HEADER) {
    fail(`${input} no es un archivo cifrado con age.`)
  }
  const decrypter = new age.Decrypter()
  decrypter.addIdentity(readIdentity(identityFile))
  try {
    return await decrypter.decrypt(data)
  } catch {
    return fail(
      'No se pudo descifrar: la llave no corresponde a este respaldo o el archivo está dañado.',
    )
  }
}

const [command, ...args] = process.argv.slice(2)
switch (command) {
  case 'keygen':
    await keygen(args[0])
    break
  case 'check':
    console.log(`✔ Llave pública válida: ${readRecipient()}`)
    break
  case 'encrypt':
    await encrypt(args[0], args[1])
    break
  case 'decrypt': {
    const [input, identityFile, output] = args
    if (!input || !identityFile || !output)
      fail('Uso: pnpm backup:decrypt <respaldo.age> <llave> <salida.tar.gz>')
    if (existsSync(output)) fail(`${output} ya existe: no lo sobrescribo.`)
    writeFileSync(output, await decryptBytes(input, identityFile), { mode: 0o600, flag: 'wx' })
    console.log(`✔ Descifrado en ${output}. Es información personal: bórralo cuando termines.`)
    break
  }
  case 'verify': {
    const plain = await decryptBytes(args[0], args[1])
    console.log(`✔ Se descifra correctamente (${plain.length} bytes sin cifrar).`)
    break
  }
  default:
    fail('Comandos: keygen | check | encrypt | decrypt | verify (ver el encabezado del script).')
}

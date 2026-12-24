import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import * as pkg from '../src/index.js'

const leer = (ruta) => readFile(new URL(`../${ruta}`, import.meta.url), 'utf8')
const leerJson = async (ruta) => JSON.parse(await leer(ruta))

test('jsr.json y package.json publican la misma versión, licencia y entrada', async () => {
  const [jsr, npm] = await Promise.all([leerJson('jsr.json'), leerJson('package.json')])
  assert.equal(jsr.version, npm.version, 'Sube la versión en los dos archivos')
  assert.equal(jsr.license, npm.license)
  assert.equal(jsr.exports, npm.exports['.'].default)
  assert.equal(jsr.name.split('/')[1], npm.name)
})

test('src/index.d.ts declara exactamente lo que exporta src/index.js', async () => {
  const [tipos, codigo] = await Promise.all([leer('src/index.d.ts'), leer('src/index.js')])
  const declaradas = [...tipos.matchAll(/^export declare (?:const|function) (\w+)/gm)].map((m) => m[1])
  assert.deepEqual(declaradas.sort(), Object.keys(pkg).sort())
  // Sin esta directiva JSR ignora los tipos y rechaza el paquete.
  assert.match(codigo, /^\/\* @ts-self-types="\.\/index\.d\.ts" \*\/\r?\n/)
})

test('el ejemplo de la documentación de tipos da lo que promete', () => {
  assert.equal(pkg.esEcli('ECLI:ES:TS:2021:1234'), true)
  assert.deepEqual(pkg.citasSinRespaldo('Según la STS 1234/2021, procede el recurso.', []), [
    { cita: 'STS 1234/2021', indice: 9 },
  ])
  assert.equal(pkg.ecliDesdeRoj('STSJ CAT 1234/2020'), 'ECLI:ES:TSJCAT:2020:1234')
})

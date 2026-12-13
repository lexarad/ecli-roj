import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import * as pkg from '../src/index.js'
import * as web from '../docs/verificador.js'

const MARCA_INICIO = '// ═══ INICIO SINCRONIZADO CON src/index.js ═══'
const MARCA_FIN = '// ═══ FIN SINCRONIZADO CON src/index.js ═══'

function normalizarSaltos(s) {
  return s.replace(/\r\n/g, '\n').trim()
}

test('docs/verificador.js está sincronizado carácter a carácter con src/index.js', async () => {
  const [srcRaw, docsRaw] = await Promise.all([
    readFile(new URL('../src/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../docs/verificador.js', import.meta.url), 'utf8'),
  ])

  const srcNorm = normalizarSaltos(srcRaw)
  const docsNorm = normalizarSaltos(docsRaw)

  const iInicio = docsNorm.indexOf(MARCA_INICIO)
  const iFin = docsNorm.indexOf(MARCA_FIN)
  assert.ok(iInicio !== -1, 'Falta la marca de inicio de sincronización en docs/verificador.js')
  assert.ok(iFin > iInicio, 'Falta la marca de fin de sincronización en docs/verificador.js')

  const bloqueDocs = docsNorm.slice(iInicio + MARCA_INICIO.length, iFin).trim()
  assert.equal(
    bloqueDocs,
    srcNorm,
    'docs/verificador.js se ha desincronizado de src/index.js: actualiza el bloque sincronizado',
  )

  // Todas las exportaciones públicas de src/index.js existen y se comportan igual en docs/verificador.js
  for (const clave of Object.keys(pkg)) {
    assert.ok(clave in web, `Falta la exportación «${clave}» en docs/verificador.js`)
  }

  const muestras = [
    'ECLI:ES:TS:2021:1234',
    'ROJ: STS 1234/2021',
    'el Tribunal Constitucional, en su sentencia 190/2020, declaró lo contrario.',
    'mi sentencia de divorcio de 2019',
  ]
  for (const m of muestras) {
    assert.equal(web.esEcli(m), pkg.esEcli(m))
    assert.equal(web.esRoj(m), pkg.esRoj(m))
    assert.equal(web.esIdentificadorValido(m), pkg.esIdentificadorValido(m))
    assert.equal(web.normalizarIdentificador(m), pkg.normalizarIdentificador(m))
    assert.deepEqual(web.parseEcli(m), pkg.parseEcli(m))
    assert.deepEqual(web.parseRoj(m), pkg.parseRoj(m))
    assert.equal(web.citaJurisprudencia(m), pkg.citaJurisprudencia(m))
    assert.deepEqual(web.detectarCitas(m), pkg.detectarCitas(m))
    assert.deepEqual(
      web.citasSinRespaldo(m, ['ROJ: STS 1234/2021']),
      pkg.citasSinRespaldo(m, ['ROJ: STS 1234/2021']),
    )
  }
})

test('analizarBorrador evalúa el ejemplo precargado diferenciando respaldo y desglose ECLI/ROJ', () => {
  const res = web.analizarBorrador(web.EJEMPLO_BORRADOR, web.EJEMPLO_DECLARADOS)

  assert.equal(res.totalCitas, 3)
  assert.equal(res.totalSinRespaldo, 1)

  const respaldadas = res.citas.filter((c) => c.respaldada)
  const sinRespaldo = res.citas.filter((c) => !c.respaldada)
  assert.equal(respaldadas.length, 2)
  assert.equal(sinRespaldo.length, 1)
  assert.match(respaldadas[0].cita, /STS 1234\/2021/)
  assert.equal(respaldadas[1].cita, 'ECLI:ES:TS:2021:1234')
  assert.match(sinRespaldo[0].cita, /Tribunal Constitucional, en su sentencia 190\/2020/)

  const ecli = res.identificadores.find((x) => x.tipo === 'ECLI')
  const roj = res.identificadores.find((x) => x.tipo === 'ROJ')
  assert.ok(ecli)
  assert.deepEqual(ecli.desglose, { pais: 'ES', tribunal: 'TS', anio: 2021, numero: '1234' })
  assert.deepEqual(
    ecli.enlaces.map((e) => e.url),
    [web.URL_CENDOJ, web.URL_ECLI_EU],
  )
  assert.ok(roj)
  assert.deepEqual(roj.desglose, { tribunal: 'STS', numero: 1234, anio: 2021 })
})

test('analizarBorrador señala identificadores mal formados y no confunde leyes con ROJ', () => {
  const res = web.analizarBorrador(
    'Según la Ley 39/2015 y ECLI:ES:TS:21:1234, véase la SAP 55/2018.',
    'sentencia inventada 2020',
  )
  // Ley 39/2015 no debe aparecer como ROJ
  assert.ok(!res.identificadores.some((i) => /39\/2015/.test(i.id)))
  // ECLI con año de 2 cifras y el declarado inválido quedan marcados como inválidos
  const invalidos = res.identificadores.filter((i) => !i.valido)
  assert.equal(invalidos.length, 2)
  // SAP 55/2018 sí es un ROJ válido aunque no esté respaldado
  const sap = res.identificadores.find((i) => i.tipo === 'ROJ')
  assert.deepEqual(sap?.desglose, { tribunal: 'SAP', numero: 55, anio: 2018 })
  assert.equal(res.totalSinRespaldo, 1)
})

test('docs/ no usa APIs de inyección HTML ni llamadas de red y montarVerificador es inmune a XSS', async () => {
  const [html, js] = await Promise.all([
    readFile(new URL('../docs/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../docs/verificador.js', import.meta.url), 'utf8'),
  ])

  const prohibidos = [
    /\binnerHTML\b/,
    /\bouterHTML\b/,
    /\binsertAdjacentHTML\b/,
    /\bdocument\.write\b/,
    /\beval\s*\(/,
    /\bfetch\s*\(/,
    /\bXMLHttpRequest\b/,
    /\bsendBeacon\b/,
  ]
  for (const patron of prohibidos) {
    assert.ok(!patron.test(js), `Patrón prohibido ${patron} encontrado en docs/verificador.js`)
    assert.ok(!patron.test(html), `Patrón prohibido ${patron} encontrado en docs/index.html`)
  }

  // Simulación de DOM mínimo para verificar que una carga XSS entra solo por textContent
  function crearNodoFalso(tag) {
    const atributos = new Map()
    const listeners = new Map()
    return {
      tagName: tag.toUpperCase(),
      className: '',
      value: '',
      _text: '',
      children: [],
      set innerHTML(_v) {
        throw new Error('Prohibido usar innerHTML')
      },
      set textContent(v) {
        this._text = String(v)
      },
      get textContent() {
        return this._text
      },
      setAttribute(k, v) {
        if (k === 'href' && !/^https:\/\//.test(String(v))) {
          throw new Error(`URL no permitida en href: ${v}`)
        }
        atributos.set(k, String(v))
      },
      getAttribute(k) {
        return atributos.get(k) ?? null
      },
      appendChild(hijo) {
        this.children.push(hijo)
        return hijo
      },
      replaceChildren(...hijos) {
        this.children = [...hijos]
      },
      addEventListener(ev, fn) {
        listeners.set(ev, fn)
      },
      disparar(ev) {
        listeners.get(ev)?.()
      },
      focus() {},
    }
  }

  const ids = {
    'borrador-texto': crearNodoFalso('textarea'),
    'borrador-declarados': crearNodoFalso('input'),
    'verificador-resumen': crearNodoFalso('div'),
    'verificador-citas': crearNodoFalso('ul'),
    'verificador-ids': crearNodoFalso('ul'),
    'btn-ejemplo': crearNodoFalso('button'),
    'btn-limpiar': crearNodoFalso('button'),
  }
  const docFalso = {
    getElementById: (id) => ids[id] ?? null,
    createElement: (tag) => crearNodoFalso(tag),
  }

  const ctrl = web.montarVerificador(docFalso)
  assert.ok(ctrl)
  assert.equal(ids['verificador-citas'].children.length, 3)

  // Inyección XSS en ambos campos
  ids['borrador-texto'].value =
    '<img src=x onerror=alert(1)> el Tribunal Supremo, en sentencia 44/2022, dijo <script>alert(1)</script>'
  ids['borrador-declarados'].value = 'javascript:alert(1), <svg onload=alert(1)>'
  ids['borrador-texto'].disparar('input')

  assert.equal(ids['verificador-citas'].children.length, 1)
  assert.equal(ids['verificador-ids'].children.length, 2)
})

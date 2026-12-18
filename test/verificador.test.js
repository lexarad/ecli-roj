import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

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
  assert.match(respaldadas[0].cita, /STS 99999\/2021/)
  assert.equal(respaldadas[1].cita, 'ECLI:ES:TS:2021:99999')
  assert.match(sinRespaldo[0].cita, /Tribunal Constitucional, en su sentencia 9190\/2020/)

  const ecli = res.identificadores.find((x) => x.tipo === 'ECLI')
  const roj = res.identificadores.find((x) => x.tipo === 'ROJ')
  assert.ok(ecli)
  assert.deepEqual(ecli.desglose, { pais: 'ES', tribunal: 'TS', anio: 2021, numero: '99999' })
  assert.deepEqual(
    ecli.enlaces.map((e) => e.url),
    [web.URL_CENDOJ, web.URL_ECLI_EU],
  )
  assert.ok(roj)
  assert.deepEqual(roj.desglose, { tribunal: 'STS', numero: 99999, anio: 2021, sede: null })
  // Los dos declarados respaldan una cita del texto: son los únicos que pueden ir en verde.
  assert.ok(ecli.respalda)
  assert.ok(roj.respalda)
})

test('el ejemplo precargado se presenta como inventado y vive en una sola fuente', async () => {
  assert.match(web.EJEMPLO_BORRADOR, /ejemplo inventado/i)
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
  // El HTML no lleva una segunda copia del ejemplo: los campos van vacíos y los
  // rellena verificador.js.
  assert.match(html, /<textarea[^>]*id="borrador-texto"[^>]*><\/textarea>/)
  const campo = html.match(/<input[^>]*id="borrador-declarados"[^>]*>/)?.[0] ?? ''
  assert.ok(campo, 'falta el campo de declarados')
  assert.doesNotMatch(campo, /\svalue=/)
  assert.ok(!html.includes(web.EJEMPLO_DECLARADOS))
})

test('un identificador con caracteres pegados no sale como forma correcta', () => {
  for (const texto of ['ROJ: STS 1234/20212', 'Como dice la STS 1234/20212, el plazo…']) {
    const res = web.analizarBorrador(texto, '')
    assert.ok(!res.identificadores.some((i) => i.valido), texto)
    assert.ok(res.citas.length >= 1, texto)
    assert.ok(res.citas.every((c) => !c.respaldada), texto)
  }
  const conDeclarado = web.analizarBorrador('Como dice la STS 1234/20212.', 'STS 1234/2021')
  assert.ok(conDeclarado.citas.every((c) => !c.respaldada))

  const sufijo = web.analizarBorrador('Véase ECLI:ES:TS:2021:1234-B.', 'ECLI:ES:TS:2021:1234')
  const enTexto = sufijo.identificadores.filter((i) => i.enTexto)
  assert.equal(enTexto.length, 1)
  assert.equal(enTexto[0].id, 'ECLI:ES:TS:2021:1234-B')
  assert.equal(enTexto[0].valido, false)
  assert.equal(sufijo.totalSinRespaldo, 1)
})

test('un ROJ con sede es forma correcta y su ECLI lo respalda', () => {
  const res = web.analizarBorrador(
    'Según la STSJ CAT 1234/2020 y la SAP M 1234/2020, procede.',
    'ECLI:ES:TSJCAT:2020:1234, ROJ: SAP M 1234/2020',
  )
  assert.equal(res.totalSinRespaldo, 0)
  const stsj = res.identificadores.find((i) => i.normalizado === 'STSJCAT1234/2020')
  assert.ok(stsj?.valido)
  assert.equal(stsj.desglose.sede, 'CAT')
  assert.match(web.describirDesglose(stsj), /Sede CAT/)
})

test('leyes y repertorios privados declarados no salen como ROJ', () => {
  const declarados = 'RJ 2019/1234, JUR 2020/1, AC 2019/5, RTC 1999/1, Ley 39/2015, LO 6/1985, RD 1/2021, RDL 5/2020'
  const res = web.analizarBorrador('', declarados)
  assert.equal(res.identificadores.length, 8)
  for (const i of res.identificadores) {
    assert.equal(i.valido, false, i.id)
    assert.notEqual(i.tipo, 'ROJ', i.id)
    assert.match(web.describirDesglose(i), /Forma incorrecta/, i.id)
  }
})

test('el respaldo exige igualdad del identificador', () => {
  const res = web.analizarBorrador('Véase ECLI:ES:TS:2021:12345.', 'ECLI:ES:TS:2021:1234')
  assert.equal(res.totalSinRespaldo, 1)
  const declarado = res.identificadores.find((i) => i.declarado)
  assert.equal(declarado.respalda, false)
})

test('los textos prometen solo la forma: «Forma correcta» y la aclaración', () => {
  const res = web.analizarBorrador('Véase la STS 1234/2021 (ECLI:ES:TS:2021:1234).', '')
  for (const i of res.identificadores) {
    const texto = web.describirDesglose(i)
    assert.match(texto, /^Forma correcta/)
    assert.doesNotMatch(texto, /válid/i)
    // Sin declarar no respaldan nada: no pueden ir en verde.
    assert.equal(i.respalda, false)
  }
  assert.match(web.AVISO_FORMA, /no comprueba que la resoluci[óo]n exista/)
})

test('un ECLI de otro país queda fuera de alcance, sin CENDOJ ni «Forma incorrecta»', () => {
  const res = web.analizarBorrador('Véase ECLI:EU:C:2019:801 y ECLI:FR:CCASS:2020:C100123.', '')
  assert.equal(res.identificadores.length, 2)
  for (const i of res.identificadores) {
    assert.equal(i.fueraDeAlcance, true, i.id)
    assert.ok(!i.enlaces.some((e) => e.url === web.URL_CENDOJ), i.id)
    const texto = web.describirDesglose(i)
    assert.match(texto, /fuera de alcance \(solo jurisdicción española\)/)
    assert.doesNotMatch(texto, /Forma (in)?correcta/)
  }
})

test('el enlace europeo lleva al buscador ECLI de e-justice', () => {
  assert.equal(
    web.URL_ECLI_EU,
    'https://e-justice.europa.eu/topics/legislation-and-case-law/european-case-law-identifier-ecli-search-engine_es',
  )
})

test('los casos de ejemplo se presentan como inventados y dan el resultado que anuncia su botón', () => {
  for (const texto of [
    web.EJEMPLO_BORRADOR,
    web.CASOS_DEMO.alucinacion.texto,
    web.CASOS_DEMO.respaldado.texto,
  ]) {
    assert.ok(texto.startsWith(web.MARCA_EJEMPLO), texto)
  }

  const aluc = web.analizarBorrador(
    web.CASOS_DEMO.alucinacion.texto,
    web.CASOS_DEMO.alucinacion.declarados,
  )
  assert.equal(aluc.totalCitas, 2)
  assert.equal(aluc.totalSinRespaldo, 2)

  const resp = web.analizarBorrador(
    web.CASOS_DEMO.respaldado.texto,
    web.CASOS_DEMO.respaldado.declarados,
  )
  assert.equal(resp.totalCitas, 3)
  assert.equal(resp.totalSinRespaldo, 0)
  assert.equal(resp.totalJunto, 0)
  assert.ok(resp.citas.every((c) => c.respaldada))
})

test('ningún ejemplo de la página usa una numeración que pueda existir', () => {
  const textos = [
    web.EJEMPLO_BORRADOR,
    web.EJEMPLO_DECLARADOS,
    ...Object.values(web.CASOS_DEMO).flatMap((c) => [c.texto, c.declarados]),
  ].join(' ')
  const numeros = [...textos.matchAll(/(\d+)\/20\d\d|ECLI:ES:[A-Z]+:20\d\d:(\d+)/g)].map((m) =>
    Number(m[1] ?? m[2]),
  )
  assert.ok(numeros.length >= 12)
  for (const n of numeros) assert.ok(n >= 9000, `numeración que puede existir: ${n}`)
})

test('el informe copiado no afirma más que la pantalla', () => {
  const aluc = web.analizarBorrador(
    web.CASOS_DEMO.alucinacion.texto,
    web.CASOS_DEMO.alucinacion.declarados,
  )
  const informe = web.formatearInformeBorrador(aluc)
  assert.match(informe, /^Informe de citas ecli-roj\n2 citas detectadas · 2 sin respaldo verificable\.\n/)
  assert.match(informe, /no comprueba que la resolución exista/)
  assert.ok(informe.includes(web.AVISO_DETECTOR))
  assert.ok(informe.includes(web.AVISO_RESPALDO))
  // Zertidox publica la herramienta; no verifica nada y el informe no lo sugiere.
  assert.doesNotMatch(informe, /verificad[oa]/i)
  assert.match(informe, /Zertidox no ha revisado este texto ni este informe/)
  // Sin la marca de ejemplo no se dice que lo sea.
  assert.ok(!informe.includes(web.AVISO_INFORME_EJEMPLO))

  // El recuento es la frase de la pantalla, la misma en todos los casos: ninguna cifra nueva.
  const casos = [
    [web.CASOS_DEMO.respaldado.texto, web.CASOS_DEMO.respaldado.declarados],
    [web.EJEMPLO_BORRADOR, web.EJEMPLO_DECLARADOS],
    ['Lo dijo el Tribunal Supremo en su sentencia 123/2020 (ECLI:ES:TS:2020:456).', 'ECLI:ES:TS:2020:456'],
    ['Véase ECLI:FR:CCASS:2020:C100123.', 'ECLI:FR:CCASS:2020:C100123'],
    ['Sin citas.', ''],
    ['', ''],
  ]
  for (const [texto, declarados] of casos) {
    const res = web.analizarBorrador(texto, declarados)
    const lineas = web.formatearInformeBorrador(res).split('\n')
    assert.equal(lineas[1], web.resumirBorrador(res).texto, texto)
    // Fuera de esa frase, de las citas y de los identificadores, el informe no lleva números.
    const resto = lineas.filter((l, i) => i !== 1 && !l.startsWith('- ')).join('\n')
    assert.doesNotMatch(resto.replace(/https?:\S+/g, ''), /\d/, texto)
  }

  const resp = web.analizarBorrador(
    web.CASOS_DEMO.respaldado.texto,
    web.CASOS_DEMO.respaldado.declarados,
  )
  const informeResp = web.formatearInformeBorrador(resp, { esEjemplo: true })
  assert.equal(informeResp.split('\n')[0], web.AVISO_INFORME_EJEMPLO)
  assert.match(informeResp, /3 citas detectadas · Todas las detectadas cuentan con respaldo declarado\./)
  assert.doesNotMatch(informeResp, /\[Respaldada\]/)
  assert.match(informeResp, /\[Respaldada por un identificador declarado como comprobado\]/)

  // Una cita junto a un identificador no se cuenta como respaldada: el informe no da esa cifra.
  const junto = web.analizarBorrador(
    'Lo dijo el Tribunal Supremo en su sentencia 123/2020 (ECLI:ES:TS:2020:456).',
    'ECLI:ES:TS:2020:456',
  )
  assert.equal(junto.totalJunto, 1)
  const informeJunto = web.formatearInformeBorrador(junto)
  assert.match(informeJunto, /1 junto a un identificador declarado: comprueba que es la misma\./)
  assert.match(informeJunto, /no cuenta como respaldada/)
  assert.doesNotMatch(informeJunto, /\d respaldadas?\b/)

  // El motivo de «STS N/AAAA», los recortes, la fecha y el tamaño del texto viajan con el informe.
  const numero = web.analizarBorrador('Como declara la STS 123/2020, el plazo es de caducidad.', 'STS 123/2020')
  assert.ok(web.formatearInformeBorrador(numero).includes(web.MOTIVO_NUMERO))
  const completo = web.formatearInformeBorrador(numero, {
    avisos: ['Texto recortado a 100000 caracteres.'],
    caracteres: 100020,
    fecha: '18/12/2026',
  })
  assert.match(completo, /^Informe de citas ecli-roj · 18\/12\/2026\nTexto analizado: 100020 caracteres\n/)
  assert.match(completo, /Análisis incompleto: Texto recortado a 100000 caracteres\./)

  // Un campo vacío no se confunde con un borrador limpio.
  const vacio = web.formatearInformeBorrador(web.analizarBorrador('', ''), { caracteres: 0 })
  assert.match(vacio, /Texto analizado: 0 caracteres\n0 citas de jurisprudencia detectadas en el borrador\./)
  assert.ok(vacio.includes(web.AVISO_DETECTOR))

  // Una cita partida en dos líneas ocupa una sola en el informe.
  const partida = web.analizarBorrador('Véase la sentencia\n123/2020 del Tribunal Supremo.', '')
  assert.equal(partida.totalCitas, 1)
  assert.ok(partida.citas[0].cita.includes('\n'))
  const lineasCita = web.formatearInformeBorrador(partida).split('\n').filter((l) => l.startsWith('- ['))
  assert.equal(lineasCita.length, 1)
  assert.match(lineasCita[0], /"[^"\n]*123\/2020[^"\n]*"/)
})

test('la pantalla y el informe comparten el recuento', () => {
  const { ids, reloj } = montarFalso()
  const casos = [
    [web.EJEMPLO_BORRADOR, web.EJEMPLO_DECLARADOS, false],
    [web.CASOS_DEMO.respaldado.texto, web.CASOS_DEMO.respaldado.declarados, true],
    ['Lo dijo el Tribunal Supremo en su sentencia 123/2020 (ECLI:ES:TS:2020:456).', 'ECLI:ES:TS:2020:456', true],
    ['Sin citas.', '', true],
  ]
  for (const [texto, declarados, conAviso] of casos) {
    ids['borrador-texto'].value = texto
    ids['borrador-declarados'].value = declarados
    ids['borrador-texto'].disparar('input')
    reloj.avanzar()
    const resumen = web.resumirBorrador(web.analizarBorrador(texto, declarados))
    assert.equal(resumen.sinPendientes, conAviso, texto)
    assert.equal(
      ids['verificador-resumen'].textContent,
      conAviso ? `${resumen.texto} ${web.AVISO_DETECTOR}` : resumen.texto,
      texto,
    )
  }
})

test('copiar informe: marca el ejemplo, avisa si no se puede copiar y no deja el rótulo atascado', async () => {
  const copiados = []
  const portapapeles = { writeText: async (t) => void copiados.push(t) }
  const { ids, reloj, ctrl } = montarFalso({ portapapeles })
  const boton = ids['btn-copiar-informe']
  assert.equal(boton.textContent, 'Copiar informe')

  // Recién cargada, la página lleva el ejemplo: el informe lo dice en su primera línea.
  boton.disparar('click')
  boton.disparar('click')
  await new Promise((r) => setImmediate(r))
  assert.equal(copiados.length, 2)
  assert.equal(copiados[0].split('\n')[0], web.AVISO_INFORME_EJEMPLO)
  assert.equal(boton.textContent, 'Informe copiado')
  // Dos clics seguidos dejan un solo temporizador y el rótulo vuelve al original.
  assert.equal(reloj.pendientes(), 1)
  reloj.avanzar()
  assert.equal(boton.textContent, 'Copiar informe')

  // Con un texto propio no se marca como ejemplo.
  ids['btn-alucinacion'].disparar('click')
  assert.equal(ids['borrador-texto'].value, web.CASOS_DEMO.alucinacion.texto)
  ids['borrador-texto'].value = 'Véase la STS 1/2020.'
  boton.disparar('click')
  await new Promise((r) => setImmediate(r))
  assert.ok(!copiados[2].includes(web.AVISO_INFORME_EJEMPLO))
  reloj.avanzar()

  // El informe dice de cuándo es y cuánto texto se analizó.
  assert.match(copiados[2], /^Informe de citas ecli-roj · 18\/12\/2026\nTexto analizado: 20 caracteres\n/)

  // El recorte del análisis se dice en el informe.
  ids['borrador-texto'].value = `Véase la STS 1/2020. ${'a'.repeat(web.MAX_TEXTO)}`
  boton.disparar('click')
  await new Promise((r) => setImmediate(r))
  assert.match(copiados[3], /Análisis incompleto: Texto recortado/)
  // Y el tamaño que declara es el del texto que de verdad se analizó, no el del campo.
  assert.match(copiados[3], new RegExp(`\\nTexto analizado: ${web.MAX_TEXTO} caracteres\\n`))
  ctrl.desmontar()
  assert.equal(reloj.pendientes(), 0)

  // Portapapeles que falla o que no existe: se avisa en el botón.
  for (const roto of [{ writeText: () => Promise.reject(new Error('denegado')) }, { writeText() { throw new Error('x') } }, undefined]) {
    const m = montarFalso({ portapapeles: roto })
    m.ids['btn-copiar-informe'].disparar('click')
    await new Promise((r) => setImmediate(r))
    assert.equal(m.ids['btn-copiar-informe'].textContent, 'No se pudo copiar')
    m.reloj.avanzar()
    assert.equal(m.ids['btn-copiar-informe'].textContent, 'Copiar informe')
  }
})

test('accesibilidad: aria-live solo en el resumen y la página no depende de JavaScript para explicarse', async () => {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
  const resumen = html.match(/<div[^>]*id="verificador-resumen"[^>]*>/)?.[0] ?? ''
  assert.match(resumen, /role="status"/)
  assert.match(resumen, /aria-live="polite"/)
  assert.equal((html.match(/aria-live=/g) ?? []).length, 1)
  assert.ok(!html.includes('Evaluando borrador'))
  assert.match(html, /<noscript>/)
  assert.match(html, /no comprueba que la resoluci[óo]n exista/)
})

test('analizarBorrador señala identificadores mal formados y no confunde leyes con ROJ', () => {
  const res = web.analizarBorrador(
    'Según la Ley 39/2015 y ECLI:ES:TS:21:1234, véase la ROJ: SAP 55/2018.',
    'sentencia inventada 2020',
  )
  // Ley 39/2015 no debe aparecer como ROJ
  assert.ok(!res.identificadores.some((i) => /39\/2015/.test(i.id)))
  // ECLI con año de 2 cifras y el declarado inválido quedan marcados como inválidos
  const invalidos = res.identificadores.filter((i) => !i.valido)
  assert.equal(invalidos.length, 2)
  // ROJ: SAP 55/2018 sí es un ROJ válido aunque no esté respaldado
  const sap = res.identificadores.find((i) => i.tipo === 'ROJ')
  assert.deepEqual(sap?.desglose, { tribunal: 'SAP', numero: 55, anio: 2018, sede: null })
  // La SAP sin respaldo y el ECLI mal escrito, que también cuenta como cita sin respaldo.
  assert.equal(res.totalSinRespaldo, 2)
})

test('un identificador declarado que es una ley no sale como ROJ', () => {
  const res = web.analizarBorrador('Según la Ley 39/2015.', 'Ley 39/2015, RJ 2019/1234')
  assert.ok(res.identificadores.every((i) => !i.valido && i.tipo !== 'ROJ'))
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

  const { ids, creados, reloj } = montarFalso()
  assert.equal(ids['verificador-citas'].children.length, 3)

  // Inyección XSS en ambos campos
  ids['borrador-texto'].value =
    '<img src=x onerror=alert(1)> el Tribunal Supremo, en sentencia 44/2022, dijo <script>alert(1)</script>'
  ids['borrador-declarados'].value = 'javascript:alert(1), <svg onload=alert(1)>'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()

  assert.equal(ids['verificador-citas'].children.length, 1)
  assert.equal(ids['verificador-ids'].children.length, 2)

  // El texto peligroso acaba literal en textContent…
  const textos = todosLosTextos(ids['verificador-ids'])
  assert.ok(textos.includes('<svg onload=alert(1)>'))
  // (el paréntesis final se recorta como puntuación de cierre)
  assert.ok(textos.some((t) => t.startsWith('javascript:alert(1')))
  // …y no crea ningún elemento fuera de los del propio verificador.
  const permitidos = new Set(['LI', 'DIV', 'SPAN', 'CODE', 'P', 'A'])
  for (const el of creados) assert.ok(permitidos.has(el.tagName), `Elemento creado: ${el.tagName}`)
  assert.ok(!creados.some((el) => el.getAttribute('href')?.startsWith('javascript')))
})

test('el redibujado espera 300 ms tras la última tecla y limpia el temporizador', () => {
  const { ids, reloj, ctrl } = montarFalso()
  const antes = ids['verificador-resumen'].textContent

  ids['borrador-texto'].value = 'Véase la STS 1/2020.'
  ids['borrador-texto'].disparar('input')
  ids['borrador-texto'].value = 'Véase la STS 1/2020 y la STS 2/2020.'
  ids['borrador-texto'].disparar('input')
  // Nada se redibuja mientras se escribe, y la tecla anterior canceló su temporizador.
  assert.equal(ids['verificador-resumen'].textContent, antes)
  assert.equal(reloj.pendientes(), 1)
  assert.equal(reloj.ultimaEspera, 300)

  reloj.avanzar()
  assert.match(ids['verificador-resumen'].textContent, /^2 citas detectadas/)

  ids['borrador-texto'].disparar('input')
  ctrl.desmontar()
  assert.equal(reloj.pendientes(), 0)
})

test('el verde de un identificador exige que esté declarado y respalde una cita', () => {
  const { ids, reloj } = montarFalso()
  ids['borrador-texto'].value = 'Véase ROJ: STS 1234/2021 y ROJ: STS 99/2020.'
  ids['borrador-declarados'].value = 'ROJ: STS 1234/2021'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()

  const items = ids['verificador-ids'].children
  const porId = (id) => items.find((li) => todosLosTextos(li).includes(id))
  assert.equal(porId('ROJ: STS 1234/2021').className, 'verif-item ok')
  // El origen dice lo que hizo el usuario: declararlo, no comprobarlo.
  assert.ok(todosLosTextos(porId('ROJ: STS 1234/2021')).includes('en texto y declarado como comprobado'))
  // Forma correcta pero sin declarar: no es verde.
  assert.notEqual(porId('ROJ: STS 99/2020').className, 'verif-item ok')
  // La aclaración va junto a cada resultado de forma.
  assert.ok(
    todosLosTextos(porId('ROJ: STS 99/2020')).some((t) => /no comprueba que la resolución exista/.test(t)),
  )
})

test('un número de sentencia del texto no se lista ni queda respaldado, aunque se declare ese ROJ', () => {
  const res = web.analizarBorrador(
    'Como declara la STS 123/2020, de 12 de mayo, el plazo es de caducidad.',
    'STS 123/2020, ECLI:ES:TS:2020:123',
  )
  assert.equal(res.totalSinRespaldo, 1)
  assert.ok(!res.identificadores.some((i) => i.enTexto && /STS 123/.test(i.id)))
  // En los declarados no hay prosa: «STS 123/2020» se lee como ROJ…
  const corto = res.identificadores.find((i) => i.id === 'ROJ: STS 123/2020')
  assert.equal(corto.valido, true)
  assert.equal(corto.leidoComoRoj, true)
  assert.match(web.describirOrigen(corto), /leído como ROJ/)
  // …pero no respalda la cita en prosa, y la página dice por qué.
  assert.equal(corto.respalda, false)
  assert.equal(res.citas[0].motivo, web.MOTIVO_NUMERO)
  // Fuera del campo de declarados sigue siendo un número de sentencia.
  assert.match(
    web.describirDesglose({ id: 'STS 123/2020', valido: false }),
    /número de sentencia, no un ROJ/,
  )
})

test('N1: «STS N/AAAA» declarado respalda «ROJ: STS N/AAAA» del texto', () => {
  // Entrada de la verificación del 15/12: las dos entradas se fundían y la cita salía sin respaldo.
  const res = web.analizarBorrador('Véase ROJ: STS 1234/2021.', 'STS 1234/2021')
  assert.equal(res.totalSinRespaldo, 0)
  assert.equal(res.identificadores.length, 1)
  const id = res.identificadores[0]
  assert.equal(id.enTexto && id.declarado && id.respalda, true)
  assert.deepEqual(web.dividirIdentificadores('STS 1234/2021; SAP 55/2018; Ley 39/2015'), [
    'ROJ: STS 1234/2021',
    'ROJ: SAP 55/2018',
    'Ley 39/2015',
  ])
  // La biblioteca no cambia: allí el declarado «STS 1234/2021» no es ROJ.
  assert.equal(pkg.citasSinRespaldo('Véase ROJ: STS 1234/2021.', ['STS 1234/2021']).length, 1)
})

test('un identificador declarado con punto final respalda igual que sin él', () => {
  // Entrada de la revisión adversarial: la lista decía «Forma correcta» y la cita «Sin respaldo».
  const res = web.analizarBorrador('Véase ECLI:ES:TS:2021:1234.', 'ECLI:ES:TS:2021:1234.')
  assert.equal(res.totalSinRespaldo, 0)
  const declarado = res.identificadores.find((i) => i.declarado)
  assert.equal(declarado.valido, true)
  assert.equal(declarado.respalda, true)
})

test('el resumen habla de las citas detectadas y avisa de lo que no detecta', () => {
  const { ids, reloj } = montarFalso()
  ids['borrador-texto'].value = 'El Tribunal Supremo (ECLI:ES:TS:2021:1234) lo dice.'
  ids['borrador-declarados'].value = 'ECLI:ES:TS:2021:1234'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.equal(
    ids['verificador-resumen'].textContent,
    `1 cita detectada · Todas las detectadas cuentan con respaldo declarado. ${web.AVISO_DETECTOR}`,
  )
  assert.equal(web.AVISO_DETECTOR, 'Puede haber citas que el detector no reconoce.')

  ids['borrador-texto'].value = 'Sin citas.'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.equal(
    ids['verificador-resumen'].textContent,
    `0 citas de jurisprudencia detectadas en el borrador. ${web.AVISO_DETECTOR}`,
  )
})

test('la página no dice «Todas cuentan con respaldo» si una cita va escondida tras un ECLI', () => {
  const { ids, reloj } = montarFalso()
  ids['borrador-texto'].value = 'El Tribunal Supremo (ECLI:ES:TS:2021:1234) y la sentencia 99/2020 lo dicen.'
  ids['borrador-declarados'].value = 'ECLI:ES:TS:2021:1234'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.equal(ids['verificador-resumen'].textContent, '2 citas detectadas · 1 sin respaldo verificable.')
})

test('tercer estado: rótulo, color y recuento aparte, sin contar como respaldada', () => {
  const { ids, reloj } = montarFalso()
  ids['borrador-texto'].value =
    'La STS 123/2020, de 12 de mayo (ECLI:ES:TS:2020:1234), fija el plazo.'
  ids['borrador-declarados'].value = 'ECLI:ES:TS:2020:1234'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.equal(ids['verificador-resumen'].className, 'verif-summary aviso')
  assert.equal(
    ids['verificador-resumen'].textContent,
    `2 citas detectadas · 1 junto a un identificador declarado: comprueba que es la misma. ${web.AVISO_DETECTOR}`,
  )
  const [prosa, ecli] = ids['verificador-citas'].children
  assert.equal(prosa.className, 'verif-item aviso')
  assert.ok(todosLosTextos(prosa).includes(web.ROTULO_JUNTO))
  assert.ok(todosLosTextos(prosa).some((t) => /Va junto a ECLI:ES:TS:2020:1234\. No cuenta como respaldada/.test(t)))
  assert.equal(ecli.className, 'verif-item ok')

  // Con otra cita sin respaldo, el resumen sigue en rojo y cuenta las dos cosas.
  ids['borrador-texto'].value += ' Y la sentencia 99/2020 también.'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.equal(ids['verificador-resumen'].className, 'verif-summary alerta')
  assert.equal(
    ids['verificador-resumen'].textContent,
    '3 citas detectadas · 1 sin respaldo verificable · 1 junto a un identificador declarado: comprueba que es la misma.',
  )
  const res = web.analizarBorrador(ids['borrador-texto'].value, 'ECLI:ES:TS:2020:1234')
  assert.equal(res.citas.filter((c) => c.respaldada).length, 1)
})

test('el campo de texto a 100.000 caracteres se analiza en tiempo lineal', () => {
  const frase =
    'La STS 123/2020, de 12 de mayo (ECLI:ES:TS:2020:1234), y las SSTS 1/2020 y 2/2020; ' +
    'el Tribunal Supremo, Sala 1.ª, en su sentencia n.º 1.234/2021\n(Roj STS 5/2020). '
  const texto = frase.repeat(Math.ceil(web.MAX_TEXTO / frase.length)).slice(0, web.MAX_TEXTO)
  const t0 = performance.now()
  const res = web.analizarBorrador(texto, 'ECLI:ES:TS:2020:1234, STS 5/2020')
  const ms = performance.now() - t0
  assert.ok(res.totalCitas > 1000)
  assert.ok(ms < 2000, `analizarBorrador tardó ${ms.toFixed(0)} ms`)
})

test('el campo de texto con una cita y 99 000 espacios se analiza en tiempo lineal', () => {
  const t0 = performance.now()
  const res = web.analizarBorrador(`STS 1/2020${' '.repeat(99000)}texto`, '')
  const ms = performance.now() - t0
  assert.equal(res.totalCitas, 1)
  assert.ok(ms < 500, `analizarBorrador tardó ${ms.toFixed(0)} ms`)
})

test('en la página, un año que contradice al identificador sale en rojo, no en ámbar', () => {
  const res = web.analizarBorrador('La STS 99/2015 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234')
  assert.equal(res.totalSinRespaldo, 1)
  assert.equal(res.totalJunto, 0)
  assert.equal(res.citas[0].juntoA, null)
})

test('en la página, un órgano, una sede o un tipo que contradicen al identificador salen en rojo', () => {
  for (const [t, d] of [
    ['La STS 99/2021 (ECLI:ES:AN:2021:1234) dice X.', 'ECLI:ES:AN:2021:1234'],
    ['La STS 99/2021 (ECLI:ES:TS:2021:1234A) dice X.', 'ECLI:ES:TS:2021:1234A'],
    ['La sts 99/2021 (ECLI:ES:AN:2021:1234) dice X.', 'ECLI:ES:AN:2021:1234'],
    ['La SAP Madrid 5/2020 (ECLI:ES:APB:2020:5) dice X.', 'ECLI:ES:APB:2020:5'],
  ]) {
    const res = web.analizarBorrador(t, d)
    assert.equal(res.totalSinRespaldo, 1, t)
    assert.equal(res.totalJunto, 0, t)
  }
  const bien = web.analizarBorrador('La STS 99/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234')
  assert.equal(bien.totalJunto, 1)
})

test('un ECLI mal formado junto a uno declarado sigue contando sin respaldo', () => {
  const res = web.analizarBorrador('ECLI:ES:TS:21:99 (ECLI:ES:TS:2020:1234)', 'ECLI:ES:TS:2020:1234')
  assert.equal(res.totalSinRespaldo, 1)
  assert.equal(res.totalJunto, 0)
})

test('una tira larga de puntuación en los declarados se analiza en tiempo lineal', () => {
  // Con /[.,;:)\]]+$/ esta entrada tardaba más de 30 s a 200 000 caracteres.
  const n = 200000
  const adverso = '.:)'.repeat(Math.ceil(n / 3)).slice(0, n - 1) + 'x'
  const t0 = performance.now()
  const res = web.analizarBorrador('', adverso)
  const ms = performance.now() - t0
  assert.equal(res.identificadores.length, 1)
  assert.equal(res.identificadores[0].valido, false)
  assert.ok(ms < 1000, `analizarBorrador tardó ${ms.toFixed(0)} ms`)
})

test('los campos no llevan maxlength: el verificador recorta y avisa', async () => {
  const html = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8')
  const area = html.match(/<textarea[^>]*id="borrador-texto"[^>]*>/)?.[0] ?? ''
  const campo = html.match(/<input[^>]*id="borrador-declarados"[^>]*>/)?.[0] ?? ''
  assert.ok(area, 'falta el campo del borrador')
  assert.ok(campo, 'falta el campo de declarados')
  // Un maxlength corta el pegado en silencio en el navegador y la cita del final
  // se pierde sin aviso (comprobado en Chrome con 100 145 caracteres).
  assert.doesNotMatch(html, /maxlength/i)
  assert.equal(web.MAX_TEXTO, 100000)
  assert.equal(web.MAX_DECLARADOS, 20000)

  // Un pegado más largo que el tope: se analiza solo lo que cabe y se dice.
  const { ids, reloj } = montarFalso()
  ids['borrador-texto'].value = 'a'.repeat(web.MAX_TEXTO) + ' la STS 1/2020.'
  ids['borrador-declarados'].value = 'STS 1/2020,' + ' '.repeat(web.MAX_DECLARADOS)
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  const resumen = ids['verificador-resumen'].textContent
  assert.match(resumen, /^0 citas de jurisprudencia detectadas/)
  assert.match(resumen, /Texto recortado a 100000 caracteres\./)
  assert.match(resumen, /Identificadores recortados a 20000 caracteres\./)

  ids['borrador-texto'].value = 'la STS 1/2020.'
  ids['borrador-declarados'].value = 'STS 1/2020'
  ids['borrador-texto'].disparar('input')
  reloj.avanzar()
  assert.doesNotMatch(ids['verificador-resumen'].textContent, /recortad/)
})

test('la página lleva una CSP estricta y nada que esa CSP bloquee', async () => {
  const [html, js] = await Promise.all([
    readFile(new URL('../docs/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../docs/verificador.js', import.meta.url), 'utf8'),
  ])
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1]
  assert.equal(
    csp,
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
  )
  // Va antes que cualquier recurso para que se aplique a todos.
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link'))
  // Sin manejadores ni scripts en línea, sin atributos style y sin estilos desde JS.
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i)
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i)
  assert.doesNotMatch(html, /\sstyle\s*=/i)
  assert.doesNotMatch(js, /\.style\b|setAttribute\(\s*['"]style/)
  // Los únicos recursos externos: el favicon en data: y el script del mismo origen.
  const recursos = [...html.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1])
  const cargados = recursos.filter((u) => !/^(https:|#)/.test(u))
  assert.deepEqual(
    cargados.map((u) => (u.startsWith('data:') ? 'data:' : u)),
    ['data:', './soporte.js', './verificador.js'],
  )
})

test('sin lookbehind en el navegador, la página lo dice en vez de quedarse muda', async () => {
  const [html, codigo] = await Promise.all([
    readFile(new URL('../docs/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../docs/soporte.js', import.meta.url), 'utf8'),
  ])
  // Script clásico y antes del módulo: se ejecuta aunque el módulo no cargue.
  assert.match(html, /<script src="\.\/soporte\.js"><\/script>\s*<script type="module" src="\.\/verificador\.js">/)
  for (const patron of [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/, /\beval\s*\(/, /\bfetch\s*\(/]) {
    assert.doesNotMatch(codigo, patron)
  }
  const ejecutar = (RegExpDelEntorno) => {
    const resumen = crearNodoFalso('div')
    resumen.className = 'verif-summary neutro'
    resumen.textContent = 'Escribe o pega un borrador para ver sus citas.'
    const documento = { getElementById: (id) => (id === 'verificador-resumen' ? resumen : null) }
    runInNewContext(codigo, { document: documento, RegExp: RegExpDelEntorno })
    return resumen
  }
  // Navegador actual: no toca nada.
  assert.equal(ejecutar(RegExp).className, 'verif-summary neutro')
  // Navegador sin lookbehind: aviso visible en rojo.
  function RegExpSinLookbehind(fuente, banderas) {
    if (/\(\?<[!=]/.test(fuente)) throw new SyntaxError('Invalid regular expression: invalid group specifier name')
    return new RegExp(fuente, banderas)
  }
  const aviso = ejecutar(RegExpSinLookbehind)
  assert.equal(aviso.className, 'verif-summary alerta')
  assert.match(aviso.textContent, /no puede ejecutar el verificador.*Safari 16\.4.*Ninguna cita se ha comprobado/)
})

// ── DOM mínimo de pruebas ────────────────────────────────────────────────────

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

function crearRelojFalso() {
  const tareas = new Map()
  let siguiente = 1
  const reloj = {
    ultimaEspera: null,
    programar(fn, ms) {
      reloj.ultimaEspera = ms
      const id = siguiente++
      tareas.set(id, fn)
      return id
    },
    cancelar(id) {
      tareas.delete(id)
    },
    pendientes: () => tareas.size,
    avanzar() {
      const lista = [...tareas.values()]
      tareas.clear()
      for (const fn of lista) fn()
    },
  }
  return reloj
}

function montarFalso({ portapapeles } = {}) {
  const creados = []
  const ids = {
    'borrador-texto': crearNodoFalso('textarea'),
    'borrador-declarados': crearNodoFalso('input'),
    'verificador-resumen': crearNodoFalso('div'),
    'verificador-citas': crearNodoFalso('ul'),
    'verificador-ids': crearNodoFalso('ul'),
    'btn-ejemplo': crearNodoFalso('button'),
    'btn-alucinacion': crearNodoFalso('button'),
    'btn-respaldado': crearNodoFalso('button'),
    'btn-copiar-informe': crearNodoFalso('button'),
    'btn-limpiar': crearNodoFalso('button'),
  }
  ids['btn-copiar-informe'].textContent = 'Copiar informe'
  const docFalso = {
    getElementById: (id) => ids[id] ?? null,
    createElement: (tag) => {
      const el = crearNodoFalso(tag)
      creados.push(el)
      return el
    },
  }
  const reloj = crearRelojFalso()
  const ctrl = web.montarVerificador(docFalso, {
    programar: reloj.programar,
    cancelar: reloj.cancelar,
    portapapeles,
    hoy: () => '18/12/2026',
  })
  assert.ok(ctrl)
  return { ids, creados, reloj, ctrl }
}

function todosLosTextos(nodo) {
  const fuera = []
  if (nodo.textContent) fuera.push(nodo.textContent)
  for (const hijo of nodo.children) fuera.push(...todosLosTextos(hijo))
  return fuera
}

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  esEcli,
  esRoj,
  esIdentificadorValido,
  normalizarIdentificador,
  parseEcli,
  parseRoj,
  citaJurisprudencia,
  detectarCitas,
  citasSinRespaldo,
  ecliDesdeRoj,
  claveResolucion,
  identificadoresEnTexto,
} from '../src/index.js'

// ── Identificadores ──────────────────────────────────────────────────────────

test('ECLI válido e inválido', () => {
  assert.ok(esEcli('ECLI:ES:TS:2021:1234'))
  assert.ok(esEcli('ecli:es:tc:2020:190')) // insensible a mayúsculas
  assert.ok(esEcli('ECLI:EU:C:2019:801'))

  assert.ok(!esEcli('ECLI:ES:TS:21:1234')) // año de dos cifras
  assert.ok(!esEcli('ECLI:ES:TS:2021')) // falta el número
  assert.ok(!esEcli('STS 1234/2021'))
  assert.ok(!esEcli(''))
  assert.ok(!esEcli(null))
})

test('ROJ válido e inválido', () => {
  assert.ok(esRoj('ROJ: STS 1234/2021'))
  assert.ok(esRoj('roj:  sap 55/2018'))
  assert.ok(esRoj('STC 190/2020'))

  assert.ok(!esRoj('STS 1234/21')) // año de dos cifras
  assert.ok(!esRoj('SENTENCIA 1234/2021')) // más de 5 letras
  assert.ok(!esRoj('1234/2021'))
})

test('esIdentificadorValido acepta ambas familias', () => {
  assert.ok(esIdentificadorValido('ECLI:ES:TS:2021:1234'))
  assert.ok(esIdentificadorValido('ROJ: STS 1234/2021'))
  assert.ok(!esIdentificadorValido('el Supremo, en 2021'))
})

test('normalizarIdentificador colapsa las formas equivalentes', () => {
  assert.equal(normalizarIdentificador('ROJ: STS 1234/2021'), 'STS1234/2021')
  assert.equal(normalizarIdentificador('sts  1234/2021'), 'STS1234/2021')
  assert.equal(
    normalizarIdentificador('ROJ: STS 1234/2021'),
    normalizarIdentificador('STS 1234/2021'),
  )
})

test('parseEcli descompone y rechaza', () => {
  assert.deepEqual(parseEcli('ECLI:ES:TS:2021:1234'), {
    pais: 'ES',
    tribunal: 'TS',
    anio: 2021,
    numero: '1234',
  })
  assert.equal(parseEcli('STS 1234/2021'), null)
})

test('parseRoj descompone y rechaza', () => {
  assert.deepEqual(parseRoj('ROJ: SAP 55/2018'), {
    tribunal: 'SAP',
    numero: 55,
    anio: 2018,
    sede: null,
  })
  assert.deepEqual(parseRoj('ROJ: STS 1234/2021'), {
    tribunal: 'STS',
    numero: 1234,
    anio: 2021,
    sede: null,
  })
  assert.equal(parseRoj('ECLI:ES:TS:2021:1234'), null)
})

test('sin «ROJ:» ni sede, el número de una STS, SAN, STSJ o SAP es una cita, no un ROJ', () => {
  for (const corta of ['STS 1234/2021', 'SAN 2389/2014', 'STSJ 5/2020', 'SAP 55/2018', 'ATS 7/2020']) {
    assert.ok(!esRoj(corta), corta)
    assert.equal(parseRoj(corta), null, corta)
    assert.equal(claveResolucion(corta), null, corta)
  }
  // Con prefijo o sede sí es un ROJ; el TC y los juzgados no cambian.
  for (const roj of ['ROJ: STS 1234/2021', 'ROJ: SAP 55/2018', 'SAP M 55/2018', 'STC 190/2020', 'SJPI 1/2020']) {
    assert.ok(esRoj(roj), roj)
  }
  // Las entradas de la revisión adversarial.
  assert.equal(
    citasSinRespaldo('Como declara la STS 123/2020, de 12 de mayo, el plazo es de caducidad.', [
      'ECLI:ES:TS:2020:123',
    ]).length,
    1,
  )
  assert.deepEqual(
    citasSinRespaldo('Véase la STS 123/2020, de 12 de mayo (ECLI:ES:TS:2020:1234).', ['ECLI:ES:TS:2020:1234'])
      .map((h) => h.cita),
    ['STS 123/2020'],
  )
  assert.deepEqual(citasSinRespaldo('Así, ROJ: STS 123/2020.', ['ECLI:ES:TS:2020:123']), [])
})

// ── ROJ con sede (Audiencias Provinciales, TSJ, juzgados) ────────────────────

test('ROJ con sede entre el tipo y el número', () => {
  // Formas del CENDOJ: «STSJ CL 782/2011» ↔ ECLI:ES:TSJCL:2011:782 (e-justice).
  for (const roj of [
    'ROJ: SAP M 1234/2020',
    'STSJ CAT 1234/2020',
    'SAP B 55/2018',
    'STSJ CL 782/2011',
    'SJM A 1014/2017',
    'STSJ ICAN 10/2019',
  ]) {
    assert.ok(esRoj(roj), roj)
    assert.ok(esIdentificadorValido(roj), roj)
  }
  assert.deepEqual(parseRoj('ROJ: SAP M 1234/2020'), {
    tribunal: 'SAP',
    numero: 1234,
    anio: 2020,
    sede: 'M',
  })
  assert.deepEqual(parseRoj('stsj cat 1234/2020'), {
    tribunal: 'STSJ',
    numero: 1234,
    anio: 2020,
    sede: 'CAT',
  })

  // Sede que no existe, o sede en un órgano que no la lleva.
  assert.ok(!esRoj('SAP LUGO 55/2018'))
  assert.ok(!esRoj('STS M 1234/2021'))
  assert.ok(!esRoj('STSJ XX 1234/2021'))
})

test('TSJ de Madrid y de Navarra: «M» y «NA», como las publica el CENDOJ', () => {
  // «Roj: STSJ M 9537/2023 - ECLI:ES:TSJM:2023:9537», «Roj: STSJ NA 352/2024 - ECLI:ES:TSJNA:2024:352».
  assert.equal(ecliDesdeRoj('STSJ M 9537/2023'), 'ECLI:ES:TSJM:2023:9537')
  assert.equal(ecliDesdeRoj('STSJ NA 352/2024'), 'ECLI:ES:TSJNA:2024:352')
  assert.deepEqual(citasSinRespaldo('Así lo dice la STSJ M 1234/2020.', ['ECLI:ES:TSJM:2020:1234']), [])
  assert.deepEqual(citasSinRespaldo('Así lo dice la STSJ NA 386/2018.', ['ECLI:ES:TSJNA:2018:386']), [])
  assert.ok(!esRoj('STSJ MAD 1234/2020'))
  assert.ok(!esRoj('STSJ NAV 1234/2020'))
})

test('ecliDesdeRoj deriva el ECLI cuando es derivable', () => {
  assert.equal(ecliDesdeRoj('ROJ: SAN 2389/2014'), 'ECLI:ES:AN:2014:2389')
  assert.equal(ecliDesdeRoj('STSJ CL 782/2011'), 'ECLI:ES:TSJCL:2011:782')
  assert.equal(ecliDesdeRoj('STSJ CAT 1234/2020'), 'ECLI:ES:TSJCAT:2020:1234')
  assert.equal(ecliDesdeRoj('ROJ: SAP M 1234/2020'), 'ECLI:ES:APM:2020:1234')
  assert.equal(ecliDesdeRoj('ROJ: STS 1234/2021'), 'ECLI:ES:TS:2021:1234')
  assert.equal(ecliDesdeRoj('STC 190/2020'), 'ECLI:ES:TC:2020:190')
  // Los autos llevan la «A» al final del número del ECLI.
  assert.equal(ecliDesdeRoj('ROJ: AAN 199/2015'), 'ECLI:ES:AN:2015:199A')
  // Una Audiencia Provincial o un TSJ sin sede no tienen ECLI derivable.
  assert.equal(ecliDesdeRoj('ROJ: SAP 55/2018'), null)
  assert.equal(ecliDesdeRoj('ROJ: STSJ 5/2020'), null)
  assert.equal(ecliDesdeRoj('Ley 39/2015'), null)
})

test('un juzgado se compara solo por su ROJ: no se deriva ECLI', () => {
  for (const roj of ['SJPI 1/2020', 'AJPI 3/2020', 'SJM 5/2019', 'SJSO 7/2021', 'SJPI M 1/2020', 'SJM A 1014/2017']) {
    assert.equal(ecliDesdeRoj(roj), null, roj)
  }
  assert.equal(citasSinRespaldo('Véase la SJPI 1/2020.', ['ECLI:ES:JPI:2020:1']).length, 1)
  assert.equal(citasSinRespaldo('Véase la SJPI M 1/2020.', ['ECLI:ES:JPIM:2020:1']).length, 1)
  // Declarado tal cual, el ROJ se respalda a sí mismo.
  assert.deepEqual(citasSinRespaldo('Véase la SJPI 1/2020.', ['SJPI 1/2020']), [])
  assert.deepEqual(citasSinRespaldo('Véase la SJM A 1014/2017.', ['roj: sjm a 1014/2017']), [])
  // Las entradas de la revisión adversarial: juzgado y sede distintos, mismas letras.
  assert.equal(citasSinRespaldo('Véase la SJPI B 5/2020.', ['SJP IB 5/2020']).length, 1)
  assert.equal(citasSinRespaldo('Véase la SJPI IB 5/2020.', ['SJPII B 5/2020']).length, 1)
  assert.notEqual(claveResolucion('SJPI B 5/2020'), claveResolucion('SJP IB 5/2020'))
})

test('declarar el ECLI respalda la cita por ROJ, y al revés', () => {
  assert.deepEqual(citasSinRespaldo('Así lo dice la STSJ CAT 1234/2020.', ['ECLI:ES:TSJCAT:2020:1234']), [])
  assert.deepEqual(citasSinRespaldo('Véase ECLI:ES:APM:2020:1234.', ['ROJ: SAP M 1234/2020']), [])
  assert.deepEqual(citasSinRespaldo('Véase ROJ: STS 1234/2021.', ['ECLI:ES:TS:2021:1234']), [])
  assert.equal(claveResolucion('ROJ: SAP M 1234/2020'), claveResolucion('ECLI:ES:APM:2020:1234'))
  // Otro tribunal u otro número no es la misma resolución.
  assert.equal(citasSinRespaldo('Véase ROJ: STS 1234/2021.', ['ECLI:ES:AN:2021:1234']).length, 1)
  assert.equal(citasSinRespaldo('Véase ROJ: ATS 1234/2021.', ['ECLI:ES:TS:2021:1234']).length, 1)
})

// ── Lo que no es un ROJ ──────────────────────────────────────────────────────

test('leyes y repertorios privados no son ROJ', () => {
  for (const no of [
    'RJ 2019/1234',
    'JUR 2020/1',
    'AC 2019/5',
    'RTC 1999/1',
    'Ley 39/2015',
    'LO 6/1985',
    'RD 1/2021',
    'RDL 5/2020',
    'STJUE 12/2020',
    'STEDH 5/2019',
  ]) {
    assert.ok(!esRoj(no), no)
    assert.ok(!esIdentificadorValido(no), no)
    assert.equal(parseRoj(no), null, no)
  }
})

test('el año del ROJ tiene que ser razonable', () => {
  assert.ok(!esRoj('ROJ: STS 1234/1950'))
  assert.ok(!esRoj(`ROJ: STS 1/${new Date().getFullYear() + 2}`))
  assert.ok(esRoj('ROJ: STS 1/1979'))
  assert.ok(esRoj(`ROJ: STS 1/${new Date().getFullYear() + 1}`))
})

// ── Identificador mal escrito: nunca el prefijo como válido ──────────────────

test('un identificador con caracteres pegados no se recorta a su prefijo válido', () => {
  for (const texto of ['ROJ: STS 1234/20212', 'Véase la STS 1234/20212.']) {
    const citas = detectarCitas(texto)
    assert.ok(citas.length >= 1, texto)
    assert.ok(!citas.some((c) => c.cita === 'STS 1234/2021' || /2021$/.test(c.cita)), texto)
    assert.equal(citasSinRespaldo(texto, ['ROJ: STS 1234/2021']).length, citas.length, texto)
  }

  const conSufijo = detectarCitas('Véase ECLI:ES:TS:2021:1234-B en el fondo.')
  assert.equal(conSufijo.length, 1)
  assert.equal(conSufijo[0].cita, 'ECLI:ES:TS:2021:1234-B')
  assert.equal(
    citasSinRespaldo('Véase ECLI:ES:TS:2021:1234-B en el fondo.', ['ECLI:ES:TS:2021:1234']).length,
    1,
  )
  // El punto final de la frase no forma parte del identificador.
  assert.deepEqual(citasSinRespaldo('Véase ECLI:ES:TS:2021:1234.', ['ECLI:ES:TS:2021:1234']), [])
})

test('identificadoresEnTexto solo devuelve identificadores completos', () => {
  assert.deepEqual(identificadoresEnTexto('la ROJ: STS 1234/2021 y ECLI:ES:TS:2021:99.'), [
    'ROJ: STS 1234/2021',
    'ECLI:ES:TS:2021:99',
  ])
  assert.deepEqual(identificadoresEnTexto('la STS 1234/2021 y la SAP M 5/2020'), ['SAP M 5/2020'])
  assert.deepEqual(identificadoresEnTexto('ROJ: STS 1234/20212 y ECLI:ES:TS:2021:1234-B'), [])
})

test('el límite de un identificador se comprueba en el texto, no en la cita recortada', () => {
  // Entradas de la revisión adversarial: la cita del ECLI se corta antes de lo
  // pegado («-» y salto, «-» y espacio) o detrás de una letra pegada delante.
  for (const texto of [
    'Véase ECLI:ES:TS:2021:1234-\nB.',
    'Véase ECLI:ES:TS:2021:1234- B.',
    'Véase xECLI:ES:TS:2021:1234.',
  ]) {
    assert.equal(citasSinRespaldo(texto, ['ECLI:ES:TS:2021:1234']).length, 1, JSON.stringify(texto))
  }
  // Contraprueba: el mismo ECLI bien cerrado sí respalda.
  assert.deepEqual(citasSinRespaldo('Véase ECLI:ES:TS:2021:1234.\nB.', ['ECLI:ES:TS:2021:1234']), [])
})

test('lo que queda de una cita no puede contener «ECLI:» ni «ROJ:»', () => {
  // Entradas de la revisión adversarial: un ECLI mal pegado a otro bien formado.
  for (const texto of [
    'Véase ECLI:ES:TS:2021:1234/ECLI:ES:TS:2020:99.',
    'Véase ECLI:ES:TS:2021:1234.ECLI:ES:TS:2020:99.',
  ]) {
    assert.equal(citasSinRespaldo(texto, ['ECLI:ES:TS:2020:99']).length, 1, texto)
  }
  // Contraprueba: separados, cada uno es su propia cita.
  assert.deepEqual(
    citasSinRespaldo('Véase ECLI:ES:TS:2021:1234 y ECLI:ES:TS:2020:99.', ['ECLI:ES:TS:2020:99']).map((h) => h.cita),
    ['ECLI:ES:TS:2021:1234'],
  )
})

// ── Respaldo por igualdad, no por subcadena ──────────────────────────────────

test('el respaldo exige el mismo identificador, no uno que lo contenga', () => {
  assert.equal(citasSinRespaldo('Véase ECLI:ES:TS:2021:12345.', ['ECLI:ES:TS:2021:1234']).length, 1)
  assert.equal(citasSinRespaldo('Véase ECLI:ES:TS:2021:1234.', ['ECLI:ES:TS:2021:1']).length, 1)
  assert.equal(citasSinRespaldo('Véase ROJ: STS 12345/2021.', ['ROJ: STS 1234/2021']).length, 1)
  assert.equal(citasSinRespaldo('Véase ROJ: STS 1234/2021.', ['ROJ: STS 12345/2021']).length, 1)
  // Normalización: mayúsculas, espacios y el prefijo ROJ:.
  assert.deepEqual(citasSinRespaldo('Véase roj:  sts  1234/2021.', ['ROJ: STS 1234/2021']), [])
  assert.deepEqual(citasSinRespaldo('Véase la sap  m 55/2018.', ['SAP M 55/2018']), [])
})

// ── Detección en prosa ───────────────────────────────────────────────────────

test('detecta la cita por abreviatura', () => {
  assert.ok(citaJurisprudencia('Como recuerda la STS 1234/2021, el plazo es de tres meses.'))
  assert.ok(citaJurisprudencia('la SAP Barcelona núm. 55/2018 lo confirma'))
})

test('detecta el nombre desarrollado y el coloquial', () => {
  // Estas tres formas son las que dejaba pasar un detector de solo abreviaturas.
  assert.ok(citaJurisprudencia('el Tribunal Constitucional, en su sentencia 190/2020, declaró…'))
  assert.ok(citaJurisprudencia('el Constitucional, en sentencia 12/2016, fijó doctrina'))
  assert.ok(citaJurisprudencia('el TC en su sentencia 45/2018'))
  assert.ok(citaJurisprudencia('el Tribunal Supremo, en su sentencia de 2017, sostuvo'))
})

test('detecta identificadores, fechas largas, asuntos del TJUE y Aranzadi', () => {
  assert.ok(citaJurisprudencia('ECLI:ES:TS:2021:1234'))
  assert.ok(citaJurisprudencia('ROJ: STS 1234/2021'))
  assert.ok(citaJurisprudencia('la sentencia del Tribunal Supremo de 12 de marzo de 2019'))
  assert.ok(citaJurisprudencia('el asunto C-415/2011'))
  assert.ok(citaJurisprudencia('RJ 2019/1234'))
})

test('no confunde el caso del propio usuario con una cita de doctrina', () => {
  assert.ok(!citaJurisprudencia('mi sentencia de divorcio de 2019 dice otra cosa'))
  assert.ok(!citaJurisprudencia('El contrato se firmó en 2021 por tres años.'))
  assert.ok(!citaJurisprudencia('El artículo 1124 del Código Civil regula la resolución.'))
})

test('detectarCitas devuelve todas las apariciones con su posición', () => {
  const texto = 'Primero la STS 1234/2021 y después la SAP 55/2018 lo confirman.'
  const hallazgos = detectarCitas(texto)
  assert.equal(hallazgos.length, 2)
  assert.match(hallazgos[0].cita, /STS 1234\/2021/)
  assert.match(hallazgos[1].cita, /SAP 55\/2018/)
  assert.ok(hallazgos[0].indice < hallazgos[1].indice)
})

// ── El uso real: citas sin respaldo ──────────────────────────────────────────

test('una cita respaldada por su identificador no se marca', () => {
  const texto = 'Como recuerda el Tribunal Supremo (ROJ: STS 1234/2021), el plazo es de tres meses.'
  assert.deepEqual(citasSinRespaldo(texto, ['ROJ: STS 1234/2021']), [])
  assert.deepEqual(citasSinRespaldo(texto, ['ECLI:ES:TS:2021:1234']), [])
})

test('una cita sin identificador declarado se marca', () => {
  const texto = 'el Tribunal Constitucional, en su sentencia 190/2020, declaró lo contrario'
  const sinRespaldo = citasSinRespaldo(texto, ['ROJ: STS 1234/2021'])
  assert.equal(sinRespaldo.length, 1)
  assert.match(sinRespaldo[0].cita, /190\/2020/)
})

test('un identificador declarado con forma inválida no respalda nada', () => {
  const texto = 'Como recuerda la STS 1234/2021, el plazo es de tres meses.'
  assert.equal(citasSinRespaldo(texto, ['sentencia del Supremo de 2021']).length, 1)
})

// ── Una cita sin respaldo no se esconde dentro de otra respaldada ────────────

test('una cita sin respaldo no se esconde tras un identificador declarado', () => {
  const declarados = ['ECLI:ES:TS:2021:1234']
  for (const [texto, escondida] of [
    ['El Tribunal Supremo (ECLI:ES:TS:2021:1234) y la sentencia 99/2020 lo dicen.', /99\/2020/],
    ['El Tribunal Supremo (ECLI:ES:TS:2021:1234), y la sentencia de 12 de mayo de 2020 lo dicen.', /12 de mayo de 2020/],
    ['El TS (ECLI:ES:TS:2021:1234) y el auto 55/2019 lo dicen.', /55\/2019/],
    ['El Tribunal Supremo (ROJ: STS 1234/2021) y la sentencia 99/2020 lo dicen.', /99\/2020/],
  ]) {
    const sin = citasSinRespaldo(texto, declarados.concat('ROJ: STS 1234/2021'))
    assert.ok(sin.length >= 1, texto)
    assert.ok(sin.some((h) => escondida.test(h.cita)), texto)
    assert.ok(sin.every((h) => !/ECLI:|STS 1234/.test(h.cita)), texto)
  }
  // Contraprueba: la cita del tribunal con su ECLI declarado sigue respaldada.
  assert.deepEqual(citasSinRespaldo('El Tribunal Supremo (ECLI:ES:TS:2021:1234) lo dice.', declarados), [])
  assert.deepEqual(citasSinRespaldo('El TS, en la ROJ: STS 1234/2021, lo dice.', ['ROJ: STS 1234/2021']), [])
})

test('una fecha junto a un identificador declarado: qué se marca', () => {
  const declarados = ['ECLI:ES:TS:2020:1234']
  // La fecha detrás del identificador no abre otra cita: la resolución es la del ECLI.
  assert.deepEqual(
    citasSinRespaldo('La sentencia del Tribunal Supremo (ECLI:ES:TS:2020:1234) de 12 de mayo de 2020 lo dice.', declarados),
    [],
  )
  // La fecha delante es una cita propia y, como en la 1.0, se marca: nada en el
  // texto ata esa fecha al ECLI que viene después. Ante la duda, marcar de más.
  const delante = citasSinRespaldo('La STS de 12 de mayo de 2020 (ECLI:ES:TS:2020:1234) lo dice.', declarados)
  assert.deepEqual(delante.map((h) => h.cita), ['STS de 12 de mayo de 2020'])
})

test('lo que queda al quitar los identificadores declarados no puede nombrar otra resolución', () => {
  // La ventana de 60 caracteres de una abreviatura puede abarcar un ECLI.
  const texto = 'Véase la STS (ECLI:ES:TS:2021:1234) 99/2020.'
  assert.equal(detectarCitas(texto).length, 1)
  assert.equal(citasSinRespaldo(texto, ['ECLI:ES:TS:2021:1234']).length, 1)
})

test('un número de resolución largo sigue detectándose', () => {
  assert.ok(citaJurisprudencia('el Tribunal Supremo, en su sentencia 1234567/2020, dijo'))
  assert.ok(citaJurisprudencia('el Tribunal Supremo, en su sentencia 123456789/2020, dijo'))
})

test('un texto sin citas no produce hallazgos', () => {
  assert.deepEqual(citasSinRespaldo('El artículo 1124 del Código Civil regula la resolución.'), [])
})

// ── PR de detección (verificación del 15/12 y revisión adversarial de #6) ────

test('N2: un ECLI con otra parte pegada tras «:» no es el ECLI declarado', () => {
  const r = citasSinRespaldo('Véase ECLI:ES:TS:2021:1234:5.', ['ECLI:ES:TS:2021:1234'])
  assert.deepEqual(r.map((c) => c.cita), ['ECLI:ES:TS:2021:1234:5'])
  assert.deepEqual(identificadoresEnTexto('ECLI:ES:TS:2021:1234:5'), [])
  // Los dos puntos que cierran la frase no cuentan como parte pegada.
  assert.deepEqual(citasSinRespaldo('Lo dice ECLI:ES:TS:2021:1234: el plazo es breve.', ['ECLI:ES:TS:2021:1234']), [])
})

test('N3: «ROJ» sin dos puntos y la forma del CENDOJ «Roj: … - ECLI:…»', () => {
  assert.deepEqual(citasSinRespaldo('Véase la sentencia (Roj STS 1234/2021).', ['ROJ: STS 1234/2021']), [])
  assert.deepEqual(citasSinRespaldo('Véase la sentencia (ROJ STS 1234/2021).', ['ECLI:ES:TS:2021:1234']), [])
  assert.ok(esRoj('ROJ STS 1234/2021'))
  assert.ok(esRoj('Roj STS 1234/2021'))
  assert.ok(!esRoj('ROJSTS 1234/2021'))
  assert.equal(normalizarIdentificador('Roj STS 1234/2021'), 'STS1234/2021')
  assert.equal(claveResolucion('Roj STS 1234/2021'), 'ECLI:ES:TS:2021:1234')
  const cendoj = 'Véase Roj: STS 1/2020 - ECLI:ES:TS:2020:1.'
  assert.deepEqual(citasSinRespaldo(cendoj, ['ECLI:ES:TS:2020:1']), [])
  assert.deepEqual(citasSinRespaldo(cendoj, ['ROJ: STS 1/2020']), [])
  // Sin respaldo declarado, las dos partes se marcan.
  assert.equal(citasSinRespaldo(cendoj, []).length, 2)
})

/** Citas que se detectan en «La STS 1234/2021 es clara.» + frase, sin contar la primera. */
function citasTrasLaPrimera(frase) {
  return detectarCitas(`La STS 1234/2021 es clara. ${frase}`).slice(1).map((c) => c.cita)
}

test('A3: plurales SSTS, SSTC, SSAP y AATS', () => {
  assert.deepEqual(citasTrasLaPrimera('En igual sentido, las SSTS 99/2020 y 100/2020.'), [
    'SSTS 99/2020',
    '100/2020',
  ])
  assert.deepEqual(citasTrasLaPrimera('Las SSTC 1/2020, AATS 3/2019 y SSAP 4/2018.'), [
    'SSTC 1/2020',
    'AATS 3/2019',
    'SSAP 4/2018',
  ])
})

test('A3: el segundo elemento de una lista es otra cita', () => {
  assert.deepEqual(citasTrasLaPrimera('Así lo declaran las STS 1234/2021 y 99/2020.'), [
    'STS 1234/2021',
    '99/2020',
  ])
  assert.deepEqual(citasTrasLaPrimera('Las STS 1/2020, 2/2020; 3/2020 e 4/2020.'), [
    'STS 1/2020',
    '2/2020',
    '3/2020',
    '4/2020',
  ])
  // Un identificador declarado no respalda al siguiente de la lista.
  const r = citasSinRespaldo('Véase ROJ: STS 1234/2021 y 99/2020.', ['ROJ: STS 1234/2021'])
  assert.deepEqual(r.map((c) => c.cita), ['99/2020'])
})

test('A3: «sentencias» en plural', () => {
  assert.deepEqual(citasTrasLaPrimera('Y las sentencias 12/2020 y 45/2021.'), ['sentencias 12/2020', '45/2021'])
})

test('A3: «n.º», «4.ª» y «Sala 1.ª» no cortan la cita', () => {
  assert.deepEqual(
    citasTrasLaPrimera('El Tribunal Constitucional, en su sentencia n.º 190/2020, declaró lo contrario.'),
    ['Tribunal Constitucional, en su sentencia n.º 190/2020'],
  )
  assert.deepEqual(
    citasTrasLaPrimera('La sentencia de la Audiencia Provincial de Madrid, Sección 4.ª, de 12 de mayo de 2020.'),
    ['Audiencia Provincial de Madrid, Sección 4.ª, de 12 de mayo de 2020'],
  )
  assert.deepEqual(citasTrasLaPrimera('El Tribunal Supremo, Sala 1.ª, de 3 de abril de 2019, lo dijo.'), [
    'Tribunal Supremo, Sala 1.ª, de 3 de abril de 2019',
  ])
  assert.deepEqual(citasTrasLaPrimera('Lo dijo la sentencia N.º 55/2020.'), ['sentencia N.º 55/2020'])
})

test('A3: punto de millar en el número', () => {
  assert.deepEqual(citasTrasLaPrimera('El Tribunal Supremo, en su sentencia 1.234/2021, dijo.'), [
    'Tribunal Supremo, en su sentencia 1.234/2021',
  ])
})

test('A3: un salto de línea suelto cuenta como espacio; dos cortan', () => {
  assert.deepEqual(citasTrasLaPrimera('la sentencia\n190/2020'), ['sentencia\n190/2020'])
  assert.deepEqual(citasTrasLaPrimera('la STS\n99/2020'), ['STS\n99/2020'])
  assert.deepEqual(citasTrasLaPrimera('la STS\r\n99/2020'), ['STS\r\n99/2020'])
  assert.deepEqual(citasTrasLaPrimera('la sentencia\n\n190/2020'), [])
})

test('el salto suelto solo une dentro de una cita: los encabezados no son cita', () => {
  assert.deepEqual(citasTrasLaPrimera('AL TRIBUNAL SUPREMO\nSala de lo Civil\nRecurso de casación 1234/2020'), [])
  assert.deepEqual(citasTrasLaPrimera('Asunto: Recurso\nFecha: 12/05/2020'), [])
  assert.deepEqual(citasTrasLaPrimera('Ante la Audiencia Provincial\nde Madrid, el 12 de mayo de 2020'), [])
  // En la misma línea, el tribunal con su fecha sigue siendo cita.
  assert.deepEqual(citasTrasLaPrimera('El Tribunal Supremo de 12 de mayo de 2020 lo dijo.'), [
    'Tribunal Supremo de 12 de mayo de 2020',
  ])
  assert.deepEqual(citasTrasLaPrimera('el auto\n12/2020'), ['auto\n12/2020'])
})

test('«autos» en plural es el procedimiento, no una cita', () => {
  assert.deepEqual(citasTrasLaPrimera('Así consta en los autos 123/2020.'), [])
  assert.deepEqual(citasTrasLaPrimera('En los autos de juicio ordinario núm. 456/2019.'), [])
  assert.deepEqual(citasTrasLaPrimera('Unidos a los autos de 3 de marzo de 2021.'), [])
  // Los autos en plural se citan con su abreviatura o con el tribunal.
  assert.deepEqual(citasTrasLaPrimera('Los AATS 12/2020 y 13/2020.'), ['AATS 12/2020', '13/2020'])
  assert.deepEqual(citasTrasLaPrimera('Los autos del Tribunal Supremo de 3 de marzo de 2021.'), [
    'Tribunal Supremo de 3 de marzo de 2021',
  ])
  assert.deepEqual(citasTrasLaPrimera('El auto 12/2020 inadmite.'), ['auto 12/2020'])
})

test('tercer estado: una cita en prosa junto a un identificador declarado', () => {
  const declarados = ['ECLI:ES:TS:2020:1234']
  const r = citasSinRespaldo('La STS 123/2020, de 12 de mayo (ECLI:ES:TS:2020:1234), fija el plazo.', declarados)
  // Sigue en la lista: nunca pasa a respaldada.
  assert.deepEqual(r, [{ cita: 'STS 123/2020', indice: 3, juntoA: 'ECLI:ES:TS:2020:1234' }])
  const delante = citasSinRespaldo('La STS de 12 de mayo de 2020 (ECLI:ES:TS:2020:1234) lo dice.', declarados)
  assert.equal(delante[0].juntoA, 'ECLI:ES:TS:2020:1234')
  // Sin el identificador declarado, no hay tercer estado: sin respaldo a secas.
  const sinDeclarar = citasSinRespaldo('La STS 123/2020 (ECLI:ES:TS:2020:1234) lo dice.', [])
  assert.ok(sinDeclarar.every((c) => !('juntoA' in c)))
  assert.equal(sinDeclarar.length, 2)
  // Con prosa por medio no está «junto».
  const lejos = citasSinRespaldo('La STS 123/2020 dice otra cosa que la de (ECLI:ES:TS:2020:1234).', declarados)
  assert.ok(lejos.every((c) => !('juntoA' in c)))
  // Una lista: el identificador de detrás puede ser de cualquiera; todos en rojo.
  for (const t of ['Las STS 1/2020 y 2/2020 (ECLI:ES:TS:2020:1234).', 'Las SSTS 1/2020 y 2/2020 (ECLI:ES:TS:2020:1234).']) {
    const lista = citasSinRespaldo(t, declarados)
    assert.equal(lista.length, 2, t)
    assert.ok(lista.every((c) => !('juntoA' in c)), t)
  }
  // Las citas sin tercer estado conservan exactamente la forma de la 1.0.
  assert.deepEqual(citasSinRespaldo('La STS 99/2020 lo dice.'), [{ cita: 'STS 99/2020', indice: 3 }])
})

test('una fecha corta tras una cita no es otro elemento de la lista', () => {
  const declarados = ['ECLI:ES:TS:2020:1234']
  assert.deepEqual(citasSinRespaldo('ROJ: STS 1234/2020, 12/05/2020', declarados), [])
  assert.deepEqual(citasSinRespaldo('ROJ: STS 1234/2020 y 12/05/2020, y otras', declarados), [])
  // Un elemento número/año sigue siéndolo.
  assert.deepEqual(
    detectarCitas('ROJ: STS 1234/2020, 12/2005, otra').map((c) => c.cita),
    ['ROJ: STS 1234/2020', '12/2005'],
  )
})

test('tercer estado: un año distinto del identificador deja la cita en rojo', () => {
  const ecli = 'ECLI:ES:TS:2021:1234'
  const roj = 'ROJ: STS 1234/2021'
  const rojo = [
    ['La STS 99/2015 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['El Tribunal Supremo en sentencia 7/2019, (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS de 12 de mayo de 2015 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS de 12/05/2015 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS 99/15 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    // La fecha del hueco también cuenta.
    ['La STS 123/2021, de 12 de mayo de 2015 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS 99/2015 (ROJ: STS 1234/2021) dice X.', roj],
  ]
  for (const [t, d] of rojo) {
    const r = citasSinRespaldo(t, [d])
    assert.equal(r.length, 1, t)
    assert.ok(!('juntoA' in r[0]), t)
  }
  const ambar = [
    ['La STS 99/2021 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS 99/21 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS de 12 de mayo de 2021 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS de 12/05/2021 (ECLI:ES:TS:2021:1234) dice X.', ecli],
    ['La STS 99/2021 (ROJ: STS 1234/2021) dice X.', roj],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0].juntoA, d, t)
  // El año de un asunto del TJUE es el de entrada: puede ser anterior al del
  // ECLI, nunca posterior.
  const tjue = 'ECLI:EU:C:2013:164'
  assert.equal(citasSinRespaldo('El TJUE, en el asunto C-415/11 (ECLI:EU:C:2013:164), lo resolvió.', [tjue])[0].juntoA, tjue)
  const posterior = citasSinRespaldo('El TJUE, en el asunto C-415/15 (ECLI:EU:C:2013:164), lo resolvió.', [tjue])
  assert.equal(posterior.length, 1)
  assert.ok(!('juntoA' in posterior[0]))
  const siglo = 'ECLI:EU:C:2001:10'
  assert.equal(citasSinRespaldo('El TJUE, en el asunto C-450/99 (ECLI:EU:C:2001:10), lo resolvió.', [siglo])[0].juntoA, siglo)
})

test('tercer estado: dos saltos de línea cortan el «junto a»', () => {
  const d = ['ECLI:ES:TS:2021:1234']
  assert.deepEqual(citasSinRespaldo('La STS 99/2021\n\nECLI:ES:TS:2021:1234 dice X.', d), [
    { cita: 'STS 99/2021', indice: 3 },
  ])
  assert.deepEqual(citasSinRespaldo('La STS 99/2021\r\n \r\nECLI:ES:TS:2021:1234 dice X.', d), [
    { cita: 'STS 99/2021', indice: 3 },
  ])
  // Un salto suelto sigue siendo «junto».
  assert.equal(citasSinRespaldo('La STS 99/2021\nECLI:ES:TS:2021:1234 dice X.', d)[0].juntoA, d[0])
})

test('tercer estado: un ECLI o ROJ mal formado no pasa a «junto a»', () => {
  const declarados = ['ECLI:ES:TS:2020:1234']
  assert.deepEqual(citasSinRespaldo('ECLI:ES:TS:21:99 (ECLI:ES:TS:2020:1234)', declarados), [
    { cita: 'ECLI:ES:TS:21:99', indice: 0 },
  ])
  // El prefijo queda fuera de la cita detectada y aun así cuenta.
  assert.deepEqual(citasSinRespaldo('ROJ: STS 12/20, ECLI:ES:TS:2020:1234', declarados), [
    { cita: 'STS 12/20', indice: 5 },
  ])
  assert.deepEqual(citasSinRespaldo('Roj XYZ 1/2020 (ECLI:ES:TS:2020:1234)', declarados), [
    { cita: 'Roj XYZ 1/2020', indice: 0 },
  ])
})

/** ¿La única cita sin respaldo de `t` sale en rojo (sin `juntoA`)? */
function soloRojo(t, d) {
  const r = citasSinRespaldo(t, [d])
  return r.length === 1 && !('juntoA' in r[0])
}

test('tercer estado: un órgano o un tipo distintos del identificador dejan la cita en rojo', () => {
  const rojo = [
    ['La STS 99/2021 (ECLI:ES:AN:2021:1234) dice X.', 'ECLI:ES:AN:2021:1234'],
    ['La SAP Madrid 55/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    // La abreviatura también cuenta dentro de la cita, no solo al principio.
    ['La sentencia (STSJ) 12/2021 (ECLI:ES:TS:2021:12) dice X.', 'ECLI:ES:TS:2021:12'],
    ['El ATS de 3 de marzo de 2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['La STC 190/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['El Tribunal Constitucional, en su sentencia 190/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['La STS 99/2021 (ECLI:ES:TS:2021:1234A) dice X.', 'ECLI:ES:TS:2021:1234A'],
    ['El asunto C-415/11 (ECLI:ES:TS:2013:164) dice X.', 'ECLI:ES:TS:2013:164'],
    // Igual con un ROJ: su abreviatura da el órgano y el tipo.
    ['La STS 99/2021 (ROJ: SAN 1234/2021) dice X.', 'ROJ: SAN 1234/2021'],
    ['La STS 99/2021 (ROJ: ATS 1234/2021) dice X.', 'ROJ: ATS 1234/2021'],
    ['La SAP Madrid 55/2021 (ROJ: STSJ M 1234/2021) dice X.', 'ROJ: STSJ M 1234/2021'],
    ['El auto del Tribunal Supremo de 3 de marzo de 2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['Las AATS 1/2021 (ECLI:ES:TS:2021:1234) dicen X.', 'ECLI:ES:TS:2021:1234'],
    ['La sentencia de la Audiencia Nacional 9/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['El asunto T-415/11 (ECLI:EU:C:2013:164) dice X.', 'ECLI:EU:C:2013:164'],
    ['El TEDH, en su sentencia de 3 de marzo de 2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    // Un juzgado de lo penal no es uno de primera instancia de Madrid.
    ['La SJP de 3 de marzo de 2021 (ROJ: SJPI M 1234/2021) dice X.', 'ROJ: SJPI M 1234/2021'],
    // Ni con la sede B: «JPI» + «B» no se lee como «JP» + «IB» (Illes Balears).
    ['La SJP de 3 de marzo de 2021 (ROJ: SJPI B 1234/2021) dice X.', 'ROJ: SJPI B 1234/2021'],
    // La forma coloquial dentro de la cita: «del Supremo», «del Constitucional», «la AN», «la AP de X».
    ['La sentencia del Supremo 9/2021 (ECLI:ES:AN:2021:9) dice X.', 'ECLI:ES:AN:2021:9'],
    ['La sentencia del Constitucional 190/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['La sentencia del Supremo de 3 de mayo de 2021 (ECLI:ES:AN:2021:9) dice X.', 'ECLI:ES:AN:2021:9'],
    ['La sentencia de la AN 9/2021 (ECLI:ES:TS:2021:5) dice X.', 'ECLI:ES:TS:2021:5'],
    ['La sentencia de la AP de Madrid 9/2021 (ECLI:ES:APB:2021:5) dice X.', 'ECLI:ES:APB:2021:5'],
    ['La sentencia atribuida al Supremo 9/2021 (ECLI:ES:AN:2021:9) dice X.', 'ECLI:ES:AN:2021:9'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  const ambar = [
    ['La sentencia de la AP de Madrid 9/2021 (ECLI:ES:APM:2021:5) dice X.', 'ECLI:ES:APM:2021:5'],
    ['La sentencia del Supremo 9/2021 (ECLI:ES:TS:2021:9) dice X.', 'ECLI:ES:TS:2021:9'],
    // Esto es un límite, no lo que se busca: «AN» y «AP» solo cuentan en
    // mayúsculas y como palabra entera, para no leerlas dentro de otras palabras.
    // Por eso «la an» y «la ap» en minúsculas no fijan el órgano y quedan en ámbar
    // (nunca en verde). Si un día se reconocen, estas dos pueden pasar a rojo.
    ['La sentencia de la an 9/2021 (ECLI:ES:TS:2021:5) dice X.', 'ECLI:ES:TS:2021:5'],
    ['La sentencia de la ap 9/2021 (ECLI:ES:TS:2021:5) dice X.', 'ECLI:ES:TS:2021:5'],
    ['La sentencia de APELACIÓN 9/2021 (ECLI:ES:TS:2021:5) dice X.', 'ECLI:ES:TS:2021:5'],
    ['El ATS de 3 de marzo de 2021 (ECLI:ES:TS:2021:1234A) dice X.', 'ECLI:ES:TS:2021:1234A'],
    ['La SAP Madrid 55/2021 (ECLI:ES:APM:2021:1234) dice X.', 'ECLI:ES:APM:2021:1234'],
    ['La STSJ Cataluña 55/2021 (ECLI:ES:TSJCAT:2021:1234) dice X.', 'ECLI:ES:TSJCAT:2021:1234'],
    ['La SAP Madrid 55/2021 (ROJ: SAP M 1234/2021) dice X.', 'ROJ: SAP M 1234/2021'],
    ['El AAP de Madrid de 3 de marzo de 2021 (ROJ: AAP M 1234/2021) dice X.', 'ROJ: AAP M 1234/2021'],
    ['Las SSTS 99/2021 (ECLI:ES:TS:2021:1234) lo dicen.', 'ECLI:ES:TS:2021:1234'],
    ['El Tribunal General, en el asunto T-415/11 (ECLI:EU:T:2013:164), lo resolvió.', 'ECLI:EU:T:2013:164'],
    // Sin órgano ni tipo basta el año; un ECLI de la UE no dice el tipo.
    ['Así lo dijo la resolución 99/2021 (ECLI:ES:AN:2021:1234).', 'ECLI:ES:AN:2021:1234'],
    ['La sentencia del TJUE de 3 de marzo de 2021 (ECLI:EU:C:2021:164) lo dice.', 'ECLI:EU:C:2021:164'],
    // «autos» en plural es el procedimiento, no un auto.
    ['La STS dictada en autos 123/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['La sentencia dictada en los autos 123/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
  for (const [t, d] of [
    ['El auto 123/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
    ['El Auto 123/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
  ]) assert.ok(soloRojo(t, d), t)
})

test('tercer estado: el guion duro del asunto del TJUE cuenta como guion', () => {
  const tjue = 'ECLI:EU:C:2013:164'
  for (const guion of ['\u2011', '\u2010']) {
    const t = `El TJUE, en el asunto C${guion}415/11 (ECLI:EU:C:2013:164), lo resolvió.`
    assert.equal(citasSinRespaldo(t, [tjue])[0].juntoA, tjue, JSON.stringify(guion))
    assert.ok(soloRojo(`El TJUE, en el asunto C${guion}415/15 (ECLI:EU:C:2013:164), lo resolvió.`, tjue))
    // El asunto da el órgano también con guion duro: no es del Supremo.
    assert.ok(soloRojo(`El asunto C${guion}415/13 (ECLI:ES:TS:2013:164) dice X.`, 'ECLI:ES:TS:2013:164'))
  }
})

test('tercer estado: la abreviatura o la sigla en minúsculas con la que empieza la cita también se compara', () => {
  const rojo = [
    ['Según la sts 99/2021 (ECLI:ES:AN:2021:1234), X.', 'ECLI:ES:AN:2021:1234'],
    ['Según el ats 99/2021 (ECLI:ES:TS:2021:1234), X.', 'ECLI:ES:TS:2021:1234'],
    ['Según la san 99/2021 (ECLI:ES:TS:2021:1234), X.', 'ECLI:ES:TS:2021:1234'],
    ['Según el ts, en sentencia 9/2021 (ECLI:ES:AN:2021:9), X.', 'ECLI:ES:AN:2021:9'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  const ambar = [
    ['Según la sts 99/2021 (ECLI:ES:TS:2021:1234), X.', 'ECLI:ES:TS:2021:1234'],
    ['Según el ats 99/2021 (ECLI:ES:TS:2021:1234A), X.', 'ECLI:ES:TS:2021:1234A'],
    // Dentro de la cita, solo en mayúsculas: «San Sebastián» no es una SAN.
    ['La SAP de San Sebastián 5/2020 (ECLI:ES:APSS:2020:5) dice X.', 'ECLI:ES:APSS:2020:5'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
})

test('tercer estado: «alto tribunal», «AN» y «AP» delante de la cita fijan el órgano', () => {
  const rojo = [
    ['El alto tribunal, en sentencia 9/2021 (ECLI:ES:AN:2021:9), dice X.', 'ECLI:ES:AN:2021:9'],
    ['El Alto Tribunal, en sentencia 9/2021 (ECLI:ES:TSJM:2021:9), dice X.', 'ECLI:ES:TSJM:2021:9'],
    ['La AN, en sentencia 9/2021 (ECLI:ES:TS:2021:9), dice X.', 'ECLI:ES:TS:2021:9'],
    ['La AP de Madrid, en su sentencia 5/2020 (ECLI:ES:APB:2020:5), dice X.', 'ECLI:ES:APB:2020:5'],
    ['El TS, en sentencia 9/2021 (ECLI:ES:AN:2021:9), dice X.', 'ECLI:ES:AN:2021:9'],
    ['El TC, en sentencia 9/2021 (ECLI:ES:TS:2021:9), dice X.', 'ECLI:ES:TS:2021:9'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  // «El alto tribunal» puede ser el Supremo o el Constitucional.
  const ambar = [
    ['El Alto Tribunal, en sentencia 9/2021 (ECLI:ES:TS:2021:9), dice X.', 'ECLI:ES:TS:2021:9'],
    ['El Alto Tribunal, en sentencia 9/2021 (ECLI:ES:TC:2021:9), dice X.', 'ECLI:ES:TC:2021:9'],
    ['La AN, en sentencia 9/2021 (ECLI:ES:AN:2021:9), dice X.', 'ECLI:ES:AN:2021:9'],
    ['La AP de Madrid, en su sentencia 5/2020 (ECLI:ES:APM:2020:5), dice X.', 'ECLI:ES:APM:2020:5'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
})

test('tercer estado: la sede que nombra la cita tiene que ser la del identificador', () => {
  const rojo = [
    ['La SAP Madrid 5/2020 (ECLI:ES:APB:2020:5) dice X.', 'ECLI:ES:APB:2020:5'],
    ['La Audiencia Provincial de Madrid, en sentencia 5/2020 (ECLI:ES:APB:2020:5), dice X.', 'ECLI:ES:APB:2020:5'],
    ['La STSJ de Madrid 9/2021 (ECLI:ES:TSJCAT:2021:9) dice X.', 'ECLI:ES:TSJCAT:2021:9'],
    ['La SAP de A Coruña 5/2020 (ROJ: SAP PO 5/2020) dice X.', 'ROJ: SAP PO 5/2020'],
    ['La SAP de Lérida 5/2020 (ECLI:ES:APGI:2020:5) dice X.', 'ECLI:ES:APGI:2020:5'],
    ['La SAP de Gerona 5/2020 (ECLI:ES:APB:2020:5) dice X.', 'ECLI:ES:APB:2020:5'],
    ['La STSJ de Castilla y León 9/2021 (ECLI:ES:TSJCLM:2021:9) dice X.', 'ECLI:ES:TSJCLM:2021:9'],
    ['El Tribunal Superior de Justicia del País Vasco, en sentencia 9/2021 (ECLI:ES:TSJNA:2021:9), dice X.', 'ECLI:ES:TSJNA:2021:9'],
    ['El SJPI de Sevilla de 3 de marzo de 2021 (ROJ: SJPI M 1234/2021) dice X.', 'ROJ: SJPI M 1234/2021'],
    ['La SAP de Cádiz (Ceuta) 5/2020 (ECLI:ES:APCA:2020:5) dice X.', 'ECLI:ES:APCA:2020:5'],
    ['El Tribunal Superior de Justicia de Castilla y León (Burgos), en sentencia 9/2021 (ROJ: STSJ CLM 9/2021), dice X.', 'ROJ: STSJ CLM 9/2021'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  const ambar = [
    ['La SAP Madrid 5/2020 (ECLI:ES:APM:2020:5) dice X.', 'ECLI:ES:APM:2020:5'],
    ['La Audiencia Provincial de Madrid, en sentencia 5/2020 (ECLI:ES:APM:2020:5), dice X.', 'ECLI:ES:APM:2020:5'],
    ['La STSJ de Madrid 9/2021 (ECLI:ES:TSJM:2021:9) dice X.', 'ECLI:ES:TSJM:2021:9'],
    ['La SAP de La Coruña 5/2020 (ROJ: SAP C 5/2020) dice X.', 'ROJ: SAP C 5/2020'],
    ['La SAP de Gerona 5/2020 (ECLI:ES:APGI:2020:5) dice X.', 'ECLI:ES:APGI:2020:5'],
    ['La SAP de Illes Balears 5/2020 (ECLI:ES:APIB:2020:5) dice X.', 'ECLI:ES:APIB:2020:5'],
    ['La STSJ de Euskadi 9/2021 (ECLI:ES:TSJPV:2021:9) dice X.', 'ECLI:ES:TSJPV:2021:9'],
    ['La STSJ Castilla-La Mancha 9/2021 (ECLI:ES:TSJCLM:2021:9) dice X.', 'ECLI:ES:TSJCLM:2021:9'],
    ['La STSJ de Comunitat Valenciana 9/2021 (ECLI:ES:TSJCV:2021:9) dice X.', 'ECLI:ES:TSJCV:2021:9'],
    // Un TSJ con varias sedes se compara por comunidad.
    ['La STSJ de Andalucía (Sevilla) 9/2021 (ECLI:ES:TSJAND:2021:9) dice X.', 'ECLI:ES:TSJAND:2021:9'],
    ['El Tribunal Superior de Justicia de Castilla y León (Burgos), en sentencia 9/2021 (ROJ: STSJ CL 9/2021), dice X.', 'ROJ: STSJ CL 9/2021'],
    // La sección de Ceuta es de la AP de Cádiz; Ceuta y Melilla van al TSJ de Andalucía.
    ['La SAP de Cádiz (Ceuta) 5/2020 (ECLI:ES:APCE:2020:5) dice X.', 'ECLI:ES:APCE:2020:5'],
    ['La STSJ de Melilla 9/2021 (ROJ: STSJ AND 9/2021) dice X.', 'ROJ: STSJ AND 9/2021'],
    // Sin sede en el identificador, o un lugar que no está en el mapa: nada que comparar.
    ['La SAP Madrid 5/2020 (ROJ: SAP 5/2020) dice X.', 'ROJ: SAP 5/2020'],
    ['La SAP de Villanueva 5/2020 (ECLI:ES:APB:2020:5) dice X.', 'ECLI:ES:APB:2020:5'],
    // La sede es la que sigue al órgano; un lugar tras la coma no cuenta.
    ['La Audiencia Provincial de Madrid, como la de Toledo, en sentencia 5/2020 (ECLI:ES:APM:2020:5), dice X.', 'ECLI:ES:APM:2020:5'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
  // La búsqueda de la sede es por tabla y sobre un tramo corto: lineal.
  const d = ['ECLI:ES:TSJAND:2021:9']
  const t = 'La STSJ de Andalucía (Sevilla) 9/2021 (ECLI:ES:TSJAND:2021:9) dice X. '.repeat(5000)
  const t0 = performance.now()
  citasSinRespaldo(t, d)
  assert.ok(performance.now() - t0 < 1500)
})

test('tercer estado: un identificador junto a dos citas de número distinto las deja en rojo', () => {
  const d = ['ECLI:ES:TS:2021:1234']
  const dos = citasSinRespaldo('La STS 1/2021 (ECLI:ES:TS:2021:1234) y la STS 2/2021 (ECLI:ES:TS:2021:1234) dicen X.', d)
  assert.deepEqual(dos.map((c) => c.cita), ['STS 1/2021', 'STS 2/2021'])
  assert.ok(dos.every((c) => !('juntoA' in c)))
  // También si el segundo es el ROJ de la misma resolución.
  const mezcla = citasSinRespaldo(
    'La STS 1/2021 (ECLI:ES:TS:2021:1234) y la STS 2/2021 (ROJ: STS 1234/2021) dicen X.',
    [...d, 'ROJ: STS 1234/2021'],
  )
  assert.ok(mezcla.every((c) => !('juntoA' in c)))
  // La misma cita repetida con su identificador sigue en ámbar; el millar no cambia el número.
  const repetida = citasSinRespaldo('La STS 1.234/2021 (ECLI:ES:TS:2021:1234). Como dice la STS 1234/2021 (ECLI:ES:TS:2021:1234), X.', d)
  assert.equal(repetida.length, 2)
  assert.ok(repetida.every((c) => c.juntoA === d[0]))
  // El año con dos o con cuatro cifras es el mismo; un número distinto, no.
  for (const t of [
    'STS 99/21 (ECLI:ES:TS:2021:1234). STS 99/2021 (ECLI:ES:TS:2021:1234).',
    'La STS 99/2021 (ECLI:ES:TS:2021:1234) y la sentencia 99/21 (ECLI:ES:TS:2021:1234) dicen X.',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === d[0]), t)
  }
  for (const t of [
    'STS 98/21 (ECLI:ES:TS:2021:1234). STS 99/2021 (ECLI:ES:TS:2021:1234).',
    'STS 2021/2021 (ECLI:ES:TS:2021:1234). STS 21/2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    assert.ok(citasSinRespaldo(t, d).every((c) => !('juntoA' in c)), t)
  }
  // El número con espacios o con guion es el mismo número («1 / 2021», «1-2021»).
  for (const t of [
    'sentencia 1 / 2021 (ECLI:ES:TS:2021:1234). sentencia 2 / 2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 1-2021 (ECLI:ES:TS:2021:1234). sentencia 2-2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 1 / 2021 (ECLI:ES:TS:2021:1234). STS 2/2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 1.234 - 2021 (ECLI:ES:TS:2021:1234). sentencia 1235/2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021 (ECLI:ES:TS:2021:1234). sentencia 2 - 21 (ECLI:ES:TS:2021:1234).',
    'STS 10/2021 (ECLI:ES:TS:2021:1234). STS 1/2021 (ECLI:ES:TS:2021:1234).',
    'STS 0100/2021 (ECLI:ES:TS:2021:1234). STS 1/2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => !('juntoA' in c)), t)
  }
  for (const t of [
    'sentencia 1 / 2021 (ECLI:ES:TS:2021:1234). sentencia 1/2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 1-2021 (ECLI:ES:TS:2021:1234). STS 1/21 (ECLI:ES:TS:2021:1234).',
    'sentencia 1.234 / 2021 (ECLI:ES:TS:2021:1234). STS 1234/2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 3/2021 de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234). sentencia 3-2021 de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    // El cero delante no cambia el número.
    'STS 099/2021 (ECLI:ES:TS:2021:1234). STS 99/2021 (ECLI:ES:TS:2021:1234).',
    'sentencia 007 / 2021 (ECLI:ES:TS:2021:1234). sentencia 7-2021 (ECLI:ES:TS:2021:1234).',
    'STS 0/2021 (ECLI:ES:TS:2021:1234). STS 00/2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === d[0]), t)
  }
  // Un número y una fecha no se contradicen; dos números o dos fechas distintos, sí.
  for (const t of [
    'STS 99/2021 (ECLI:ES:TS:2021:1234). STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'El Tribunal Supremo, en su sentencia 99/2021 (ECLI:ES:TS:2021:1234), y la STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === d[0]), t)
  }
  for (const t of [
    'La STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). La STS de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'STS 99/2021 (ECLI:ES:TS:2021:1234). STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS 98/2021 (ECLI:ES:TS:2021:1234).',
    'STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS 99/2021 (ECLI:ES:TS:2021:1234). STS de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    assert.ok(citasSinRespaldo(t, d).every((c) => !('juntoA' in c)), t)
  }
  // La fecha del hueco cuenta: «STS 1/2021, de 3 de mayo de 2021 (ECLI:…)».
  for (const t of [
    'STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS 1/2021, de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 3 de mayo (ECLI:ES:TS:2021:1234). STS 1/2021, de 4 de mayo (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS 1/2021, de 3 de junio de 2021 (ECLI:ES:TS:2021:1234).',  ]) {
    assert.ok(citasSinRespaldo(t, d).every((c) => !('juntoA' in c)), t)
  }
  // La fecha corta es una fecha, no un número: «04/05/2021» es el 4 de mayo.
  for (const t of [
    'STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 04/05/2021 (ECLI:ES:TS:2021:1234).',
    'STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 3/6/2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 4/5/2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    assert.ok(citasSinRespaldo(t, d).every((c) => !('juntoA' in c)), t)
  }
  for (const t of [
    'STS de 03/05/2021 (ECLI:ES:TS:2021:1234). STS 99/2021 (ECLI:ES:TS:2021:1234).',
    'STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 03/05/2021 (ECLI:ES:TS:2021:1234).',
    'STS de 3/5/21 (ECLI:ES:TS:2021:1234). STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === d[0]), t)
  }
  // El mismo día con y sin año, o con un cero delante, es la misma fecha.
  for (const t of [
    'STS 1/2021, de 3 de mayo (ECLI:ES:TS:2021:1234). STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 03 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).',
    'STS 1/2021, de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). STS 1/2021 (ECLI:ES:TS:2021:1234).',
  ]) {
    const r = citasSinRespaldo(t, d)
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === d[0]), t)
  }
  // La sala o la sección no cambian el número; otro número o fecha, sí.
  const apm = 'ECLI:ES:APM:2021:5'
  for (const [t, id] of [
    ['STS 99/2021 (ECLI:ES:TS:2021:1234). STS (Sala 1.ª) 99/2021 (ECLI:ES:TS:2021:1234).', d[0]],
    ['La STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). La STS (Sala 1.ª) de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234).', d[0]],
    [`La SAP Madrid 5/2021 (${apm}). La SAP Madrid (Sección 28) 5/2021 (${apm}).`, apm],
    [`La SAP Madrid 5/2021 (${apm}). La SAP Madrid (Secc. 28.ª) 5/2021 (${apm}).`, apm],
    [`La SAP Madrid de 3 de mayo de 2021 (${apm}). La SAP Madrid (Sección 28) de 3 de mayo de 2021 (${apm}).`, apm],
    [`La SAP Madrid de 3 de mayo de 2021 (${apm}). La SAP Madrid (28.ª) de 3 de mayo de 2021 (${apm}).`, apm],
  ]) {
    const r = citasSinRespaldo(t, [id])
    assert.equal(r.length, 2, t)
    assert.ok(r.every((c) => c.juntoA === id), t)
  }
  for (const [t, id] of [
    ['STS 99/2021 (ECLI:ES:TS:2021:1234). STS (Sala 1.ª) 98/2021 (ECLI:ES:TS:2021:1234).', d[0]],
    ['La STS de 3 de mayo de 2021 (ECLI:ES:TS:2021:1234). La STS (Sala 1.ª) de 4 de mayo de 2021 (ECLI:ES:TS:2021:1234).', d[0]],
    [`La SAP Madrid 5/2021 (${apm}). La SAP Madrid (Sección 28) 6/2021 (${apm}).`, apm],
  ]) {
    assert.ok(citasSinRespaldo(t, [id]).every((c) => !('juntoA' in c)), t)
  }
  // Muchas citas con el mismo identificador se resuelven en tiempo lineal.
  const t = 'La STS 1/2021 (ECLI:ES:TS:2021:1234) dice X. '.repeat(5000)
  const t0 = performance.now()
  citasSinRespaldo(t, d)
  assert.ok(performance.now() - t0 < 1500)
})

// ── Formas corrientes de citar (PR #8) ───────────────────────────────────────

test('detecta la abreviatura con sede, sección, sala o «núm.» antes del número', () => {
  // Antes no se detectaban: una cita inventada así salía como si no hubiera cita.
  const casos = [
    ['La SAP de Madrid (Sección 28.ª) 9/2021 declara X.', 'SAP de Madrid (Sección 28.ª) 9/2021'],
    ['La SAP Barcelona (Sección 15.ª) 120/2021 declara X.', 'SAP Barcelona (Sección 15.ª) 120/2021'],
    ['La SAP Barcelona, Sección 15.ª, núm. 120/2021 declara X.', 'SAP Barcelona, Sección 15.ª, núm. 120/2021'],
    ['La STSJ de Canarias (Las Palmas) 9/2021 declara X.', 'STSJ de Canarias (Las Palmas) 9/2021'],
    ['La STSJ de Castilla-La Mancha núm. 9/2021 declara X.', 'STSJ de Castilla-La Mancha núm. 9/2021'],
    ['STSJ de Andalucía (Sevilla), Sala de lo Social, 1200/2020', 'STSJ de Andalucía (Sevilla), Sala de lo Social, 1200/2020'],
    ['SAP de Santa Cruz de Tenerife 9/2021', 'SAP de Santa Cruz de Tenerife 9/2021'],
    ['STS 99 / 2021', 'STS 99 / 2021'],
    ['La SAP de San Sebastián 5/2019 dice X.', 'SAP de San Sebastián 5/2019'],
  ]
  for (const [t, cita] of casos) {
    assert.deepEqual(detectarCitas(t).map((c) => c.cita), [cita], t)
    assert.deepEqual(citasSinRespaldo(t).map((c) => c.cita), [cita], t)
  }
  // La sede que nombran se compara con la del identificador.
  const ambar = [
    ['La SAP de Madrid (Sección 28.ª) 9/2021 (ECLI:ES:APM:2021:9) declara X.', 'ECLI:ES:APM:2021:9'],
    ['La STSJ de Canarias (Las Palmas) 9/2021 (ECLI:ES:TSJICAN:2021:9) declara X.', 'ECLI:ES:TSJICAN:2021:9'],
    ['SAP de Santa Cruz de Tenerife 9/2021 (ECLI:ES:APTF:2021:9)', 'ECLI:ES:APTF:2021:9'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
  for (const [t, d] of [
    ['La SAP de Madrid (Sección 28.ª) 9/2021 (ECLI:ES:APB:2021:9) declara X.', 'ECLI:ES:APB:2021:9'],
    ['La STSJ de Canarias (Las Palmas) 9/2021 (ECLI:ES:TSJAND:2021:9) declara X.', 'ECLI:ES:TSJAND:2021:9'],
    ['SAP de Santa Cruz de Tenerife 9/2021 (ECLI:ES:APGC:2021:9)', 'ECLI:ES:APGC:2021:9'],
  ]) assert.ok(soloRojo(t, d), t)
})

test('la ventana de la abreviatura no cruza un año ni otra abreviatura', () => {
  // El número que sigue a «de AAAA» es de otra cosa (un recurso); el año ya es la cita.
  assert.deepEqual(detectarCitas('La STS de 2020 (rec. 5/2019) dice X.').map((c) => c.cita), ['STS de 2020'])
  // El número que sigue a otra abreviatura es de esa otra.
  assert.deepEqual(
    detectarCitas('La STS de 3 de mayo, que confirma la SAP 5/2019, dice X.').map((c) => c.cita),
    ['SAP 5/2019'],
  )
  assert.deepEqual(
    detectarCitas('La STS confirmó lo que dijo la SAP 5/2019.').map((c) => c.cita),
    ['SAP 5/2019'],
  )
})

test('la ventana de la abreviatura sí cruza «de» + el número y «desde AAAA»', () => {
  // Cuatro cifras seguidas de «/» son el número, no un año; «desde» no es «de».
  for (const [t, cita] of [
    ['La STS de 1234/2021 dice X.', 'STS de 1234/2021'],
    ['La STS de 2021/1234 dice X.', 'STS de 2021/1234'],
    ['La STS (desde 2019) 5/2021 dice X.', 'STS (desde 2019) 5/2021'],
    ['La STS de 2021 / 1234 dice X.', 'STS de 2021 / 1234'],
    ['La STS de 2021\t/\t1234 dice X.', 'STS de 2021\t/\t1234'],
  ]) {
    assert.deepEqual(detectarCitas(t).map((c) => c.cita), [cita], t)
    assert.deepEqual(citasSinRespaldo(t).map((c) => c.cita), [cita], t)
  }
  // Junto a su identificador queda en ámbar, nunca verde.
  assert.deepEqual(
    citasSinRespaldo('La STS de 1234/2021 (ECLI:ES:TS:2021:1234) dice X.', ['ECLI:ES:TS:2021:1234']),
    [{ cita: 'STS de 1234/2021', indice: 3, juntoA: 'ECLI:ES:TS:2021:1234' }],
  )
})

test('«de AAAA / N» con una cifra o punto de millar tras la barra sale en rojo y no se traga otro identificador', () => {
  for (const [t, declarados, esperada] of [
    ['La STS de 2021 / 5, según ROJ: SAN 39/2015, dice X.', ['ROJ: SAN 39/2015'], 'STS de 2021 / 5'],
    ['La STS de 2021\t/\t5, según ROJ: SAN 39/2015, dice X.', ['ROJ: SAN 39/2015'], 'STS de 2021\t/\t5'],
    ['La STS de 2021 / 1.234, según ROJ: SAN 39/2015, dice X.', ['ROJ: SAN 39/2015'], 'STS de 2021 / 1.234'],
    ['La STS de 2021 / 5, según Ley 39/2015 (ECLI:ES:TS:2015:39) dice X.', ['ECLI:ES:TS:2015:39'], 'STS de 2021 / 5'],
    ['La STS de 2021/5 dice X.', [], 'STS de 2021/5'],
    ['La STS de 2021/1.234 dice X.', [], 'STS de 2021/1.234'],
    ['La STS 2021/1.234 (ROJ: STS 5/2021) dice X.', ['ROJ: STS 5/2021'], 'STS 2021/1.234'],
  ]) {
    const r = citasSinRespaldo(t, declarados)
    assert.deepEqual(r.map((c) => c.cita), [esperada], t)
    assert.ok(r.every((c) => !('juntoA' in c)), t)
  }
})

test('el número y las listas tras «de AAAA» o «(de AAAA)» no pierden ningún aviso', () => {
  for (const [t, declarados, esperadas] of [
    ['Las SSTS (de 2019) 5/2021 y 6/2021 dicen X.', [], ['SSTS (de 2019) 5/2021', '6/2021']],
    ['Las SSTS de 2019 núm. 5/2019 y 6/2021 dicen X.', [], ['SSTS de 2019 núm. 5/2019', '6/2021']],
    ['La SAP de Madrid de 2020 5/2021, 99/2020 dice X.', [], ['SAP de Madrid de 2020 5/2021', '99/2020']],
    [
      'La STS 99/2021 (ECLI:ES:TS:2021:99). La STS (de 2021) 5/2021 (ECLI:ES:TS:2021:99).',
      ['ECLI:ES:TS:2021:99'],
      ['STS 99/2021', 'STS (de 2021) 5/2021'],
    ],
    ['Las SSTS de 2020 (rec. 5/2019) y 6/2021 dicen X.', [], ['SSTS de 2020', '6/2021']],
    [
      'Las SSTS de fecha 12 de mayo de 2020, 99/2020 (ECLI:ES:TS:2020:1234) dicen X.',
      ['ECLI:ES:TS:2020:1234'],
      ['SSTS de fecha 12 de mayo de 2020', '99/2020'],
    ],
  ]) {
    const r = citasSinRespaldo(t, declarados)
    assert.deepEqual(r.map((c) => c.cita), esperadas, t)
    assert.ok(r.every((c) => !('juntoA' in c)), t)
  }
})

test('salen en rojo: la sede, el órgano o el tipo no son los del identificador', () => {
  const rojo = [
    // La sección entre el órgano y la sede no esconde la sede.
    ['La sentencia de la Audiencia Provincial (Sección 15.ª) de Barcelona 120/2021 (ECLI:ES:APM:2021:4455) dice X.', 'ECLI:ES:APM:2021:4455'],
    // «la Audiencia de Barcelona» delante de la cita es una Audiencia Provincial.
    ['La Audiencia de Barcelona, en sentencia 120/2021 (ECLI:ES:TS:2021:4455) dice X.', 'ECLI:ES:TS:2021:4455'],
    ['La Audiencia, en sentencia 120/2021 (ECLI:ES:TS:2021:4455) dice X.', 'ECLI:ES:TS:2021:4455'],
    // Y dentro de la cita, con su lugar.
    ['La sentencia de la Audiencia de Barcelona 120/2021 (ECLI:ES:TS:2021:4455) dice X.', 'ECLI:ES:TS:2021:4455'],
    ['La sentencia de la Audiencia de Barcelona 120/2021 (ECLI:ES:APM:2021:4455) dice X.', 'ECLI:ES:APM:2021:4455'],
    ['La SJP de 3 de marzo de 2021 (ROJ: SJPI B 1234/2021) dice X.', 'ROJ: SJPI B 1234/2021'],
    // «Tribunal de Justicia» a secas es el de la Unión.
    ['La sentencia del Tribunal de Justicia de 3 de marzo de 2021 (ECLI:ES:TS:2021:5) dice X.', 'ECLI:ES:TS:2021:5'],
    // «sentencia constitucional» es del Tribunal Constitucional.
    ['La sentencia constitucional 190/2021 (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  // Con el identificador que sí corresponde, ámbar: el rojo viene de la discrepancia.
  const ambar = [
    ['La sentencia de la Audiencia Provincial (Sección 15.ª) de Barcelona 120/2021 (ECLI:ES:APB:2021:4455) dice X.', 'ECLI:ES:APB:2021:4455'],
    ['La Audiencia de Barcelona, en sentencia 120/2021 (ECLI:ES:APB:2021:4455) dice X.', 'ECLI:ES:APB:2021:4455'],
    ['La Audiencia, en sentencia 120/2021 (ECLI:ES:AN:2021:4455) dice X.', 'ECLI:ES:AN:2021:4455'],
    ['La sentencia de la Audiencia de Barcelona 120/2021 (ECLI:ES:APB:2021:4455) dice X.', 'ECLI:ES:APB:2021:4455'],
    ['La SJP de 3 de marzo de 2021 (ROJ: SJP B 1234/2021) dice X.', 'ROJ: SJP B 1234/2021'],
    ['La sentencia del Tribunal de Justicia de 3 de marzo de 2021 (ECLI:EU:C:2021:5) dice X.', 'ECLI:EU:C:2021:5'],
    ['La sentencia constitucional 190/2021 (ECLI:ES:TC:2021:1234) dice X.', 'ECLI:ES:TC:2021:1234'],
  ]
  for (const [t, d] of ambar) assert.equal(citasSinRespaldo(t, [d])[0]?.juntoA, d, t)
  // «audiencia» sin lugar dentro de la cita es una vista, no un órgano.
  assert.equal(
    citasSinRespaldo('La sentencia de la audiencia de 3 de mayo de 2021 (ECLI:ES:TS:2021:5) dice X.', ['ECLI:ES:TS:2021:5'])[0]?.juntoA,
    'ECLI:ES:TS:2021:5',
  )
})

test('salen en ámbar: lo que cabe en el hueco entre la cita y su identificador', () => {
  const ambar = [
    // Un recurso en el hueco: su año no es el de la sentencia.
    ['La STS de 12 de mayo de 2020 (rec. 4567/2019) (ECLI:ES:TS:2020:1234) dice X.', 'ECLI:ES:TS:2020:1234', 'STS de 12 de mayo de 2020'],
    ['La STS 99/2021 (rec. 5/2019); ECLI:ES:TS:2021:1234 dice X.', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    // Fecha y recurso juntos caben en el hueco (hasta 80 caracteres).
    ['La STS 99/2021, de fecha 23 de septiembre de 2021 (recurso de casación núm. 4567/2019) (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    // STJUE + asunto: las dos citas se miran contra el mismo ECLI.
    ['La STJUE de 14 de marzo de 2013, asunto C-415/11 (ECLI:EU:C:2013:164), dice X.', 'ECLI:EU:C:2013:164', 'STJUE de 14 de marzo de 2013'],
    ['La STJUE de 14 de marzo de 2013, asunto C-415/11 (ECLI:EU:C:2013:164), dice X.', 'ECLI:EU:C:2013:164', 'asunto C-415/11'],
    // Fecha corta en el hueco.
    ['La STS 99/2021 de 04/05/2021 (ECLI:ES:TS:2021:1234)', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    // Juzgados: el «n.º 3» no es la sede, y «SJS» es el SJSO del ROJ.
    ['La SJS n.º 3 de Madrid 5/2020 (ROJ: SJSO M 99/2020) dice X.', 'ROJ: SJSO M 99/2020', 'SJS n.º 3 de Madrid 5/2020'],
    ['La SJPI 9/2021 (ECLI:ES:JPI:2021:9)', 'ECLI:ES:JPI:2021:9', 'SJPI 9/2021'],
    // El órgano en el hueco.
    ['Según la sentencia 1234/2021 del Supremo (ECLI:ES:TS:2021:1234).', 'ECLI:ES:TS:2021:1234', 'sentencia 1234/2021'],
    // Mayúsculas con tilde: «DEBÍAN» no contiene la sigla «AN».
    ['LA SENTENCIA QUE DEBÍAN CUMPLIR 9/2021 (ECLI:ES:TS:2021:5) DICE X.', 'ECLI:ES:TS:2021:5', '9/2021'],
    // Guion, raya o punto y coma en el hueco.
    ['La STS 99/2021 - ECLI:ES:TS:2021:1234 dice X.', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    ['La STS 99/2021 – (ECLI:ES:TS:2021:1234) dice X.', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    ['La STS 99/2021; ECLI:ES:TS:2021:1234 dice X.', 'ECLI:ES:TS:2021:1234', 'STS 99/2021'],
    // Sección y fecha sin año en el hueco.
    ['La SAP de Barcelona, Sección 15.ª, 120/2021, de 3 de mayo (ECLI:ES:APB:2021:4455)', 'ECLI:ES:APB:2021:4455', 'SAP de Barcelona, Sección 15.ª, 120/2021'],
  ]
  for (const [t, d, cita] of ambar) {
    const c = citasSinRespaldo(t, [d]).find((x) => x.cita.includes(cita))
    assert.equal(c?.juntoA, d, `${t} → ${cita}`)
  }
  // Lo que hay en el hueco no tapa una discrepancia: con otro órgano, sede o año, rojo.
  const rojo = [
    ['La STS de 12 de mayo de 2020 (rec. 4567/2019) (ECLI:ES:AN:2020:1234) dice X.', 'ECLI:ES:AN:2020:1234'],
    ['La STS 99/2021 de 04/05/2020 (ECLI:ES:TS:2021:1234)', 'ECLI:ES:TS:2021:1234'],
    ['La SJS n.º 3 de Madrid 5/2020 (ROJ: SJSO B 99/2020) dice X.', 'ROJ: SJSO B 99/2020'],
    ['La SJS n.º 3 de Madrid 5/2020 (ROJ: SJPI M 99/2020) dice X.', 'ROJ: SJPI M 99/2020'],
    ['La SJPI 9/2021 (ECLI:ES:JSO:2021:9)', 'ECLI:ES:JSO:2021:9'],
    ['Según la sentencia 1234/2021 del Supremo (ECLI:ES:AN:2021:1234).', 'ECLI:ES:AN:2021:1234'],
    ['LA SENTENCIA DE LA AN 9/2021 (ECLI:ES:TS:2021:5) DICE X.', 'ECLI:ES:TS:2021:5'],
    ['La STS 99/2021 - ECLI:ES:AN:2021:1234 dice X.', 'ECLI:ES:AN:2021:1234'],
    ['La SAP de Barcelona, Sección 15.ª, 120/2021, de 3 de mayo (ECLI:ES:APM:2021:4455)', 'ECLI:ES:APM:2021:4455'],
  ]
  for (const [t, d] of rojo) assert.ok(soloRojo(t, d), t)
  const tjue = citasSinRespaldo('La STJUE de 14 de marzo de 2013, asunto C-415/11 (ECLI:ES:TS:2013:164), dice X.', ['ECLI:ES:TS:2013:164'])
  assert.equal(tjue.length, 2)
  assert.ok(tjue.every((c) => !('juntoA' in c)))
})

test('las tablas de lugares y las de sedes dicen lo mismo', async () => {
  // Las tablas no se exportan: se leen del código. Un código que esté en una
  // tabla y no en la otra deja una sede sin comparar (o compara con una que no existe).
  const { readFile } = await import('node:fs/promises')
  const fuente = await readFile(new URL('../src/index.js', import.meta.url), 'utf8')
  const tabla = (nombre) => {
    const m = fuente.match(new RegExp(`const ${nombre} = (\\[[\\s\\S]*?\\n\\])`))
    assert.ok(m, nombre)
    return new Function(`return ${m[1]}`)()
  }
  const cadena = (nombre) => {
    const m = fuente.match(new RegExp(`const ${nombre} =\\s*((?:'[^']*'\\s*\\+?\\s*)+)\\n`))
    assert.ok(m, nombre)
    return new Function(`return ${m[1]}`)().split('|')
  }
  const lista = (x) => (Array.isArray(x) ? x : [x])
  const provincias = tabla('PROVINCIAS')
  const comunidades = tabla('COMUNIDADES')
  const sedesProvincia = new Set(cadena('SEDES_PROVINCIA'))
  const sedesTsj = new Set(cadena('SEDES_TSJ'))
  const apDeTabla = new Set(provincias.flatMap(([ap]) => lista(ap)))
  const tsjDeTabla = new Set([...provincias.flatMap(([, tsj]) => lista(tsj)), ...comunidades.map(([tsj]) => tsj)])
  assert.deepEqual([...apDeTabla].filter((c) => !sedesProvincia.has(c)), [], 'en PROVINCIAS y no en SEDES_PROVINCIA')
  assert.deepEqual([...sedesProvincia].filter((c) => !apDeTabla.has(c)), [], 'en SEDES_PROVINCIA y no en PROVINCIAS')
  assert.deepEqual([...tsjDeTabla].filter((c) => !sedesTsj.has(c)), [], 'en las tablas y no en SEDES_TSJ')
  assert.deepEqual([...sedesTsj].filter((c) => !tsjDeTabla.has(c)), [], 'en SEDES_TSJ y no en las tablas')
  // Un nombre repetido se pisaría en el mapa sin avisar.
  const nombres = (filas) => filas.flatMap((f) => f[f.length - 1].split('|'))
  const deProvincia = nombres(provincias)
  const deComunidad = nombres(comunidades)
  const repetidos = (xs) => xs.filter((x, i) => xs.indexOf(x) !== i)
  assert.deepEqual(repetidos(deProvincia), [], 'nombre repetido en PROVINCIAS')
  assert.deepEqual(repetidos(deComunidad), [], 'nombre repetido en COMUNIDADES')
  assert.deepEqual(deComunidad.filter((n) => deProvincia.includes(n)), [], 'comunidad con nombre de provincia')
  // Los nombres van como se buscan: sin tildes, sin mayúsculas y con espacios simples.
  for (const n of [...deProvincia, ...deComunidad]) assert.match(n, /^[a-z]+(?: [a-z]+)*$/, n)
})

test('las formas nuevas de la ventana siguen siendo lineales', () => {
  const adversos = [
    `SAP ${'de Madrid (Sección 28.ª) '.repeat(4000)}`,
    `STSJ ${'1 '.repeat(50000)}`,
    `STS ${'1234567'.repeat(15000)}`,
    `STS ${'de 2020 '.repeat(12000)}`,
    `STS ${'de 2020/'.repeat(12000)}`,
    `STS ${'de 2021 / '.repeat(12000)}`,
    `STS ${'desde 2019 '.repeat(10000)}`,
    `${'SAN '.repeat(30000)}`,
    `${'La SAP de Madrid (Sección 28.ª) '.repeat(3000)}9/2021`,
    `${'La Audiencia de del Supremo '.repeat(3500)} (ECLI:ES:TS:2020:1)`,
    `${'STS 99/2021 - rec. 5/2019; de 04/05/2021 '.repeat(2500)}ECLI:ES:TS:2021:1234`,
    `SAP${' \n'.repeat(50000)}`,
  ]
  for (const a of adversos) {
    const t0 = performance.now()
    citasSinRespaldo(a, ['ECLI:ES:TS:2020:1'])
    assert.ok(performance.now() - t0 < 1500, `adverso de ${a.length} caracteres tarda demasiado: ${JSON.stringify(a.slice(0, 30))}`)
  }
})

test('una cita seguida de muchos espacios no retrocede en tiempo cuadrático', () => {
  // Con dos tramos de espacios solapados tras la cita, 99 000 espacios tardaban unos 10 s.
  for (const relleno of [' ', '\t', ' )', ') ', ' ,']) {
    for (const cita of ['STS 1/2020', 'ROJ: STS 1/2020', 'la sentencia de 3 de mayo de 2020']) {
      const t = cita + relleno.repeat(Math.ceil(99000 / relleno.length)) + 'texto'
      const t0 = performance.now()
      citasSinRespaldo(t, [])
      const ms = performance.now() - t0
      assert.ok(ms < 500, `${JSON.stringify(cita)} + ${JSON.stringify(relleno)}: ${ms.toFixed(0)} ms`)
    }
  }
})

test('«núm.º» repetido no retrocede en tiempo exponencial y sigue leyéndose', () => {
  // Leído también como «núm.» + «º», 24 repeticiones tardaban unos 4 s en 5000 caracteres.
  for (const marca of ['núm.º ', 'núm.ª ', 'num.º ', 'núm.º']) {
    for (const inicio of ['Tribunal Supremo ', 'sentencia ', 'STS ']) {
      const t = (inicio + marca.repeat(24) + 'xyz; ').repeat(30)
      const t0 = performance.now()
      citasSinRespaldo(t, [])
      const ms = performance.now() - t0
      assert.ok(ms < 500, `${JSON.stringify(inicio + marca)}: ${ms.toFixed(0)} ms`)
    }
  }
  for (const t of [
    'La sentencia núm.º 5/2020 lo dice.',
    'La sentencia del Tribunal Supremo núm. 5/2020 lo dice.',
    'El Tribunal Supremo, en su sentencia núm.º 5/2020, lo dice.',
  ]) {
    assert.equal(citasSinRespaldo(t, []).length, 1, t)
  }
})

test('la detección del texto sigue siendo lineal a 100.000 y 500.000 caracteres', () => {
  const trozos = [
    'La STS 1234/2021 y 99/2020, ',
    'el Tribunal Supremo, Sala 1.ª, en su sentencia n.º 1.234/2021\n',
    'SSTS 1/2020, 2/2020; ',
    '(Roj STS 5/2020 - ECLI:ES:TS:2020:5) ',
    'sentencia\n',
    'n.º n.º n.º 4.ª ',
    '\n \n',
    '1.234.567.890/',
    'ECLI:ES:TS:2021:1234:5:6:7 ',
  ]
  const medir = (n) => {
    let t = ''
    let k = 0
    while (t.length < n) t += trozos[k++ % trozos.length]
    t = t.slice(0, n)
    const t0 = performance.now()
    citasSinRespaldo(t, ['ECLI:ES:TS:2020:5'])
    return performance.now() - t0
  }
  // Adversarios: espacios sin fin tras una abreviatura y tras un salto suelto.
  const adversos = [
    `STS\n${' '.repeat(100000)}`,
    `sentencia ${'n.º '.repeat(25000)}`,
    `${'STS 1/2020 y '.repeat(8000)}`,
    `sentencia${'\n '.repeat(50000)}`,
    `Tribunal Supremo${'\nSala '.repeat(20000)}`,
    `Asunto: ${'Recurso\n'.repeat(12000)}`,
  ]
  for (const a of adversos) {
    const t0 = performance.now()
    citasSinRespaldo(a, [])
    assert.ok(performance.now() - t0 < 1500, `adverso de ${a.length} caracteres tarda demasiado`)
  }
  const corto = medir(100000)
  const largo = medir(500000)
  assert.ok(corto < 1500, `100.000 caracteres: ${corto} ms`)
  assert.ok(largo < 7500, `500.000 caracteres: ${largo} ms`)
})

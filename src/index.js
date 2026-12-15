/**
 * ecli-roj — validación y detección de citas de jurisprudencia española.
 *
 * Dos cosas distintas, que conviene no confundir:
 *
 *  1. **Validar un identificador** que alguien te da: ¿«ECLI:ES:TS:2021:1234» o
 *     «ROJ: STS 1234/2021» tienen forma válida? → `esEcli`, `esRoj`, `parseEcli`.
 *
 *  2. **Detectar en un texto que se está citando una resolución concreta**, aunque
 *     no venga ningún identificador: «el Tribunal Constitucional, en su sentencia
 *     190/2020…». → `detectarCitas`, `citasSinRespaldo`.
 *
 * Lo segundo es lo que hace falta cuando un modelo de lenguaje redacta el texto:
 * un identificador inventado es raro, pero una frase que atribuye una doctrina a
 * una sentencia que no existe es el fallo más común y el más caro. Si la cita no
 * puede respaldarse con un identificador comprobable, no debería publicarse.
 *
 * Sin dependencias. ESM. Solo jurisdicción española.
 *
 * @license MIT
 */

// ─────────────────────────────────────────────────────────────────────────────
// 1. Identificadores
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ECLI — European Case Law Identifier. Formato canónico:
 * `ECLI:<país>:<tribunal>:<año>:<número>`, p. ej. `ECLI:ES:TS:2021:1234`.
 */
export const RE_ECLI = /^ECLI:[A-Z]{2}:[A-Z0-9]+:\d{4}:[A-Z0-9]+$/i

/*
 * Códigos de órgano y de sede. Fuente: «Coordinador nacional del ECLI — España»,
 * Portal Europeo de e-Justicia: el código de órgano del ECLI es la sigla del ROJ
 * («ROJ STSJ CL 782/2011 → ECLI:ES:TSJCL:2011:782»), y los autos añaden «A» al
 * número del ECLI. Madrid y Navarra van como las publica el CENDOJ
 * («Roj: STSJ M 9537/2023 - ECLI:ES:TSJM:2023:9537», «Roj: STSJ NA 352/2024 -
 * ECLI:ES:TSJNA:2024:352»), no como «MAD» y «NAV» de esa tabla.
 */
const ORGANOS_SIN_SEDE = 'TS|AN|TC'
const SEDES_TSJ =
  'AND|AR|AS|BAL|ICAN|CANT|CL|CLM|CAT|CV|EXT|GAL|LR|M|MU|NA|PV|CE|ML'
/** Órganos cuyo número de resolución sin «ROJ:» ni sede es una cita, no un ROJ. */
const ORGANOS_CON_SEDE_O_PREFIJO = ['TS', 'AN', 'TSJ', 'AP']
const ORGANOS_PROVINCIALES = 'AP|JPII|JPI|JI|JSO|JCA|JM|JVM|JP|JVP|JME|JF'
const SEDES_PROVINCIA =
  'VI|AB|A|AL|AV|BA|IB|B|BU|CC|CA|CS|CR|CO|C|CU|GI|GR|GU|SS|H|HU|J|LE|L|LO|LU|M|' +
  'MA|MU|NA|OU|O|P|GC|PO|SA|TF|S|SG|SE|SO|T|TE|TO|V|VA|BI|ZA|Z|CE|ML'
/** Juzgados: su ROJ no se pasa a ECLI; se compara solo como ROJ. */
const ORGANOS_JUZGADO = ORGANOS_PROVINCIALES.split('|').filter((o) => o !== 'AP')

/**
 * Tipo de resolución (S = sentencia, A = auto) + órgano + sede opcional.
 * STC/ATC no son ROJ del CENDOJ, pero su número oficial coincide con el ECLI
 * del Tribunal Constitucional, así que sirven igual de identificador.
 */
const FUENTE_TIPO_SEDE_ROJ =
  `[SA](?:${ORGANOS_SIN_SEDE})` +
  `|[SA]TSJ(?:\\s+(?:${SEDES_TSJ}))?` +
  `|[SA](?:${ORGANOS_PROVINCIALES})(?:\\s+(?:${SEDES_PROVINCIA}))?`

const FUENTE_ROJ = `(?:ROJ:\\s*)?(?:${FUENTE_TIPO_SEDE_ROJ})\\s+\\d+\\/\\d{4}`

/**
 * ROJ — Repertorio Oficial de Jurisprudencia del CENDOJ.
 * Reconoce `ROJ: STS 1234/2021`, la forma sin prefijo y la sede entre el tipo y
 * el número (`SAP M 1234/2020`, `STSJ CAT 1234/2020`). Solo comprueba la
 * forma; `esRoj` comprueba además el año y que un TS, AN, TSJ o AP sin sede
 * lleve «ROJ:» (`STS 1234/2021` a secas es un número de sentencia).
 */
export const RE_ROJ = new RegExp(`^${FUENTE_ROJ}$`, 'i')

/** Primer año admitido en un ROJ. */
const ANIO_MINIMO_ROJ = 1979

/** ¿Es un ECLI con forma válida? */
export function esEcli(id) {
  return RE_ECLI.test(String(id ?? '').trim())
}

/**
 * ¿Es un ROJ con forma válida y un año razonable (1979 al año en curso + 1)?
 * Un TS, AN, TSJ o AP sin sede solo cuenta con el prefijo `ROJ:`: sin él,
 * «STS 1234/2021» es el número de sentencia de una cita en prosa.
 */
export function esRoj(id) {
  return parseRoj(id) !== null
}

/** ¿Es un identificador de jurisprudencia española con forma válida (ECLI o ROJ)? */
export function esIdentificadorValido(id) {
  return esEcli(id) || esRoj(id)
}

/**
 * Normaliza un identificador para poder compararlo: mayúsculas, sin el prefijo
 * `ROJ:` y sin espacios. `«ROJ: STS 1234/2021»` y `«sts 1234/2021»` colapsan al
 * mismo valor.
 */
export function normalizarIdentificador(id) {
  return String(id ?? '')
    .trim()
    .toUpperCase()
    .replace(/^ROJ:/, '')
    .replace(/\s+/g, '')
}

/**
 * Descompone un ECLI en sus partes. Devuelve `null` si no es válido.
 *
 * @returns {{pais: string, tribunal: string, anio: number, numero: string} | null}
 */
export function parseEcli(id) {
  const s = String(id ?? '').trim()
  if (!RE_ECLI.test(s)) return null
  const [, pais, tribunal, anio, numero] = s.split(':')
  return {
    pais: pais.toUpperCase(),
    tribunal: tribunal.toUpperCase(),
    anio: Number(anio),
    numero: numero.toUpperCase(),
  }
}

/**
 * Descompone un ROJ. Devuelve `null` si no es válido (véase `esRoj`).
 * `tribunal` es el tipo de resolución tal como va en el ROJ (`STS`, `SAP`,
 * `STSJ`…) y `sede`, la sigla de la sede (`M`, `CAT`…) o `null` si no la lleva.
 *
 * @returns {{tribunal: string, numero: number, anio: number, sede: string | null} | null}
 */
export function parseRoj(id) {
  const s = String(id ?? '').trim()
  if (!RE_ROJ.test(s)) return null
  const conPrefijo = /^ROJ:/i.test(s)
  const m = s.replace(/^ROJ:\s*/i, '').match(/^([A-Z]+)(?:\s+([A-Z]+))?\s+(\d+)\/(\d{4})$/i)
  if (!m) return null
  const anio = Number(m[4])
  if (anio < ANIO_MINIMO_ROJ || anio > new Date().getFullYear() + 1) return null
  const tribunal = m[1].toUpperCase()
  const sede = m[2] ? m[2].toUpperCase() : null
  if (!conPrefijo && !sede && ORGANOS_CON_SEDE_O_PREFIJO.includes(tribunal.slice(1))) return null
  return { tribunal, numero: Number(m[3]), anio, sede }
}

/**
 * ECLI que corresponde a un ROJ, o `null` si no es derivable: ROJ inválido, un
 * TSJ o una Audiencia Provincial sin sede, o un juzgado (su ROJ se compara solo
 * como ROJ). `STSJ CAT 1234/2020` → `ECLI:ES:TSJCAT:2020:1234`; los autos
 * añaden «A»: `ROJ: AAN 199/2015` → `ECLI:ES:AN:2015:199A`.
 */
export function ecliDesdeRoj(id) {
  const r = parseRoj(id)
  if (!r) return null
  const organo = r.tribunal.slice(1)
  if (ORGANOS_JUZGADO.includes(organo)) return null
  if (!r.sede && !ORGANOS_SIN_SEDE.split('|').includes(organo)) return null
  const sufijo = r.tribunal.startsWith('A') ? 'A' : ''
  return `ECLI:ES:${organo}${r.sede ?? ''}:${r.anio}:${r.numero}${sufijo}`
}

/**
 * Clave con la que dos identificadores de la misma resolución coinciden: el ECLI
 * normalizado (derivado del ROJ cuando se puede) o, si no, el ROJ por partes
 * (tipo, sede, número y año), que no confunde `SJPI B 5/2020` con
 * `SJP IB 5/2020`. `null` si el identificador no tiene forma válida.
 */
export function claveResolucion(id) {
  if (esEcli(id)) return normalizarIdentificador(id)
  const r = parseRoj(id)
  if (!r) return null
  const ecli = ecliDesdeRoj(id)
  if (ecli) return normalizarIdentificador(ecli)
  return `ROJ:${r.tribunal}${r.sede ? ` ${r.sede}` : ''} ${r.numero}/${r.anio}`
}

// Límite final de un identificador: ni alfanumérico, ni «/» ni «-» pegados
// («1234-B» no es el ECLI «1234»); un punto solo si cierra la frase.
const FIN_IDENTIFICADOR = '(?![A-Z0-9/-]|\\.[A-Z0-9])'

const RE_IDENTIFICADOR_EN_TEXTO = new RegExp(
  `(?<![A-Z0-9])(?:ECLI:[A-Z]{2}:[A-Z0-9]+:\\d{4}:[A-Z0-9]+|${FUENTE_ROJ})${FIN_IDENTIFICADOR}`,
  'gi',
)

/**
 * Identificadores ECLI o ROJ completos y con forma válida que aparecen en un
 * texto, en orden. Uno con caracteres pegados (`STS 1234/20212`,
 * `ECLI:ES:TS:2021:1234-B`) no cuenta: no se recorta a su prefijo válido.
 *
 * @returns {string[]}
 */
export function identificadoresEnTexto(texto) {
  return identificadoresConPosicion(String(texto ?? '')).map((i) => i.id)
}

/** Como `identificadoresEnTexto`, con el tramo `[inicio, fin)` de cada uno. */
function identificadoresConPosicion(texto) {
  const fuera = []
  for (const m of texto.matchAll(RE_IDENTIFICADOR_EN_TEXTO)) {
    if (esIdentificadorValido(m[0])) {
      fuera.push({ id: m[0], inicio: m.index, fin: m.index + m[0].length })
    }
  }
  return fuera
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Detección de citas en prosa
// ─────────────────────────────────────────────────────────────────────────────

/** Abreviaturas de resolución que preceden a una cita concreta. */
const TRIBUNALES_ABREV =
  'STS|STSJ|SAP|SJPI|STC|SAN|ATS|AAP|AAN|STSJUE|STJUE|STEDH|ATSJ|SJM|SJS|' +
  'ATC|SJPII|SJI|SJSO|SJCA|SJP|SJVM|SJVP|SJME|SJF|AJPI|AJI|AJSO|AJCA|AJM|AJP'

// Resto del token pegado al número: la cita se queda con todo («STS 1234/20212»
// entero), para que nunca se respalde por un prefijo que sí sería válido.
const COLA_TOKEN = '[A-Z0-9/-]*'

const MESES =
  'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre'

/**
 * Nombres desarrollados y coloquiales de tribunal.
 *
 * Esta rama existe por un fallo real: un detector que solo reconocía las
 * abreviaturas (STS, STC…) dejaba pasar «el Tribunal Constitucional, en su
 * sentencia 190/2020» o «el Constitucional, en sentencia 12/2016». La forma
 * coloquial es justamente la que escribe un modelo de lenguaje cuando redacta
 * en tono divulgativo.
 */
const TRIBUNAL_NOMBRE =
  'tribunal\\s+supremo|tribunal\\s+constitucional|tribunal\\s+superior\\s+de\\s+justicia|' +
  'audiencia\\s+provincial|audiencia\\s+nacional|tribunal\\s+de\\s+justicia\\s+de\\s+la\\s+uni[óo]n|' +
  'tribunal\\s+europeo\\s+de\\s+derechos\\s+humanos|tribunal\\s+general|el\\s+constitucional|el\\s+supremo|' +
  'alto\\s+tribunal|\\bTC\\b|\\bTS\\b|\\bTJUE\\b|\\bTEDH\\b|\\bTSJ\\b|\\bTJCE\\b'

/** Sustantivo que anuncia una resolución concreta. */
const RESOL_NOUN = 'sentencia|auto|resoluci[óo]n|fallo|asunto'

/**
 * Identificador específico: número/año, fecha corta, o fecha larga en castellano.
 * El número va hasta 7 cifras: cabe cualquier número de resolución real y una
 * tira larga de dígitos no hace que la búsqueda se vuelva cuadrática.
 */
const ID_ESPECIFICO =
  `\\d{1,7}\\s*[/-]\\s*\\d{2,4}|\\d{1,2}\\s*[/.-]\\s*\\d{1,2}\\s*[/.-]\\s*\\d{2,4}|` +
  `\\d{1,2}\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}|(?:${MESES})\\s+de\\s+\\d{4}`

const RE_ID_ESPECIFICO = new RegExp(ID_ESPECIFICO, 'i')

/**
 * Ventana de prosa entre el nombre de un tribunal o de una resolución y su
 * identificador. No salta por encima de un ECLI ni de un ROJ: si lo hiciera,
 * «el Tribunal Supremo (ECLI:…) y la sentencia 99/2020» sería una sola cita y
 * la sentencia 99/2020 quedaría respaldada por el ECLI de otra resolución.
 */
const CORTE_IDENTIFICADOR = `(?<![A-Z0-9])(?:ECLI:|ROJ:|(?:${FUENTE_TIPO_SEDE_ROJ})\\s+\\d)`
const ventana = (max) => `(?:(?!${CORTE_IDENTIFICADOR})[^\\n.;]){0,${max}}?`

const FUENTE_CITA = [
  // El ECLI se toma entero, también si está mal escrito («…:1234-B»).
  'ECLI:[A-Z]{2}:[A-Z0-9]+(?:[:./-][A-Z0-9]+)*',
  `ROJ:\\s*[A-Z]{2,5}(?:\\s+[A-Z]{1,4})?\\s+\\d+\\/\\d{4}${COLA_TOKEN}`,
  // Abreviatura + (hasta 25 caracteres de lugar o «núm.») + número/año.
  `\\b(?:${TRIBUNALES_ABREV})\\b[^\\n]{0,25}?\\d+\\/\\d{2,4}${COLA_TOKEN}`,
  // Nombre desarrollado + identificador. Admite solo el año: un tribunal
  // nombrado junto a un año ya es una atribución concreta.
  `(?:${TRIBUNAL_NOMBRE})${ventana(90)}(?:${ID_ESPECIFICO}|de\\s+\\d{4})`,
  // «sentencia … núm. N/AAAA» (el punto de «núm.» no cabe en la ventana genérica).
  `(?:sentencia|auto)\\b${ventana(45)}(?:n[úu]m\\.?|n[ºo]\\.?)\\s*\\d+\\/\\d{2,4}`,
  // Sustantivo de resolución + identificador específico, sin tribunal.
  // Aquí el año suelto NO basta: «la sentencia de divorcio de 2019» es el caso
  // del propio usuario, no una cita de doctrina.
  `(?:${RESOL_NOUN})\\b${ventana(30)}(?:${ID_ESPECIFICO})`,
  `(?:sentencia|auto|tribunal\\s+supremo|audiencia\\s+provincial|${TRIBUNALES_ABREV})\\b${ventana(45)}\\b\\d{1,2}\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}`,
  // Asunto del TJUE, con o sin la «C-».
  'asunto\\s+(?:C[-‑]\\s*)?\\d+\\/\\d+',
  // Repertorios Aranzadi.
  '\\b(?:RJ|JUR|AC|RTC)\\s+\\d{4}\\/\\d+',
].join('|')

/** Expresión que reconoce una referencia a una resolución concreta. */
export const RE_CITA_JURISPRUDENCIA = new RegExp(FUENTE_CITA, 'i')

/** ¿Este texto cita alguna resolución concreta? */
export function citaJurisprudencia(texto) {
  return RE_CITA_JURISPRUDENCIA.test(String(texto ?? ''))
}

/**
 * Devuelve todas las referencias a resoluciones encontradas en el texto.
 *
 * @param {string} texto
 * @returns {Array<{ cita: string, indice: number }>}
 */
export function detectarCitas(texto) {
  return citasConPosicion(String(texto ?? '')).map(({ cita, indice }) => ({ cita, indice }))
}

/** Citas del texto con el tramo `[indice, fin)` que ocupan en él. */
function citasConPosicion(texto) {
  const re = new RegExp(FUENTE_CITA, 'gi')
  const fuera = []
  for (const m of texto.matchAll(re)) {
    fuera.push({ cita: m[0].trim(), indice: m.index, fin: m.index + m[0].length })
  }
  return fuera
}

/**
 * El uso real: devuelve las citas del texto que **no** están respaldadas por
 * ninguno de los identificadores declarados. Una lista no vacía significa que el
 * texto atribuye doctrina a resoluciones que nadie ha comprobado.
 *
 * Una cita está respaldada si contiene al menos un identificador completo y
 * todos los que contiene son **iguales** a alguno declarado, tras normalizar
 * (mayúsculas, espacios, prefijo `ROJ:`) y pasar el ROJ a su ECLI cuando es
 * derivable: «ROJ: STS 1234/2021» respalda a «ECLI:ES:TS:2021:1234», pero
 * «…:1234» no respalda a «…:12345». Los identificadores se buscan en el texto
 * entero y cuentan para la cita que los contiene entero: su límite se comprueba
 * en el texto, así que «ECLI:ES:TS:2021:1234-» seguido de un salto de línea no
 * es el ECLI «…:1234» aunque la cita se corte en el salto. Una cita sin
 * identificador («el Tribunal Constitucional, en su sentencia 190/2020», o
 * «la STS 1234/2021», que es un número de sentencia y no un ROJ) nunca queda
 * respaldada. Tampoco la que, quitados sus identificadores, sigue nombrando un
 * número/año, una fecha, «ECLI:» o «ROJ:»: ese resto puede ser otra
 * resolución. Los declarados con forma inválida se ignoran.
 *
 * @param {string} texto Texto redactado (el cuerpo real, no lo que el modelo diga de sí mismo).
 * @param {string[]} identificadoresDeclarados ECLIs o ROJs que sí se han comprobado.
 * @returns {Array<{ cita: string, indice: number }>} citas sin respaldo
 */
export function citasSinRespaldo(texto, identificadoresDeclarados = []) {
  return analizarCitas(texto, identificadoresDeclarados)
    .filter((c) => !c.respaldada)
    .map(({ cita, indice }) => ({ cita, indice }))
}

/**
 * Cada cita del texto con los identificadores que contiene y si queda
 * respaldada por los declarados. Base de `citasSinRespaldo`.
 *
 * @returns {Array<{ cita: string, indice: number, ids: string[], respaldada: boolean }>}
 */
function analizarCitas(texto, identificadoresDeclarados = []) {
  const s = String(texto ?? '')
  const declarados = new Set(
    identificadoresDeclarados.map(claveResolucion).filter((clave) => clave !== null),
  )
  const ids = identificadoresConPosicion(s)
  let j = 0
  return citasConPosicion(s).map((c) => {
    // Citas e identificadores van en orden y las citas no se solapan.
    while (j < ids.length && ids[j].inicio < c.indice) j++
    const propios = []
    for (let k = j; k < ids.length && ids[k].inicio < c.fin; k++) {
      if (ids[k].fin <= c.fin) propios.push(ids[k])
    }
    let resto = ''
    let desde = c.indice
    for (const i of propios) {
      resto += `${s.slice(desde, i.inicio)} `
      desde = i.fin
    }
    resto += s.slice(desde, c.fin)
    const respaldada =
      propios.length > 0 &&
      propios.every((i) => declarados.has(claveResolucion(i.id))) &&
      !RE_ID_ESPECIFICO.test(resto) &&
      !/ECLI:|ROJ:/i.test(resto)
    return { cita: c.cita, indice: c.indice, ids: propios.map((i) => i.id), respaldada }
  })
}

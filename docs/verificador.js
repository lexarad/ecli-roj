// ═══ INICIO SINCRONIZADO CON src/index.js ═══
/* @ts-self-types="./index.d.ts" */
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

/** Prefijo «ROJ:», también sin los dos puntos («Roj STS 1234/2021», como en el CENDOJ). */
const FUENTE_PREFIJO_ROJ = 'ROJ(?::\\s*|\\s+)'
const RE_PREFIJO_ROJ = new RegExp(`^${FUENTE_PREFIJO_ROJ}`, 'i')

const FUENTE_ROJ = `(?:${FUENTE_PREFIJO_ROJ})?(?:${FUENTE_TIPO_SEDE_ROJ})\\s+\\d+\\/\\d{4}`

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
 * `ROJ:` (con o sin los dos puntos) y sin espacios. `«ROJ: STS 1234/2021»` y
 * `«sts 1234/2021»` colapsan al mismo valor, pero para el respaldo no equivalen:
 * eso lo decide `claveResolucion`, que no admite `STS 1234/2021` sin `ROJ:`.
 */
export function normalizarIdentificador(id) {
  return String(id ?? '')
    .trim()
    .toUpperCase()
    .replace(RE_PREFIJO_ROJ, '')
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
  const conPrefijo = RE_PREFIJO_ROJ.test(s)
  const m = s.replace(RE_PREFIJO_ROJ, '').match(/^([A-Z]+)(?:\s+([A-Z]+))?\s+(\d+)\/(\d{4})$/i)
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
// («1234-B» no es el ECLI «1234»); un punto o dos puntos solo si no siguen
// con otra parte («…:1234:5» no es el ECLI «…:1234»).
const FIN_IDENTIFICADOR = '(?![A-Z0-9/-]|[.:][A-Z0-9])'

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
  'ATC|SJPII|SJI|SJSO|SJCA|SJP|SJVM|SJVP|SJME|SJF|AJPI|AJI|AJSO|AJCA|AJM|AJP|' +
  // Plurales: «las SSTS 99/2020 y 100/2020».
  'SSTS|SSTSJ|SSAP|SSTC|SSAN|AATS|AATC|AAAP|AAAN|AATSJ'

/** Salto de línea suelto (el de un PDF pegado); dos seguidos cortan la cita. */
const SALTO_SIMPLE = '\\n(?![ \\t\\r]*\\n)'

/**
 * Un carácter de prosa dentro de una cita. El punto corta la cita salvo en
 * «núm.», «n.º», «N.ª», «4.ª» o «Sala 1.ª». El salto de línea suelto vale como
 * espacio solo dentro de una cita ya empezada (tras la abreviatura, «sentencia»
 * o «auto»): tras el nombre de un tribunal o un «Asunto:» de encabezado, corta.
 * Las alternativas no se solapan: «núm.º» se lee solo letra a letra, porque si
 * también pudiera leerse como «núm.» + «º», cada repetición duplicaría los
 * caminos y una ventana que falla retrocedería en tiempo exponencial.
 */
const CARACTER_LINEA = '(?:n[úu]m\\.(?![ºª°])|\\.(?=[ºª°])|[^\\n.;])'
const CARACTER_CITA = `(?:${CARACTER_LINEA}|${SALTO_SIMPLE})`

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

/**
 * Sustantivo que anuncia una resolución concreta. «autos» en plural no: «en los
 * autos 123/2020» es el número del procedimiento. Los autos en plural se citan
 * con «AATS» o con el tribunal («los autos del Tribunal Supremo de…»).
 */
const RESOL_SENTENCIA = 'sentencias?|auto'
const RESOL_OTRA = 'resoluci(?:[óo]n|ones)|fallos?|asuntos?'

/** Número de resolución: hasta 7 cifras, o con punto de millar («1.234»). */
const NUMERO = '(?:\\d{1,3}(?:\\.\\d{3}){1,2}|\\d{1,7})'

/**
 * Identificador específico: número/año, fecha corta, o fecha larga en castellano.
 * El número va hasta 7 cifras: cabe cualquier número de resolución real y una
 * tira larga de dígitos no hace que la búsqueda se vuelva cuadrática.
 */
const ID_ESPECIFICO =
  `${NUMERO}\\s*[/-]\\s*\\d{2,4}|\\d{1,2}\\s*[/.-]\\s*\\d{1,2}\\s*[/.-]\\s*\\d{2,4}|` +
  `\\d{1,2}\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}|(?:${MESES})\\s+de\\s+\\d{4}`

const RE_ID_ESPECIFICO = new RegExp(ID_ESPECIFICO, 'i')

/**
 * Ventana de prosa entre el nombre de un tribunal o de una resolución y su
 * identificador. No salta por encima de un ECLI ni de un ROJ: si lo hiciera,
 * «el Tribunal Supremo (ECLI:…) y la sentencia 99/2020» sería una sola cita y
 * la sentencia 99/2020 quedaría respaldada por el ECLI de otra resolución.
 */
const CORTE_IDENTIFICADOR = `(?<![A-Z0-9])(?:ECLI:|ROJ[:\\s]|(?:${FUENTE_TIPO_SEDE_ROJ})\\s+\\d)`
const ventana = (max) => `(?:(?!${CORTE_IDENTIFICADOR})${CARACTER_CITA}){0,${max}}?`
const ventanaDeLinea = (max) => `(?:(?!${CORTE_IDENTIFICADOR})${CARACTER_LINEA}){0,${max}}?`

/**
 * Lo que cabe entre una abreviatura y su número/año: «SAP de Santa Cruz de
 * Tenerife», «STSJ de Andalucía (Sevilla), Sala de lo Social,», «SAP Barcelona,
 * Sección 15.ª, núm.». No cruza «de AAAA» cuando el año cierra la cita («STS de
 * 2020 (rec. 5/2019)», «STS de 2021 / 5, según ROJ: SAN 39/2015», «STS de 12 de
 * mayo de 2020 (rec. 4567/2019)»): la fecha y el año suelto tienen su propia
 * rama. Sí lo cruza cuando las cuatro cifras llevan detrás «/» y al menos dos
 * cifras («STS de 1234/2021», «de 2021/1234»), cuando es «desde 2019» o cuando
 * al año le sigue el número/año de la propia resolución («SSTS (de 2019) 5/2021»,
 * «SSTS de 2019 núm. 5/2019», «SAP de Madrid de 2020 5/2021»; tras el año de una
 * fecha larga, solo sin coma delante, para que «, 99/2020» siga siendo otro
 * elemento de la lista). Sí cruza un ECLI, como antes: «la STS (ECLI:…) 99/2020»
 * es una sola cita y el 99/2020 que queda la deja en rojo. Las cifras se leen
 * enteras (hasta siete) y de una sola forma, para que la ventana no pueda partir
 * una tira de dígitos de varias maneras ni recorrerla una vez por cada paso.
 * Tampoco cruza otra abreviatura: en «la STS confirmó lo que dijo la SAP 5/2019»
 * el número es de la SAP. «SAN» no corta, porque sin distinguir mayúsculas es
 * también «San Sebastián».
 */
const TRAS_BARRA_NUMERO = '(?:\\d{1,3}(?:\\.\\d{3}){1,2}(?!\\d)|\\d{2,4})'
const SIGUE_DOS_CIFRAS_O_MILLAR = '(?:\\d{1,3}\\.\\d{3}(?!\\d)|\\d{2})'
const FIN_DE_ANIO = `(?!\\d|[ \\t]{0,3}\\/[ \\t]{0,3}${SIGUE_DOS_CIFRAS_O_MILLAR})`
const SALA_TRAS_ANIO_PAREN = '\\(\\s*(?:secc?(?:i[óo]n|\\.)|sala)[^()\\n]{1,35}\\)'
const SALA_TRAS_ANIO = `(?:[ \\t,]{0,4}${SALA_TRAS_ANIO_PAREN}|[ \\t]{0,3},\\s*(?:secc?(?:i[óo]n|\\.)|sala)[^,;\\n]{1,35},)`
const COLA_NUMERO_TRAS_ANIO =
  `(?:${SALTO_SIMPLE}[ \\t]{0,6})?(?:(?:n[úu]m(?:ero)?\\.?|n\\.?[ \\t]?[ºoª°]\\.?)\\s{0,4})?[(\\[]?[ \\t]{0,3}${NUMERO}[ \\t]{0,3}\\/[ \\t]{0,3}\\d{2}(?!\\.\\d{3})`
const NUMERO_TRAS_ANIO_SIN_COMA = `(?:[ \\t]{0,3}[)\\]])?(?:[ \\t]{0,4}${SALA_TRAS_ANIO_PAREN})?[ \\t]{0,6}${COLA_NUMERO_TRAS_ANIO}`
const NUMERO_TRAS_ANIO_CON_COMA = `(?:[ \\t]{0,3}[)\\]])?${SALA_TRAS_ANIO}?[ \\t,]{0,6}${COLA_NUMERO_TRAS_ANIO}`
const CORTE_DE_ANIO =
  `\\bde\\s+\\d{4}(?!\\d|[ \\t]{0,3}\\/[ \\t]{0,3}${SIGUE_DOS_CIFRAS_O_MILLAR}|${NUMERO_TRAS_ANIO_SIN_COMA})` +
  `(?:(?<=(?:${MESES})\\s+de\\s+\\d{4})|(?!${NUMERO_TRAS_ANIO_CON_COMA}))`
const ABREV_QUE_CORTA = TRIBUNALES_ABREV.split('|').filter((a) => a !== 'SAN').join('|')
const VENTANA_ABREVIATURA =
  `(?:(?!${CORTE_DE_ANIO}|\\b(?:${ABREV_QUE_CORTA})\\b)(?:[^\\n\\d]|\\d{1,7}(?!\\d)|${SALTO_SIMPLE})){0,60}?`

const FUENTE_CITA = [
  // El ECLI se toma entero, también si está mal escrito («…:1234-B»).
  'ECLI:[A-Z]{2}:[A-Z0-9]+(?:[:./-][A-Z0-9]+)*',
  `${FUENTE_PREFIJO_ROJ}[A-Z]{2,5}(?:\\s+[A-Z]{1,4})?\\s+\\d+\\/\\d{4}${COLA_TOKEN}`,
  // Abreviatura + (lugar, sección, sala o «núm.») + número/año.
  `\\b(?:${TRIBUNALES_ABREV})\\b${VENTANA_ABREVIATURA}\\d+[ \\t]{0,3}\\/[ \\t]{0,3}${TRAS_BARRA_NUMERO}${COLA_TOKEN}`,
  // Nombre desarrollado + identificador. Admite solo el año: un tribunal
  // nombrado junto a un año ya es una atribución concreta.
  `(?:${TRIBUNAL_NOMBRE})${ventanaDeLinea(90)}(?:${ID_ESPECIFICO}|de\\s+\\d{4})`,
  // «sentencia … núm. N/AAAA» (el punto de «núm.» no cabe en la ventana genérica).
  `(?:${RESOL_SENTENCIA})\\b${ventana(45)}(?:n[úu]m\\.?|n\\.?[ºo]\\.?)\\s*${NUMERO}\\/\\d{2,4}`,
  // Sustantivo de resolución + identificador específico, sin tribunal.
  // Aquí el año suelto NO basta: «la sentencia de divorcio de 2019» es el caso
  // del propio usuario, no una cita de doctrina.
  `(?:${RESOL_SENTENCIA})\\b${ventana(30)}(?:${ID_ESPECIFICO})`,
  `(?:${RESOL_OTRA})\\b${ventanaDeLinea(30)}(?:${ID_ESPECIFICO})`,
  `(?:${RESOL_SENTENCIA}|${TRIBUNALES_ABREV})\\b${ventana(45)}\\b\\d{1,2}\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}`,
  // Abreviatura + año: «la STS de 2020 (rec. 5/2019)», «la STS de 2021 / 5».
  // La ventana de la abreviatura no cruza ese año; esto lo recoge (y el «/ N» de
  // una sola cifra que la rama de número/año no cierra).
  `\\b(?:${TRIBUNALES_ABREV})\\b${ventanaDeLinea(60)}\\bde\\s+\\d{4}${FIN_DE_ANIO}(?:[ \\t]{0,3}\\/[ \\t]{0,3}\\d(?!\\d|\\.)${COLA_TOKEN})?`,
  `(?:tribunal\\s+supremo|audiencia\\s+provincial)\\b${ventanaDeLinea(45)}\\b\\d{1,2}\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}`,
  // Asunto del TJUE, con o sin la «C-».
  'asunto\\s+(?:C[-\u2010\u2011]\\s*)?\\d+\\/\\d+',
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

/**
 * Siguiente elemento de una lista de citas: «…, 99/2020», «… y 99/2020»,
 * «…; núm. 99/2020». Solo se busca justo detrás de una cita. Cada espacio
 * tiene un solo tramo que lo puede consumir: con dos que se solapan, una
 * cita seguida de muchos espacios retrocede en tiempo cuadrático.
 */
const NUMERO_UNA_CIFRA_O_MILLAR = `${NUMERO}[ \\t]{0,3}\\/[ \\t]{0,3}(?:\\d(?:\\.\\d{3}){1,2}|\\d)(?!\\d)`
const INCISO_RECURSO_LISTA =
  '(?:[ \\t]{0,3}(?:,[ \\t]{0,3})?(?:(?:n[úu]m\\.|n\\.?[ºo]\\.?)\\s{0,3})?' +
  `(?:\\(?[ \\t]*rec(?:urso)?\\.?[^\\d()\\n,;]{0,30}?\\d{1,7}[ \\t]*\\/[ \\t]*\\d{2,4}[ \\t]*\\)?|${NUMERO_UNA_CIFRA_O_MILLAR})` +
  '|[ \\t]{0,3}(?:,[ \\t]{0,3})?(?:n[úu]m\\.|n\\.?[ºo]\\.?)\\s{0,3})'
const RE_SIGUIENTE_EN_LISTA = new RegExp(
  `(?:[ \\t]*[)\\]])*${INCISO_RECURSO_LISTA}?(?:[ \\t]*[,;]\\s*|\\s+[ye]\\s+)(?:(?:la|las|el|los)\\s+)?` +
    // «(?![0-9/])»: «, 12/05/2020» es una fecha, no el elemento «12/05».
    `(?:n[úu]m\\.\\s*|n\\.?[ºo]\\.?\\s*)?(${NUMERO}\\s*\\/\\s*\\d{2,4})(?![0-9/])`,
  'iy',
)

/** Citas del texto con el tramo `[indice, fin)` que ocupan en él. */
function citasConPosicion(texto) {
  const re = new RegExp(FUENTE_CITA, 'gi')
  const fuera = []
  let hasta = 0
  for (const m of texto.matchAll(re)) {
    if (m.index < hasta) continue
    fuera.push({ cita: m[0].trim(), indice: m.index, fin: m.index + m[0].length })
    hasta = m.index + m[0].length
    // «las STS 1234/2021 y 99/2020»: cada número/año que sigue en la lista es
    // otra resolución y se marca aparte.
    RE_SIGUIENTE_EN_LISTA.lastIndex = hasta
    let s
    while ((s = RE_SIGUIENTE_EN_LISTA.exec(texto)) !== null) {
      hasta = s.index + s[0].length
      const inicio = hasta - s[1].length
      fuera.push({ cita: texto.slice(inicio, hasta).trim(), indice: inicio, fin: hasta, enLista: true })
      RE_SIGUIENTE_EN_LISTA.lastIndex = hasta
    }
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
 * Una cita en prosa que lleva justo detrás, tras coma o entre paréntesis, un
 * identificador declarado sigue en la lista, con `juntoA` (ese identificador):
 * no está respaldada, pero probablemente es la misma resolución y basta con
 * comprobar que lo es. Las demás no llevan `juntoA`.
 *
 * @param {string} texto Texto redactado (el cuerpo real, no lo que el modelo diga de sí mismo).
 * @param {string[]} identificadoresDeclarados ECLIs o ROJs que sí se han comprobado.
 * @returns {Array<{ cita: string, indice: number, juntoA?: string }>} citas sin respaldo
 */
export function citasSinRespaldo(texto, identificadoresDeclarados = []) {
  return analizarCitas(texto, identificadoresDeclarados)
    .filter((c) => !c.respaldada)
    .map(({ cita, indice, juntoA }) => (juntoA ? { cita, indice, juntoA } : { cita, indice }))
}

/**
 * Hueco entre una cita en prosa y el identificador que la sigue para contar
 * como «junto a»: espacios, coma, punto y coma, guion o raya; hasta tres de
 * estos: una fecha («de 12 de mayo [de 2020]», «de 04/05/2021»), el órgano en
 * palabras («del Supremo»), el asunto del TJUE o el número de recurso; y un
 * paréntesis o corchete de apertura. Se mira sobre un tramo corto, nunca sobre
 * el texto. Lo que no esté en esta lista deja la cita en rojo.
 */
const SEPARADOR_HUECO = '[\\s,;\\u2013\\u2014-]*'
const FECHA_HUECO =
  `de\\s+(?:fecha\\s+)?(?:\\d{1,2}\\s+de\\s+(?:${MESES})(?:\\s+de\\s+\\d{4})?|\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2}))`
// «del Supremo», «del Tribunal Constitucional»: solo palabras. Las siglas no,
// porque el hueco se lee sin distinguir mayúsculas y ellas solo cuentan en mayúsculas.
const ORGANO_HUECO =
  '(?:d?el|de\\s+la)\\s+(?:tribunal\\s+supremo|supremo|tribunal\\s+constitucional|constitucional|audiencia\\s+nacional)'
const ASUNTO_HUECO = 'asunto\\s+(?:[CTF]\\s*[-\\u2010\\u2011]\\s*)?\\d{1,4}\\s*\\/\\s*\\d{2,4}'
// El número de recurso no es el de la resolución: se admite y se quita antes de
// comparar años y números.
const RECURSO_HUECO = `\\(?\\s*rec(?:urso)?\\.?[^\\d()\\n]{0,30}?\\d{1,7}\\s*\\/\\s*\\d{2,4}\\s*\\)?`
const RE_RECURSO_HUECO = new RegExp(RECURSO_HUECO, 'gi')
const RE_HUECO_JUNTO = new RegExp(
  `^${SEPARADOR_HUECO}(?:(?:${FECHA_HUECO}|${ORGANO_HUECO}|${ASUNTO_HUECO}|${RECURSO_HUECO})${SEPARADOR_HUECO}){0,3}[(\\[]?\\s*$`,
  'i',
)
const RE_ASUNTO_SUELTO = /^asunto\b/i
const RE_SOLO_COMA = /^[\s,]*$/
const MAX_HUECO_JUNTO = 80
const RE_MARCA_IDENTIFICADOR = /ECLI:|ROJ[:\s]/i
const RE_MARCA_DELANTE = /(?:ECLI:|ROJ(?::\s*|\s+))$/i

/**
 * Cada cita del texto con los identificadores que contiene y si queda
 * respaldada por los declarados. Base de `citasSinRespaldo`.
 *
 * Una cita sin identificador propio que lleva justo detrás, pegado, tras coma
 * o entre paréntesis, una cita respaldada («STS 123/2020, de 12 de mayo
 * (ECLI:…)») sigue sin respaldo, pero lleva `juntoA` con ese identificador:
 * es probable que sea la misma resolución y hay que comprobarlo. Nunca cuenta
 * como respaldada: el número de sentencia y el del ECLI no tienen por qué
 * coincidir, y el texto puede pegar el ECLI de otra.
 *
 * @returns {Array<{ cita: string, indice: number, ids: string[], respaldada: boolean, juntoA?: string }>}
 */
function analizarCitas(texto, identificadoresDeclarados = []) {
  const s = String(texto ?? '')
  const citas = analizarCitasSueltas(s, identificadoresDeclarados)
  for (let k = 0; k + 1 < citas.length; k++) {
    const c = citas[k]
    let siguiente = citas[k + 1]
    // «STJUE de 14 de marzo de 2013, asunto C-415/11 (ECLI:…)»: el asunto es
    // de la misma resolución y el identificador va detrás de él.
    if (
      k + 2 < citas.length &&
      !siguiente.respaldada &&
      siguiente.ids.length === 0 &&
      RE_ASUNTO_SUELTO.test(siguiente.cita) &&
      RE_SOLO_COMA.test(s.slice(c.fin, siguiente.indice))
    ) {
      siguiente = citas[k + 2]
    }
    // Un «ECLI:…» o «ROJ …» mal formado no es prosa: sigue siendo un
    // identificador inválido, no una cita pendiente de asociar. El prefijo
    // puede quedar fuera de la cita («ROJ: STS 12/20» se detecta como «STS 12/20»).
    const marcado =
      RE_MARCA_IDENTIFICADOR.test(c.cita) ||
      RE_MARCA_DELANTE.test(s.slice(Math.max(0, c.indice - 12), c.indice))
    // «SJPI 9/2021» es la cita de un juzgado y también la forma de su ROJ sin
    // prefijo ni sede: si nadie lo ha declarado, se lee como prosa.
    // Tras una lista, el identificador puede ser de cualquiera de sus elementos.
    if (c.respaldada || !c.prosa || !siguiente.respaldada || marcado || c.enLista) continue
    const huecoEntero = s.slice(c.fin, siguiente.indice)
    if (
      huecoEntero.length > MAX_HUECO_JUNTO ||
      !RE_HUECO_JUNTO.test(huecoEntero) ||
      RE_DOBLE_SALTO.test(huecoEntero)
    ) {
      continue
    }
    const hueco = huecoEntero.replace(RE_RECURSO_HUECO, ' ')
    // El ámbar no tapa una contradicción comprobable: el año de la cita (y de
    // la fecha del hueco) tiene que ser el del identificador, y el órgano, su
    // sede y el tipo que nombre la cita, los suyos. Sin año, rojo.
    const id = datosDeIdentificador(siguiente.ids[0])
    const anios = aniosNombrados(c.cita + hueco)
    const delante = s.slice(Math.max(0, c.indice - MAX_DELANTE), c.indice)
    if (
      id !== null &&
      anios.length > 0 &&
      anios.every((a) => anioCompatible(a, id)) &&
      organosNombrados(`${c.cita} ${hueco}`, delante).every((o) => nombradoCompatible(o, id)) &&
      tiposNombrados(c.cita).every((t) => id.tipo === null || t === id.tipo)
    ) {
      c.juntoA = siguiente.ids[0]
      c.hueco = hueco
    }
  }
  // Un mismo identificador no puede ser de dos resoluciones con número distinto, ni
  // con fecha distinta: una de las dos lo lleva pegado por error, y no se sabe
  // cuál. Un número y una fecha no se contradicen: la misma resolución tiene los dos.
  // La fecha puede ir en el hueco: «STS 1/2021, de 3 de mayo de 2021 (ECLI:…)».
  const porIdentificador = new Map()
  for (const c of citas) {
    if (!c.juntoA) continue
    const clave = claveResolucion(c.juntoA)
    if (!porIdentificador.has(clave)) porIdentificador.set(clave, [])
    porIdentificador.get(clave).push(c)
  }
  for (const grupo of porIdentificador.values()) {
    const referencias = grupo.map((c) => referenciaDeCita(`${c.cita} ${c.hueco}`))
    const numeros = new Set(referencias.map((r) => r.numero).filter((v) => v !== null))
    const dias = new Set(referencias.flatMap((r) => r.dias))
    if (numeros.size > 1 || dias.size > 1) {
      for (const c of grupo) delete c.juntoA
    }
  }
  return citas.map(({ fin, enLista, hueco, prosa, ...c }) => c)
}

const RE_DOBLE_SALTO = /\n[ \t\r]*\n/
const RE_FECHA_CORTA = /\b\d{1,2}[/.-]\d{1,2}[/.-](\d{4}|\d{2})(?!\d)/g
const RE_ANIO_FECHA_LARGA = new RegExp(`(?:${MESES})\\s+(?:del?\\s+)?(\\d{4})(?!\\d)`, 'gi')
const RE_NUMERO_ANIO = new RegExp(`${NUMERO}\\s*[/-]\\s*(\\d{4}|\\d{2})(?!\\d|\\.\\d{3}(?!\\d))`, 'g')

// Guion normal, guion (U+2010) y guion duro (U+2011), que es el que pega un PDF.
const RE_ASUNTO_ANIO = /\b[CTF]\s*[-\u2010\u2011]\s*\d{1,4}\s*\/\s*(\d{4}|\d{2})(?!\d)/gi
const RE_ASUNTO_ORGANO = /\b([CTF])\s*[-\u2010\u2011]\s*\d{1,4}\s*\/\s*\d{2,4}(?!\d)/gi

/**
 * Años que nombra un tramo corto: asunto del TJUE, fecha corta, fecha larga y
 * número/año. El de un asunto es el de su entrada, no el de la resolución.
 */
function aniosNombrados(tramo) {
  const anios = []
  const tomar = (asunto) => (_, a) => {
    anios.push({ texto: a, asunto })
    return ' '
  }
  tramo
    .replace(RE_ASUNTO_ANIO, tomar(true))
    .replace(RE_FECHA_CORTA, tomar(false))
    .replace(RE_ANIO_FECHA_LARGA, tomar(false))
    .replace(RE_NUMERO_ANIO, tomar(false))
  return anios
}

/**
 * Un asunto del TJUE no puede entrar después de su resolución; lo demás, mismo
 * año. La excepción del asunto vale solo frente a un ECLI de la UE.
 */
function anioCompatible({ texto, asunto }, { anio, ue }) {
  if (!asunto || !ue) return texto.length === 2 ? Number(texto) === anio % 100 : Number(texto) === anio
  if (texto.length === 4) return Number(texto) <= anio
  // «C-415/11»: el siglo del ECLI, o el anterior si cruza el cambio de siglo
  // («C-450/99» resuelto en 2001); nunca un siglo entero de diferencia.
  const entrada = anio - (anio % 100) + Number(texto)
  return entrada <= anio || anio - (entrada - 100) <= 20
}

/**
 * Año, órgano y tipo de un identificador. `codigo` es el código de órgano del
 * ECLI español con su sede (`TS`, `TSJCAT`, `APM`), el de un ROJ pasado a esa
 * forma, o `PAÍS:ÓRGANO` fuera de España (`EU:C`, `CE:ECHR`). `tipo` es `A`
 * (auto: ECLI español acabado en «A» o ROJ de auto), `S` o `null` si el
 * identificador no lo dice (un ECLI de la UE).
 */
function datosDeIdentificador(id) {
  const e = parseEcli(id)
  if (e) {
    const es = e.pais === 'ES'
    return {
      anio: e.anio,
      ue: e.pais === 'EU',
      codigo: es ? e.tribunal : `${e.pais}:${e.tribunal}`,
      tipo: es ? (e.numero.endsWith('A') ? 'A' : 'S') : null,
    }
  }
  const r = parseRoj(id)
  if (!r) return null
  // El ROJ separa órgano y sede: «SJPI B» es un juzgado de primera instancia de
  // Barcelona, no uno de paz de Baleares (`JP` + `IB`), aunque juntos se escriban igual.
  const organo = r.tribunal.slice(1)
  const sede = r.sede ?? ''
  return { anio: r.anio, ue: false, codigo: organo + sede, organo, sede, tipo: r.tribunal[0] }
}

const ORGANOS_ABREVIATURA = ['TS', 'AN', 'TC', 'TSJ', ...ORGANOS_PROVINCIALES.split('|'), 'JS']
// Mayúsculas exactas dentro de la cita: «San Sebastián» no es una SAN. La
// abreviatura con la que empieza la cita se detectó sin distinguir mayúsculas
// («la sts 99/2021») y se lee igual.
const RE_ABREVIATURA_EN_CITA = new RegExp(`\\b(?:${TRIBUNALES_ABREV})\\b`, 'g')
const RE_ABREVIATURA_INICIAL = new RegExp(`^(?:${TRIBUNALES_ABREV})\\b`, 'i')

/** Órgano y tipo de una abreviatura: «STS» → TS/S, «AATS» → TS/A, «AAP» → AP/A. */
function organoDeAbreviatura(abreviatura) {
  if (abreviatura === 'STJUE' || abreviatura === 'STSJUE') return { organo: 'EU:C', tipo: 'S' }
  if (abreviatura === 'STEDH') return { organo: 'CE:ECHR', tipo: 'S' }
  const tipo = abreviatura[0]
  let organo = abreviatura.slice(1)
  // Plural: «SSTS», «AAAP» repiten la letra del tipo.
  if (!ORGANOS_ABREVIATURA.includes(organo) && organo[0] === tipo) organo = organo.slice(1)
  // «SJS» es la forma corriente del juzgado de lo social, que el CENDOJ escribe «SJSO».
  if (organo === 'JS') organo = 'JSO'
  return { organo, tipo }
}

/**
 * Nombres de órgano en prosa; las siglas, solo en mayúsculas (salvo si abren la
 * cita: `RE_SIGLA_INICIAL`). «El alto tribunal» es el Supremo, el Constitucional
 * o un tribunal europeo según quién escriba: descarta la AN, un TSJ, una AP o un
 * juzgado, no elige entre aquellos.
 */
const ALTO_TRIBUNAL = ['TS', 'TC', 'EU:C', 'CE:ECHR']
const ORGANOS_POR_NOMBRE = [
  // «el Supremo», «del Supremo», «al Supremo»: el artículo, también contraído.
  [/tribunal\s+supremo|\b(?:d?el|al)\s+supremo\b/gi, ['TS']],
  // Las siglas, como palabra entera también junto a letras con tilde: «DEBÍAN» no es la AN.
  [/(?<!\p{L})TS(?!\p{L})/gu, ['TS']],
  [/tribunal\s+constitucional|\b(?:d?el|al)\s+constitucional\b/gi, ['TC']],
  [/(?<!\p{L})sentencias?\s+constitucional(?:es)?(?!\p{L})/giu, ['TC']],
  [/(?<!\p{L})TC(?!\p{L})/gu, ['TC']],
  [/tribunal\s+superior\s+de\s+justicia/gi, ['TSJ']],
  [/(?<!\p{L})TSJ(?!\p{L})/gu, ['TSJ']],
  [/audiencia\s+provincial/gi, ['AP']],
  [/(?<!\p{L})AP(?!\p{L})/gu, ['AP']],
  [/audiencia\s+nacional/gi, ['AN']],
  [/(?<!\p{L})AN(?!\p{L})/gu, ['AN']],
  // «El Tribunal de Justicia», a secas, es el de la Unión; el de un TSJ lleva «Superior».
  [/tribunal\s+de\s+justicia(?!\p{L})/giu, ['EU:C']],
  [/(?<!\p{L})(?:TJUE|TJCE)(?!\p{L})/gu, ['EU:C']],
  [/tribunal\s+general/gi, ['EU:T']],
  [/tribunal\s+europeo\s+de\s+derechos\s+humanos/gi, ['CE:ECHR']],
  [/(?<!\p{L})TEDH(?!\p{L})/gu, ['CE:ECHR']],
  [/\balto\s+tribunal\b/gi, ALTO_TRIBUNAL],
]
/**
 * «Audiencia» a secas cuenta como Audiencia Provincial solo si la sigue un lugar
 * de la tabla («la Audiencia de Barcelona»): «la audiencia de 3 de mayo» es una vista.
 */
const RE_AUDIENCIA_SUELTA = /(?<!\p{L})audiencia(?!\s+(?:provincial|nacional)(?!\p{L}))(?!\p{L})/giu
const SIGLAS = { TS: ['TS'], TC: ['TC'], TSJ: ['TSJ'], TJUE: ['EU:C'], TJCE: ['EU:C'], TEDH: ['CE:ECHR'] }
const RE_SIGLA_INICIAL = /^(?:TSJ|TS|TC|TJUE|TJCE|TEDH)\b/i
/**
 * Órgano justo delante de la cita, que empieza en «sentencia» o «auto»: «la AN,
 * en sentencia 9/2021», «la AP de Madrid, en su sentencia 5/2020», «la Audiencia
 * de Barcelona, en sentencia 120/2021». Grupos: 1, la sigla; 2, «Audiencia
 * Nacional»; 3, «Audiencia Provincial»; 4, «Audiencia» a secas; 5, el lugar. Se
 * mira en un tramo corto (`MAX_DELANTE`), nunca en el texto.
 */
const RE_ORGANO_DELANTE =
  /(?:(?<!\p{L})(AN|AP)|([Aa]udiencia\s+[Nn]acional)|([Aa]udiencia\s+[Pp]rovincial)|([Aa]udiencia))(?!\p{L})([^\n\d,;.()]{0,30}),?\s+en\s+(?:su\s+)?$/u
const MAX_DELANTE = 45

/*
 * Lugares que nombran la sede de una AP (y de un juzgado) o de un TSJ. Los
 * códigos son los de `SEDES_PROVINCIA` y `SEDES_TSJ`, de la tabla oficial del
 * coordinador ECLI. Cada provincia lleva su código de AP, su TSJ y sus nombres
 * sin tildes ni mayúsculas (los cooficiales, los antiguos y la capital si la AP
 * se nombra también por ella). La sección de la AP de Cádiz en Ceuta y la de
 * Málaga en Melilla publican como `SAP CE` y `SAP ML`; los asuntos de Ceuta y
 * Melilla en el TSJ salen como `STSJ AND` (TSJ de Andalucía, Ceuta y Melilla).
 */
const PROVINCIAS = [
  ['VI', 'PV', 'alava|araba|araba alava|alava araba|vitoria|gasteiz|vitoria gasteiz'],
  ['AB', 'CLM', 'albacete'],
  ['A', 'CV', 'alicante|alacant'],
  ['AL', 'AND', 'almeria'],
  ['AV', 'CL', 'avila'],
  ['BA', 'EXT', 'badajoz'],
  ['IB', 'BAL', 'illes balears|islas baleares|baleares|balears|palma|palma de mallorca'],
  ['B', 'CAT', 'barcelona'],
  ['BU', 'CL', 'burgos'],
  ['CC', 'EXT', 'caceres'],
  [['CA', 'CE'], 'AND', 'cadiz'],
  ['CS', 'CV', 'castellon|castello|castellon de la plana|castello de la plana'],
  ['CR', 'CLM', 'ciudad real'],
  ['CO', 'AND', 'cordoba'],
  ['C', 'GAL', 'a coruna|la coruna|coruna'],
  ['CU', 'CLM', 'cuenca'],
  ['GI', 'CAT', 'girona|gerona'],
  ['GR', 'AND', 'granada'],
  ['GU', 'CLM', 'guadalajara'],
  ['SS', 'PV', 'gipuzkoa|guipuzcoa|san sebastian|donostia|donostia san sebastian'],
  ['H', 'AND', 'huelva'],
  ['HU', 'AR', 'huesca'],
  ['J', 'AND', 'jaen'],
  ['LE', 'CL', 'leon'],
  ['L', 'CAT', 'lleida|lerida'],
  ['LO', 'LR', 'la rioja|rioja|logrono'],
  ['LU', 'GAL', 'lugo'],
  ['M', 'M', 'madrid|comunidad de madrid'],
  [['MA', 'ML'], 'AND', 'malaga'],
  ['MU', 'MU', 'murcia|region de murcia'],
  ['NA', 'NA', 'navarra|nafarroa|comunidad foral de navarra|pamplona|iruna|iruna pamplona'],
  ['OU', 'GAL', 'ourense|orense'],
  ['O', 'AS', 'asturias|principado de asturias|oviedo'],
  ['P', 'CL', 'palencia'],
  ['GC', 'ICAN', 'las palmas|las palmas de gran canaria|gran canaria'],
  ['PO', 'GAL', 'pontevedra'],
  ['SA', 'CL', 'salamanca'],
  ['TF', 'ICAN', 'santa cruz de tenerife|tenerife'],
  ['S', 'CANT', 'cantabria|santander'],
  ['SG', 'CL', 'segovia'],
  ['SE', 'AND', 'sevilla'],
  ['SO', 'CL', 'soria'],
  ['T', 'CAT', 'tarragona'],
  ['TE', 'AR', 'teruel'],
  ['TO', 'CLM', 'toledo'],
  ['V', 'CV', 'valencia'],
  ['VA', 'CL', 'valladolid'],
  ['BI', 'PV', 'bizkaia|vizcaya|bilbao'],
  ['ZA', 'CL', 'zamora'],
  ['Z', 'AR', 'zaragoza'],
  ['CE', ['AND', 'CE'], 'ceuta'],
  ['ML', ['AND', 'ML'], 'melilla'],
]
/** Comunidades que no son también el nombre de una provincia. */
const COMUNIDADES = [
  ['AND', 'andalucia'],
  ['AR', 'aragon'],
  ['ICAN', 'canarias|islas canarias'],
  ['CL', 'castilla y leon|castilla leon'],
  ['CLM', 'castilla la mancha'],
  ['CAT', 'cataluna|catalunya'],
  ['CV', 'comunidad valenciana|comunitat valenciana'],
  ['EXT', 'extremadura'],
  ['GAL', 'galicia'],
  ['PV', 'pais vasco|euskadi'],
]
const comoLista = (x) => (Array.isArray(x) ? x : [x])
const LUGARES_PROVINCIA = new Map()
const LUGARES_TSJ = new Map()
for (const [ap, tsj, nombres] of PROVINCIAS) {
  for (const n of nombres.split('|')) {
    LUGARES_PROVINCIA.set(n, comoLista(ap))
    LUGARES_TSJ.set(n, comoLista(tsj))
  }
}
for (const [tsj, nombres] of COMUNIDADES) for (const n of nombres.split('|')) LUGARES_TSJ.set(n, [tsj])
const MAX_PALABRAS_LUGAR = 5
// Tras el órgano: «de Madrid», «Madrid», «de Andalucía (Sevilla)»; corta en la
// primera cifra, coma o punto.
const MAX_TRAS_ORGANO = 50
const RE_FIN_LUGAR = /[\d,;.\n]/
/*
 * Sección, sala o número de juzgado entre el órgano y su lugar: «(Sección 15.ª)
 * de Barcelona», «, Sala de lo Social, de Sevilla», «n.º 3 de Madrid». Se quitan
 * antes de buscar el lugar, que si no quedaría tras la cifra o la coma. Sin
 * paréntesis ni comas solo se quitan las formas con número: «Sala de lo Social
 * de Sevilla» no se sabe dónde acaba. Un número de juzgado seguido de «/» es el
 * de la resolución («núm. 120/2021»).
 */
const DESIGNACION_CON_NUMERO =
  '(?:secc?(?:i[óo]n|\\.)|sala)\\s*\\d{1,3}(?!\\d)(?:\\s*\\.?\\s*[ªº°])?|' +
  '(?:n\\.?\\s*[ºo°]\\.?|n[úu]m(?:ero)?\\.?)\\s*\\d{1,3}(?!\\d)(?!\\s*\\/)'
const DESIGNACION = `${DESIGNACION_CON_NUMERO}|sala\\s+de\\s+lo\\s+[\\p{L}-]+(?:\\s+[\\p{L}-]+){0,2}?`
const RE_DESIGNACION_INICIAL = new RegExp(
  `^(?:\\s*(?:\\(\\s*(?:${DESIGNACION})\\s*\\)|,\\s*(?:${DESIGNACION})\\s*,|(?:${DESIGNACION_CON_NUMERO})(?![\\p{L}\\d]))){1,2}`,
  'iu',
)

/**
 * Sedes que nombra el tramo que sigue a un órgano con sede: una lista de
 * conjuntos de códigos, uno por lugar reconocido. Busca en una tabla, palabra a
 * palabra y por el nombre más largo, sobre un tramo de `MAX_TRAS_ORGANO`
 * caracteres: el coste no depende del número de lugares.
 */
function sedesTras(tramo, organo) {
  const lugares = organo === 'TSJ' ? LUGARES_TSJ : ORGANOS_PROVINCIALES.split('|').includes(organo) ? LUGARES_PROVINCIA : null
  if (!lugares) return []
  let t = tramo.slice(0, 2 * MAX_TRAS_ORGANO).replace(RE_DESIGNACION_INICIAL, ' ').slice(0, MAX_TRAS_ORGANO)
  const corte = t.search(RE_FIN_LUGAR)
  if (corte >= 0) t = t.slice(0, corte)
  const palabras = t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
  const sedes = []
  for (let i = 0; i < palabras.length; i++) {
    for (let n = Math.min(MAX_PALABRAS_LUGAR, palabras.length - i); n > 0; n--) {
      const codigos = lugares.get(palabras.slice(i, i + n).join(' '))
      if (codigos) {
        sedes.push(codigos)
        i += n - 1
        break
      }
    }
  }
  return sedes
}

/**
 * Órganos que nombra una cita (abreviatura, nombre, sigla o asunto del TJUE) y
 * la sigla justo delante de ella. Cada uno con los códigos que admite y las
 * sedes que nombra detrás.
 */
function organosNombrados(cita, delante = '') {
  const nombrados = []
  const anotar = (opciones, tras) => nombrados.push({ opciones, sedes: sedesTras(tras, opciones[0]) })
  const inicial = cita.match(RE_ABREVIATURA_INICIAL)
  if (inicial) anotar([organoDeAbreviatura(inicial[0].toUpperCase()).organo], cita.slice(inicial[0].length))
  for (const m of cita.matchAll(RE_ABREVIATURA_EN_CITA)) {
    anotar([organoDeAbreviatura(m[0]).organo], cita.slice(m.index + m[0].length))
  }
  const sigla = cita.match(RE_SIGLA_INICIAL)
  if (sigla) anotar(SIGLAS[sigla[0].toUpperCase()], cita.slice(sigla[0].length))
  for (const [re, opciones] of ORGANOS_POR_NOMBRE) {
    for (const m of cita.matchAll(re)) anotar(opciones, cita.slice(m.index + m[0].length))
  }
  for (const m of cita.matchAll(RE_AUDIENCIA_SUELTA)) {
    const sedes = sedesTras(cita.slice(m.index + m[0].length), 'AP')
    if (sedes.length > 0) nombrados.push({ opciones: ['AP'], sedes })
  }
  for (const m of cita.matchAll(RE_ASUNTO_ORGANO)) anotar([`EU:${m[1].toUpperCase()}`], '')
  const previo = delante.match(RE_ORGANO_DELANTE)
  if (previo) {
    const [, sigla, nacional, provincial, , lugar] = previo
    if (sigla) anotar([sigla], lugar)
    else if (nacional) anotar(['AN'], lugar)
    else if (provincial) anotar(['AP'], lugar)
    else {
      // «La Audiencia, en sentencia…»: con lugar es la provincial; sin él, cualquiera de las dos.
      const sedes = sedesTras(lugar, 'AP')
      nombrados.push({ opciones: sedes.length > 0 ? ['AP'] : ['AP', 'AN'], sedes })
    }
  }
  return nombrados
}

/** Tipos que nombra una cita: `A` (auto) o `S` (sentencia). */
function tiposNombrados(cita) {
  const tipos = new Set()
  const inicial = cita.match(RE_ABREVIATURA_INICIAL)
  if (inicial) tipos.add(organoDeAbreviatura(inicial[0].toUpperCase()).tipo)
  for (const m of cita.matchAll(RE_ABREVIATURA_EN_CITA)) tipos.add(organoDeAbreviatura(m[0]).tipo)
  // «autos» en plural es el procedimiento («dictada en autos 123/2021»), como en RESOL_SENTENCIA.
  if (/\bauto\b/i.test(cita)) tipos.add('A')
  if (/\bsentencias?\b/i.test(cita)) tipos.add('S')
  return [...tipos]
}

/**
 * ¿El órgano de la cita es el del identificador? TS, AN y TC, exactos; un TSJ,
 * una AP o un juzgado, con su sede o sin ella; fuera de España, exacto.
 */
function organoCompatible(organo, codigo) {
  if (organo.includes(':') || ORGANOS_SIN_SEDE.split('|').includes(organo)) return codigo === organo
  if (!codigo.startsWith(organo)) return false
  const sede = codigo.slice(organo.length)
  return sede === '' || (organo === 'TSJ' ? SEDES_TSJ : SEDES_PROVINCIA).split('|').includes(sede)
}

/**
 * ¿Lo que nombra la cita cabe en el identificador? Alguno de los órganos que
 * admite, y cada sede que nombra, la del identificador. Sin sede en el
 * identificador, o sin lugar reconocido en la cita, no hay nada que comparar.
 * Si el identificador es un ROJ, el órgano tiene que ser exactamente el suyo:
 * su código junto no distingue `JPI` + `B` de `JP` + `IB`.
 */
function nombradoCompatible({ opciones, sedes }, { codigo, organo: organoDelRoj }) {
  return opciones.some((organo) => {
    if (organoDelRoj !== undefined && organo !== organoDelRoj) return false
    if (!organoCompatible(organo, codigo)) return false
    const sede = codigo.slice(organo.length)
    return sede === '' || organo.includes(':') || sedes.every((codigos) => codigos.includes(sede))
  })
}

// Los mismos separadores que acepta ID_ESPECIFICO: «1/2021», «1 / 2021», «1-2021».
const RE_NUMERO_CITA = /(?<!\d)(\d+)\s*[/-]\s*(\d+)/
const RE_DIA_MES = new RegExp(`(?<!\\d)(\\d{1,2})\\s+de\\s+(${MESES})\\b`, 'gi')
const RE_FECHA_CORTA_CITA = /(?<!\d)(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(?:\d{4}|\d{2})(?!\d)/g
const NOMBRES_MES = MESES.split('|')

/**
 * Número («99/21») y días con su mes («3 mayo») de una cita, para ver si dos
 * citas nombran la misma resolución. Solo cuentan el número con su año y la
 * fecha, larga o corta («04/05/2021» es «4 mayo»): la sala, la sección o un
 * ordinal sueltos no son ni una cosa ni otra. El año de la fecha ya se ha
 * comparado con el identificador.
 */
function referenciaDeCita(cita) {
  const dias = []
  // La fecha corta sale antes que el número: «04/05/2021» no es la resolución 04/05.
  const sinFechaCorta = cita.replace(RE_FECHA_CORTA_CITA, (_, dia, mes) => {
    const nombre = NOMBRES_MES[Number(mes) - 1]
    if (nombre) dias.push(`${Number(dia)} ${nombre}`)
    return ' '
  })
  for (const m of cita.matchAll(RE_DIA_MES)) dias.push(`${Number(m[1])} ${m[2].toLowerCase()}`)
  const m = sinFechaCorta.replace(/(\d)\.(?=\d{3})/g, '$1').match(RE_NUMERO_CITA)
  // «99/21» y «99/2021» son la misma: las citas que se comparan ya tienen un año
  // compatible con el mismo identificador, así que basta con sus dos últimas cifras.
  // «099/2021» es la 99/2021: el cero delante no cambia el número.
  const numero = m ? `${m[1].replace(/^0+(?=\d)/, '')}/${m[2].length === 4 ? m[2].slice(2) : m[2]}` : null
  return { numero, dias }
}

function esRojDeJuzgadoSinPrefijo(id) {
  const r = parseRoj(id)
  return r !== null && r.sede === null && !RE_PREFIJO_ROJ.test(id.trim()) && ORGANOS_JUZGADO.includes(r.tribunal.slice(1))
}

function analizarCitasSueltas(texto, identificadoresDeclarados) {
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
      !/ECLI:|ROJ[:\s]/i.test(resto)
    return {
      cita: c.cita,
      indice: c.indice,
      fin: c.fin,
      enLista: c.enLista === true,
      ids: propios.map((i) => i.id),
      respaldada,
      // Sin identificador propio, o solo con el ROJ sin prefijo de un juzgado que
      // nadie ha declarado («SJPI 9/2021»): se lee como una cita en prosa.
      prosa: propios.every((i) => !declarados.has(claveResolucion(i.id)) && esRojDeJuzgadoSinPrefijo(i.id)),
    }
  })
}
// ═══ FIN SINCRONIZADO CON src/index.js ═══

// ─────────────────────────────────────────────────────────────────────────────
// 3. Verificador interactivo 100 % en cliente (sin red, DOM seguro)
// ─────────────────────────────────────────────────────────────────────────────

export const URL_CENDOJ = 'https://www.poderjudicial.es/search/'
export const URL_ECLI_EU =
  'https://e-justice.europa.eu/topics/legislation-and-case-law/european-case-law-identifier-ecli-search-engine_es'

const ESPERA_REDIBUJO_MS = 300

/**
 * Caracteres que se analizan como mucho de cada campo. El HTML no pone
 * `maxlength`: el navegador recortaría el pegado sin avisar; aquí se recorta y
 * el resumen lo dice.
 */
export const MAX_TEXTO = 100000
export const MAX_DECLARADOS = 20000

/** Aclaración que acompaña a todo resultado de forma. */
export const AVISO_FORMA = 'Solo la forma: no comprueba que la resolución exista.'

/** Por qué no respalda nada una cita «STS N/AAAA» del texto, aunque se declare ese ROJ. */
export const MOTIVO_NUMERO =
  'En el texto, «STS N/AAAA» sin «ROJ:» es el número de sentencia, no el ROJ: ' +
  'escribe junto a la cita su ROJ («ROJ: STS …») o su ECLI.'

/** Rótulo de una cita en prosa con un identificador declarado justo detrás. */
export const ROTULO_JUNTO = 'Junto a un identificador declarado: comprueba que es la misma'

/** Acompaña a todo resumen sin citas pendientes: el detector no lo ve todo. */
export const AVISO_DETECTOR = 'Puede haber citas que el detector no reconoce.'

/** Frase con la que empieza todo texto de ejemplo: el informe copiado la usa para avisar. */
export const MARCA_EJEMPLO = 'Ejemplo inventado, no es doctrina real.'

export const EJEMPLO_BORRADOR =
  `${MARCA_EJEMPLO} ` +
  'Como recuerda el Tribunal Supremo (ROJ: STS 99999/2021, ECLI:ES:TS:2021:99999), el plazo de ejercicio de la acción es de tres meses. ' +
  'Sin embargo, el Tribunal Constitucional, en su sentencia 9190/2020, declaró que dicho cómputo no puede impedir ' +
  'el acceso efectivo a la jurisdicción cuando concurre causa no imputable a la parte.'

export const EJEMPLO_DECLARADOS = 'ROJ: STS 99999/2021, ECLI:ES:TS:2021:99999'

// Numeraciones fuera del rango real, también en EJEMPLO_BORRADOR: ninguna sala ni sección dicta
// 9.000 sentencias al año y ningún órgano llega al ROJ o al ECLI número 99.999. Un ejemplo no
// debe atribuir doctrina inventada a una resolución que existe.
export const CASOS_DEMO = {
  alucinacion: {
    texto:
      `${MARCA_EJEMPLO} ` +
      'Según reiterada doctrina del Tribunal Supremo, en su sentencia 9814/2022, de 14 de noviembre, ' +
      'y de la Audiencia Provincial de Madrid (Sección 28.ª) núm. 99991/2023, la carga de la prueba recae en la entidad.',
    declarados: '',
  },
  respaldado: {
    texto:
      `${MARCA_EJEMPLO} ` +
      'Conforme al criterio fijado en ROJ: STS 99999/2021 (ECLI:ES:TS:2021:99999) y en STSJ CAT 99999/2022, ' +
      'el plazo de caducidad se computa desde la notificación fehaciente.',
    declarados: 'ROJ: STS 99999/2021, ECLI:ES:TS:2021:99999, ECLI:ES:TSJCAT:2022:99999',
  },
}

/** Primera línea del informe cuando el texto analizado es uno de los ejemplos. */
export const AVISO_INFORME_EJEMPLO =
  'EJEMPLO INVENTADO: no es doctrina real ni un informe sobre un escrito real.'

/** Qué significa «respaldada»: lo declara quien usa la herramienta, que no lo comprueba. */
export const AVISO_RESPALDO =
  '«Respaldada» quiere decir que la cita lleva un identificador declarado como comprobado por quien usa la herramienta; la herramienta no lo comprueba.'

/**
 * El recuento que se lee en la pantalla y en el informe copiado: una sola frase
 * para los dos, así el informe no puede decir más que la pantalla.
 * `sinPendientes`: no queda ninguna cita sin respaldo (la pantalla añade ahí AVISO_DETECTOR).
 */
export function resumirBorrador(resultado) {
  const detectadas = `${resultado.totalCitas} ${
    resultado.totalCitas === 1 ? 'cita detectada' : 'citas detectadas'
  }`
  if (resultado.totalCitas === 0) {
    return { texto: '0 citas de jurisprudencia detectadas en el borrador.', sinPendientes: true }
  }
  if (resultado.totalSinRespaldo === 0 && resultado.totalJunto === 0) {
    return {
      texto: `${detectadas} · Todas las detectadas cuentan con respaldo declarado.`,
      sinPendientes: true,
    }
  }
  const partes = [detectadas]
  if (resultado.totalSinRespaldo > 0) {
    partes.push(`${resultado.totalSinRespaldo} sin respaldo verificable`)
  }
  if (resultado.totalJunto > 0) {
    partes.push(
      `${resultado.totalJunto} junto a un identificador declarado: comprueba que ${
        resultado.totalJunto === 1 ? 'es la misma' : 'son las mismas'
      }`,
    )
  }
  return { texto: `${partes.join(' · ')}.`, sinPendientes: resultado.totalSinRespaldo === 0 }
}

/**
 * Informe en texto plano para pegar en un correo o en una nota. Dice lo mismo
 * que la pantalla y nada más: solo se mira la forma, el respaldo lo declara
 * quien usa la herramienta y el informe lo genera su navegador, no Zertidox.
 *
 * @param {ReturnType<typeof analizarBorrador>} resultado
 * @param {{ esEjemplo?: boolean, avisos?: string[], caracteres?: number, fecha?: string }} [opciones]
 *   `avisos`: recortes del texto analizado; `caracteres` y `fecha` dicen de qué texto y de cuándo es.
 */
export function formatearInformeBorrador(
  resultado,
  { esEjemplo = false, avisos = [], caracteres = null, fecha = '' } = {},
) {
  const enUnaLinea = (t) => String(t).replace(/\s+/g, ' ').trim()
  const lineas = []
  if (esEjemplo) lineas.push(AVISO_INFORME_EJEMPLO, '')
  lineas.push(`Informe de citas ecli-roj${fecha ? ` · ${fecha}` : ''}`)
  if (caracteres !== null) {
    lineas.push(`Texto analizado: ${caracteres} ${caracteres === 1 ? 'carácter' : 'caracteres'}`)
  }
  lineas.push(resumirBorrador(resultado).texto)
  if (resultado.citas.length > 0) lineas.push('')
  for (const c of resultado.citas) {
    const estado = c.respaldada
      ? 'Respaldada por un identificador declarado como comprobado'
      : c.juntoA
        ? `Junto a ${c.juntoA}: no cuenta como respaldada, hay que comprobar que es la misma resolución`
        : 'Sin respaldo verificable'
    lineas.push(`- [${estado}] "${enUnaLinea(c.cita)}" (pos. ${c.indice})`)
    if (c.motivo) lineas.push(`  ${c.motivo}`)
  }
  if (resultado.identificadores.length > 0) {
    lineas.push('', 'Identificadores analizados:')
    for (const i of resultado.identificadores) {
      lineas.push(`- ${enUnaLinea(i.id)}: ${describirDesglose(i)} (${describirOrigen(i)})`)
    }
  }
  lineas.push(
    '',
    `Nota de alcance: ${AVISO_FORMA} ${AVISO_RESPALDO} ${AVISO_DETECTOR} Contrastar cada resolución en CENDOJ (${URL_CENDOJ}).`,
  )
  if (avisos.length > 0) lineas.push(`Análisis incompleto: ${avisos.join(' ')}`)
  lineas.push(
    'Generado en local, en el navegador de quien usa la herramienta, con ecli-roj (https://lexarad.github.io/ecli-roj/), de código abierto y publicada por Zertidox (https://zertidox.com). Zertidox no ha revisado este texto ni este informe.',
  )
  return lineas.join('\n')
}

/**
 * Separa la lista opcional de identificadores comprobados por comas, punto y
 * coma o saltos de línea. En esta lista no hay prosa: `STS 1234/2021` solo puede
 * ser el ROJ, así que se lee como `ROJ: STS 1234/2021`.
 */
export function dividirIdentificadores(entrada) {
  return trozosDeclarados(entrada).map(comoRojDeclarado)
}

function trozosDeclarados(entrada) {
  return String(entrada ?? '')
    .split(/[\n,;]+/)
    .map((s) => quitarCierreFinal(s.trim()).trim())
    .filter(Boolean)
}

/** `STS 1234/2021` declarado → `ROJ: STS 1234/2021`; lo demás, igual. */
function comoRojDeclarado(s) {
  if (!RE_NUMERO_DE_SENTENCIA.test(s)) return s
  const conPrefijo = `ROJ: ${s}`
  return esRoj(conPrefijo) ? conPrefijo : s
}

// Los candidatos se toman con todo lo que lleven pegado ([A-Z0-9/-]): así
// «STS 1234/20212» o «ECLI:ES:TS:2021:1234-B» se registran enteros y salen como
// forma incorrecta, nunca como su prefijo válido.
const RE_CANDIDATO_ECLI_TEXTO = /\bECLI:[A-Z0-9]+(?:[:./-][A-Z0-9]+)*/gi
const RE_CANDIDATO_ROJ_EXPLICITO = /\bROJ(?::\s*|\s+)[A-Z]{1,8}(?:\s+[A-Z]{1,4})?\s+\d+\/[0-9A-Z/-]+/gi
// Sin la bandera «i»: en prosa, «de» tras «STS» no es una sede.
const RE_CANDIDATO_ROJ_ABREV =
  /\b[SA](?:TS|AN|TC|TSJ|AP|JPII|JPI|JI|JSO|JCA|JM|JVM|JP|JVP|JME|JF)(?:\s+[A-Z]{1,4})?\s+\d+\/[0-9A-Za-z/-]+/g
// TS, AN, TSJ o AP sin «ROJ:» ni sede: número de sentencia de una cita en prosa.
const RE_NUMERO_DE_SENTENCIA = /^[SA](?:TS|AN|TSJ|AP)\s+\d/i

/** País de un candidato que empieza por «ECLI:», o `null`. */
function paisEcli(id) {
  const m = String(id ?? '').trim().match(/^ECLI:([A-Z]{2})(?::|$)/i)
  return m ? m[1].toUpperCase() : null
}

/**
 * Quita la puntuación de cierre del final. Con un bucle y no con
 * `/[.,;:)\]]+$/`, que tarda un tiempo cuadrático ante una tira larga de esos
 * signos que no termina en ellos.
 */
function quitarCierreFinal(s) {
  let fin = s.length
  while (fin > 0 && '.,;:)]'.includes(s[fin - 1])) fin--
  return s.slice(0, fin)
}

/**
 * Extrae y valida todos los identificadores ECLI y ROJ presentes en el texto
 * o declarados en el campo opcional, desduplicados por su forma normalizada.
 */
export function extraerIdentificadores(texto, declaradosRaw = '') {
  const cuerpo = String(texto ?? '')
  const mapa = new Map()

  function registrar(bruto, origen) {
    const limpio = quitarCierreFinal(String(bruto ?? '').trim())
    if (!limpio) return
    const clave = normalizarIdentificador(limpio)
    if (!clave) return

    const existente = mapa.get(clave)
    if (existente) {
      if (origen === 'texto') existente.enTexto = true
      if (origen === 'declarado') existente.declarado = true
      return
    }

    const pais = paisEcli(limpio)
    const fueraDeAlcance = pais !== null && pais !== 'ES'
    const datosEcli = parseEcli(limpio)
    const datosRoj = datosEcli || fueraDeAlcance ? null : parseRoj(limpio)
    const tipo = fueraDeAlcance
      ? 'FUERA_DE_ALCANCE'
      : datosEcli
        ? 'ECLI'
        : datosRoj
          ? 'ROJ'
          : 'INVALIDO'
    const valido = Boolean(datosEcli || datosRoj)

    let enlaces = []
    if (fueraDeAlcance) enlaces = [{ etiqueta: 'Buscador ECLI europeo', url: URL_ECLI_EU }]
    else if (valido) {
      enlaces = [
        { etiqueta: 'CENDOJ', url: URL_CENDOJ },
        { etiqueta: 'Buscador ECLI europeo', url: URL_ECLI_EU },
      ]
    }

    mapa.set(clave, {
      id: limpio,
      normalizado: clave,
      claveResolucion: claveResolucion(limpio),
      tipo,
      valido,
      fueraDeAlcance,
      desglose: datosEcli || datosRoj || null,
      enTexto: origen === 'texto',
      declarado: origen === 'declarado',
      leidoComoRoj: false,
      respalda: false,
      enlaces,
    })
  }

  for (const m of cuerpo.matchAll(RE_CANDIDATO_ECLI_TEXTO)) registrar(m[0], 'texto')
  for (const m of cuerpo.matchAll(RE_CANDIDATO_ROJ_EXPLICITO)) registrar(m[0], 'texto')
  for (const m of cuerpo.matchAll(RE_CANDIDATO_ROJ_ABREV)) {
    if (!RE_NUMERO_DE_SENTENCIA.test(m[0])) registrar(m[0], 'texto')
  }
  for (const id of identificadoresEnTexto(cuerpo)) registrar(id, 'texto')
  for (const trozo of trozosDeclarados(declaradosRaw)) {
    const decl = comoRojDeclarado(trozo)
    registrar(decl, 'declarado')
    if (decl !== trozo) mapa.get(normalizarIdentificador(decl)).leidoComoRoj = true
  }

  return Array.from(mapa.values())
}

/**
 * Analiza un borrador jurídico y sus identificadores declarados sin salir del cliente.
 */
export function analizarBorrador(texto, declaradosRaw = '') {
  const analizadas = analizarCitas(texto, dividirIdentificadores(declaradosRaw))
  const citas = analizadas.map(({ cita, indice, ids, respaldada, juntoA }) => ({
    cita,
    indice,
    respaldada,
    juntoA: juntoA ?? null,
    motivo:
      !respaldada && !juntoA && ids.length === 0 && RE_NUMERO_DE_SENTENCIA.test(cita)
        ? MOTIVO_NUMERO
        : null,
  }))

  // Claves de resolución que de verdad respaldan alguna cita del texto.
  const clavesQueRespaldan = new Set()
  for (const c of analizadas) {
    if (!c.respaldada) continue
    for (const id of c.ids) clavesQueRespaldan.add(claveResolucion(id))
  }

  const identificadores = extraerIdentificadores(texto, declaradosRaw)
  for (const item of identificadores) {
    item.respalda =
      item.valido && item.declarado && clavesQueRespaldan.has(item.claveResolucion)
  }

  return {
    citas,
    totalCitas: citas.length,
    totalSinRespaldo: citas.filter((c) => !c.respaldada && !c.juntoA).length,
    totalJunto: citas.filter((c) => c.juntoA).length,
    identificadores,
  }
}

function crearElemento(doc, tag, className, texto) {
  const el = doc.createElement(tag)
  if (className) el.className = className
  if (texto !== undefined) el.textContent = texto
  return el
}

/** Texto del resultado de un identificador. Solo habla de la forma. */
export function describirDesglose(item) {
  if (item.fueraDeAlcance) {
    return 'ECLI de otro país: fuera de alcance (solo jurisdicción española)'
  }
  if (item.tipo === 'ECLI' && item.desglose) {
    const d = item.desglose
    return `Forma correcta de ECLI · País ${d.pais} · Tribunal ${d.tribunal} · Año ${d.anio} · Número ${d.numero}`
  }
  if (item.tipo === 'ROJ' && item.desglose) {
    const d = item.desglose
    const sede = d.sede ? ` · Sede ${d.sede}` : ''
    return `Forma correcta de ROJ · Tribunal ${d.tribunal}${sede} · Número ${d.numero} · Año ${d.anio}`
  }
  if (RE_NUMERO_DE_SENTENCIA.test(item.id)) {
    return 'Sin «ROJ:» ni sede es un número de sentencia, no un ROJ: no respalda citas'
  }
  return 'Forma incorrecta: no es un ECLI ni un ROJ y no respalda citas'
}

function claseIdentificador(item) {
  if (item.fueraDeAlcance) return 'verif-item'
  if (!item.valido) return 'verif-item alerta'
  return item.respalda ? 'verif-item ok' : 'verif-item'
}

export function describirOrigen(item) {
  const leido = item.leidoComoRoj ? ' (sin «ROJ:», leído como ROJ)' : ''
  if (item.enTexto && item.declarado) return `en texto y declarado como comprobado${leido}`
  if (item.declarado) return `declarado como comprobado${leido}`
  return 'en texto'
}

/**
 * Conecta el verificador interactivo al DOM usando exclusivamente `createElement` y `textContent`.
 * Al escribir, redibuja `esperaMs` después de la última tecla; `programar` y
 * `cancelar` se pueden sustituir en las pruebas.
 */
export function montarVerificador(
  doc = globalThis.document,
  {
    esperaMs = ESPERA_REDIBUJO_MS,
    programar = (fn, ms) => globalThis.setTimeout(fn, ms),
    cancelar = (id) => globalThis.clearTimeout(id),
    portapapeles = globalThis.navigator?.clipboard,
    hoy = () => new Date().toLocaleDateString('es-ES'),
  } = {},
) {
  if (!doc) return null
  const campoTexto = doc.getElementById('borrador-texto')
  const campoDeclarados = doc.getElementById('borrador-declarados')
  const resumenEl = doc.getElementById('verificador-resumen')
  const listaCitasEl = doc.getElementById('verificador-citas')
  const listaIdsEl = doc.getElementById('verificador-ids')
  const btnEjemplo = doc.getElementById('btn-ejemplo')
  const btnAlucinacion = doc.getElementById('btn-alucinacion')
  const btnRespaldado = doc.getElementById('btn-respaldado')
  const btnCopiarInforme = doc.getElementById('btn-copiar-informe')
  const btnLimpiar = doc.getElementById('btn-limpiar')

  if (!campoTexto || !campoDeclarados || !resumenEl || !listaCitasEl || !listaIdsEl) {
    return null
  }

  if (!campoTexto.value && !campoDeclarados.value) {
    campoTexto.value = EJEMPLO_BORRADOR
    campoDeclarados.value = EJEMPLO_DECLARADOS
  }

  let avisosDelUltimoAnalisis = []
  function renderizar() {
    const texto = String(campoTexto.value ?? '')
    const declaradosRaw = String(campoDeclarados.value ?? '')
    const avisos = []
    if (texto.length > MAX_TEXTO) avisos.push(`Texto recortado a ${MAX_TEXTO} caracteres.`)
    if (declaradosRaw.length > MAX_DECLARADOS) {
      avisos.push(`Identificadores recortados a ${MAX_DECLARADOS} caracteres.`)
    }
    const resultado = analizarBorrador(
      texto.slice(0, MAX_TEXTO),
      declaradosRaw.slice(0, MAX_DECLARADOS),
    )

    resumenEl.className =
      resultado.totalSinRespaldo > 0
        ? 'verif-summary alerta'
        : resultado.totalJunto > 0
          ? 'verif-summary aviso'
          : resultado.totalCitas > 0
            ? 'verif-summary ok'
            : 'verif-summary neutro'

    const resumen = resumirBorrador(resultado)
    resumenEl.textContent = resumen.sinPendientes ? `${resumen.texto} ${AVISO_DETECTOR}` : resumen.texto
    if (avisos.length > 0) resumenEl.textContent += ` ${avisos.join(' ')}`
    avisosDelUltimoAnalisis = avisos

    const nodosCitas = []
    if (resultado.citas.length === 0) {
      nodosCitas.push(
        crearElemento(doc, 'li', 'verif-empty', 'Ninguna referencia a resolución concreta detectada.'),
      )
    } else {
      for (const item of resultado.citas) {
        const estado = item.respaldada ? 'ok' : item.juntoA ? 'aviso' : 'alerta'
        const li = crearElemento(doc, 'li', `verif-item ${estado}`)
        const cab = crearElemento(doc, 'div', 'verif-item-head')
        const badge = crearElemento(
          doc,
          'span',
          `badge ${estado}`,
          item.respaldada
            ? 'Respaldada'
            : item.juntoA
              ? ROTULO_JUNTO
              : 'Sin respaldo verificable',
        )
        const pos = crearElemento(doc, 'span', 'verif-meta', `pos. ${item.indice}`)
        cab.appendChild(badge)
        cab.appendChild(pos)

        const citaTexto = crearElemento(doc, 'code', 'verif-quote', item.cita)
        li.appendChild(cab)
        li.appendChild(citaTexto)
        if (item.juntoA) {
          li.appendChild(
            crearElemento(
              doc,
              'p',
              'verif-meta',
              `Va junto a ${item.juntoA}. No cuenta como respaldada: el número o la fecha de la cita no se contrastan con ese identificador.`,
            ),
          )
        }
        if (item.motivo) li.appendChild(crearElemento(doc, 'p', 'verif-meta', item.motivo))
        nodosCitas.push(li)
      }
    }
    listaCitasEl.replaceChildren(...nodosCitas)

    const nodosIds = []
    if (resultado.identificadores.length === 0) {
      nodosIds.push(
        crearElemento(
          doc,
          'li',
          'verif-empty',
          'Ningún identificador ECLI o ROJ encontrado en el texto ni en el campo opcional.',
        ),
      )
    } else {
      for (const idItem of resultado.identificadores) {
        const li = crearElemento(doc, 'li', claseIdentificador(idItem))
        const cab = crearElemento(doc, 'div', 'verif-item-head')
        const codigo = crearElemento(doc, 'code', 'verif-id-code', idItem.id)
        const origen = crearElemento(doc, 'span', 'verif-meta', describirOrigen(idItem))
        cab.appendChild(codigo)
        cab.appendChild(origen)

        const desglose = crearElemento(doc, 'p', 'verif-breakdown', describirDesglose(idItem))
        li.appendChild(cab)
        li.appendChild(desglose)
        if (idItem.valido && !idItem.fueraDeAlcance) {
          li.appendChild(crearElemento(doc, 'p', 'verif-meta', AVISO_FORMA))
        }

        if (idItem.enlaces.length > 0) {
          const enlacesWrap = crearElemento(doc, 'div', 'verif-links')
          const prefijo = crearElemento(doc, 'span', 'verif-meta', 'Contrastar en fuente oficial:')
          enlacesWrap.appendChild(prefijo)
          for (const enl of idItem.enlaces) {
            const a = crearElemento(doc, 'a', 'verif-link', enl.etiqueta)
            a.setAttribute('href', enl.url)
            a.setAttribute('target', '_blank')
            a.setAttribute('rel', 'noopener noreferrer')
            enlacesWrap.appendChild(a)
          }
          li.appendChild(enlacesWrap)
        }

        nodosIds.push(li)
      }
    }
    listaIdsEl.replaceChildren(...nodosIds)

    return resultado
  }

  // Redibujar en cada tecla haría que el lector de pantalla anunciase el
  // resumen a cada pulsación: se espera a que se deje de escribir.
  let temporizador = null
  function cancelarPendiente() {
    if (temporizador !== null) {
      cancelar(temporizador)
      temporizador = null
    }
  }
  function renderizarPronto() {
    cancelarPendiente()
    temporizador = programar(() => {
      temporizador = null
      renderizar()
    }, esperaMs)
  }
  function renderizarYa() {
    cancelarPendiente()
    return renderizar()
  }

  campoTexto.addEventListener('input', renderizarPronto)
  campoDeclarados.addEventListener('input', renderizarPronto)

  if (btnEjemplo) {
    btnEjemplo.addEventListener('click', () => {
      campoTexto.value = EJEMPLO_BORRADOR
      campoDeclarados.value = EJEMPLO_DECLARADOS
      renderizarYa()
    })
  }
  if (btnAlucinacion) {
    btnAlucinacion.addEventListener('click', () => {
      campoTexto.value = CASOS_DEMO.alucinacion.texto
      campoDeclarados.value = CASOS_DEMO.alucinacion.declarados
      renderizarYa()
    })
  }
  if (btnRespaldado) {
    btnRespaldado.addEventListener('click', () => {
      campoTexto.value = CASOS_DEMO.respaldado.texto
      campoDeclarados.value = CASOS_DEMO.respaldado.declarados
      renderizarYa()
    })
  }
  let temporizadorRotulo = null
  if (btnCopiarInforme) {
    const rotuloCopiar = btnCopiarInforme.textContent
    const avisarEnBoton = (rotulo) => {
      if (temporizadorRotulo !== null) cancelar(temporizadorRotulo)
      btnCopiarInforme.textContent = rotulo
      temporizadorRotulo = programar(() => {
        temporizadorRotulo = null
        btnCopiarInforme.textContent = rotuloCopiar
      }, 1800)
    }
    btnCopiarInforme.addEventListener('click', () => {
      const resultado = renderizarYa()
      const textoInforme = formatearInformeBorrador(resultado, {
        esEjemplo: String(campoTexto.value ?? '').includes(MARCA_EJEMPLO),
        avisos: avisosDelUltimoAnalisis,
        caracteres: Math.min(String(campoTexto.value ?? '').length, MAX_TEXTO),
        fecha: hoy(),
      })
      if (!portapapeles?.writeText) {
        avisarEnBoton('No se pudo copiar')
        return
      }
      // Promise.resolve().then: un writeText que lanza en vez de rechazar también avisa.
      Promise.resolve()
        .then(() => portapapeles.writeText(textoInforme))
        .then(
          () => avisarEnBoton('Informe copiado'),
          () => avisarEnBoton('No se pudo copiar'),
        )
    })
  }
  if (btnLimpiar) {
    btnLimpiar.addEventListener('click', () => {
      campoTexto.value = ''
      campoDeclarados.value = ''
      renderizarYa()
      campoTexto.focus()
    })
  }

  renderizar()
  return {
    renderizar: renderizarYa,
    desmontar() {
      cancelarPendiente()
      if (temporizadorRotulo !== null) {
        cancelar(temporizadorRotulo)
        temporizadorRotulo = null
      }
    },
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => montarVerificador(document))
  } else {
    montarVerificador(document)
  }
}

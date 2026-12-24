/**
 * Validación y detección de citas de jurisprudencia española (ECLI y ROJ), sin
 * dependencias.
 *
 * Comprueba la forma de un identificador, encuentra en un texto las referencias
 * a resoluciones concretas aunque no lleven identificador y separa las que nadie
 * ha comprobado. No consulta ninguna base de datos: no dice si la resolución
 * existe.
 *
 * ```js
 * import { citasSinRespaldo, esEcli } from '@lexarad/ecli-roj'
 *
 * esEcli('ECLI:ES:TS:2021:1234') // true
 *
 * citasSinRespaldo('Según la STS 1234/2021, procede el recurso.', [])
 * // [{ cita: 'STS 1234/2021', indice: 9 }]
 * ```
 *
 * @module
 */

/** Partes de un ECLI, en mayúsculas. */
export interface PartesEcli {
  /** Código de país, por ejemplo `ES` o `EU`. */
  pais: string
  /** Código del órgano, por ejemplo `TS` o `TSJCAT`. */
  tribunal: string
  /** Año de la resolución. */
  anio: number
  /** Último tramo del ECLI. Es texto porque los autos llevan una letra: `199A`. */
  numero: string
}

/** Partes de un ROJ. */
export interface PartesRoj {
  /** Tipo de resolución tal como va en el ROJ: `STS`, `SAP`, `STSJ`… */
  tribunal: string
  /** Número de la resolución. */
  numero: number
  /** Año de la resolución. */
  anio: number
  /** Sigla de la sede (`M`, `CAT`…) o `null` si no la lleva. */
  sede: string | null
}

/** Una referencia a una resolución encontrada en un texto. */
export interface Cita {
  /** Texto de la cita, tal como aparece. */
  cita: string
  /** Posición en el texto donde empieza. */
  indice: number
}

/** Una cita que ningún identificador declarado respalda. */
export interface CitaSinRespaldo extends Cita {
  /**
   * Identificador declarado que va justo detrás de la cita. Probablemente es la
   * misma resolución, pero hay que comprobarlo: la cita sigue sin respaldo.
   */
  juntoA?: string
}

/** Forma de un ECLI completo, sin distinguir mayúsculas. */
export declare const RE_ECLI: RegExp

/**
 * Forma de un ROJ completo, con o sin el prefijo `ROJ:`, incluida la sigla de la
 * sede. {@linkcode esRoj} comprueba además el año y que un TS, AN, TSJ o AP sin
 * sede lleve `ROJ:`: `STS 1234/2021` cumple esta expresión y no es un ROJ.
 */
export declare const RE_ROJ: RegExp

/** Expresión que reconoce una referencia a una resolución concreta. */
export declare const RE_CITA_JURISPRUDENCIA: RegExp

/** ¿Es un ECLI con forma válida? */
export declare function esEcli(id: unknown): boolean

/**
 * ¿Es un ROJ con forma válida y un año razonable (de 1979 al año en curso + 1)?
 * Un TS, AN, TSJ o AP sin sede solo cuenta con el prefijo `ROJ:`: sin él,
 * «STS 1234/2021» es el número de sentencia de una cita en prosa.
 */
export declare function esRoj(id: unknown): boolean

/** ¿Es un ECLI o un ROJ con forma válida? */
export declare function esIdentificadorValido(id: unknown): boolean

/**
 * Normaliza la escritura de un identificador: mayúsculas, sin el prefijo `ROJ:` y
 * sin espacios. `ROJ: STS 1234/2021` y `STS 1234/2021` dan el mismo valor, pero el
 * segundo no es un ROJ: para saber si dos identificadores son la misma resolución,
 * usa {@linkcode claveResolucion}.
 */
export declare function normalizarIdentificador(id: unknown): string

/** Descompone un ECLI en sus partes, o devuelve `null` si no es válido. */
export declare function parseEcli(id: unknown): PartesEcli | null

/** Descompone un ROJ en sus partes, o devuelve `null` si no es válido. */
export declare function parseRoj(id: unknown): PartesRoj | null

/**
 * ECLI que corresponde a un ROJ, o `null` si no se puede derivar: ROJ inválido,
 * TSJ o Audiencia Provincial sin sede, o un juzgado.
 *
 * ```js
 * ecliDesdeRoj('STSJ CAT 1234/2020') // 'ECLI:ES:TSJCAT:2020:1234'
 * ```
 */
export declare function ecliDesdeRoj(id: unknown): string | null

/**
 * Clave con la que coinciden dos identificadores de la misma resolución, o
 * `null` si el identificador no tiene forma válida.
 *
 * El ROJ y el ECLI de una misma resolución no coinciden si es de un juzgado
 * (`SJPI 1/2020` da `ROJ:SJPI 1/2020`, no `ECLI:ES:JPI:2020:1`) ni si el ROJ es de
 * un TSJ o una Audiencia Provincial sin sede.
 */
export declare function claveResolucion(id: unknown): string | null

/** Identificadores ECLI o ROJ completos y válidos que aparecen en un texto, en orden. */
export declare function identificadoresEnTexto(texto: unknown): string[]

/** ¿Este texto cita alguna resolución concreta? */
export declare function citaJurisprudencia(texto: unknown): boolean

/** Todas las referencias a resoluciones encontradas en el texto, en orden. */
export declare function detectarCitas(texto: unknown): Cita[]

/**
 * Citas del texto que no respalda ninguno de los identificadores declarados. Una
 * lista no vacía significa que el texto atribuye doctrina a resoluciones que
 * nadie ha comprobado.
 *
 * @param texto Texto redactado: el cuerpo real, no lo que el modelo diga de sí mismo.
 * @param identificadoresDeclarados ECLI o ROJ que sí se han comprobado. Los que
 * no tienen forma válida se ignoran.
 */
export declare function citasSinRespaldo(
  texto: unknown,
  identificadoresDeclarados?: readonly string[],
): CitaSinRespaldo[]

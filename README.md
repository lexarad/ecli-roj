# ecli-roj

Validación y detección de citas de jurisprudencia española (**ECLI** y **ROJ**), pensada
para textos escritos por un modelo de lenguaje. Sin dependencias, ESM, Node ≥ 18.

```bash
npx jsr add @lexarad/ecli-roj
```

Está en [JSR](https://jsr.io/@lexarad/ecli-roj), no en npm. También se puede instalar
desde GitHub; entonces se importa como `'ecli-roj'`, sin `@lexarad/`:

```bash
npm install github:lexarad/ecli-roj
```

## Por qué existe

Un identificador inventado es raro. Lo caro es otra cosa: una frase que atribuye una
doctrina a una sentencia que no existe.

> «el Tribunal Constitucional, en su sentencia 190/2020, declaró que…»

Esa frase no contiene ningún identificador que validar, suena impecable y es el error
más frecuente cuando un modelo redacta en tono divulgativo. Por eso este paquete hace
dos cosas distintas:

1. **Validar un identificador** que alguien te da (`esEcli`, `esRoj`, `parseEcli`).
2. **Detectar que un texto está citando una resolución concreta**, aunque no venga
   ningún identificador (`detectarCitas`, `citasSinRespaldo`).

La segunda es la que evita publicar doctrina inventada: si una cita no puede
respaldarse con un identificador comprobable, no debería salir.

## Uso

```js
import { citasSinRespaldo, esEcli, parseEcli } from '@lexarad/ecli-roj'

const texto = `
  Como recuerda el Tribunal Supremo (ROJ: STS 1234/2021), el plazo es de tres meses.
  Sin embargo, el Tribunal Constitucional, en su sentencia 190/2020, declaró lo contrario.
`

// Identificadores que SÍ se han comprobado contra una fuente oficial:
citasSinRespaldo(texto, ['ROJ: STS 1234/2021'])
// → [{ cita: 'Tribunal Constitucional, en su sentencia 190/2020', indice: 104 }]
//   La segunda cita no está respaldada: o se comprueba, o no se publica.

esEcli('ECLI:ES:TS:2021:1234') // true
parseEcli('ECLI:ES:TS:2021:1234')
// → { pais: 'ES', tribunal: 'TS', anio: 2021, numero: '1234' }
```

## API

| Función | Qué hace |
|---|---|
| `esEcli(id)` · `esRoj(id)` · `esIdentificadorValido(id)` | ¿Tiene forma válida? |
| `parseEcli(id)` → `{ pais, tribunal, anio, numero }` | Descompone un ECLI, o `null`. |
| `parseRoj(id)` → `{ tribunal, numero, anio, sede }` | Descompone un ROJ, o `null`. `sede` es `null` si no la lleva. |
| `ecliDesdeRoj(id)` | ECLI que corresponde a un ROJ (`STSJ CAT 1234/2020` → `ECLI:ES:TSJCAT:2020:1234`), o `null`; también `null` si el ROJ es de un TSJ o una Audiencia Provincial sin sede, o de un juzgado. |
| `claveResolucion(id)` | Clave común de un ECLI y su ROJ, para saber si son la misma resolución. Un ROJ de juzgado se compara solo como ROJ. |
| `identificadoresEnTexto(texto)` | Los ECLI y ROJ completos que aparecen en un texto. |
| `normalizarIdentificador(id)` | Colapsa `ROJ: STS 1234/2021`, `Roj STS 1234/2021` y `sts 1234/2021`. Es solo una forma de escritura: para el respaldo no equivalen (eso lo decide `claveResolucion`, y `STS 1234/2021` sin `ROJ:` no es un ROJ). |
| `citaJurisprudencia(texto)` | ¿El texto cita alguna resolución concreta? |
| `detectarCitas(texto)` → `[{ cita, indice }]` | Todas las referencias encontradas. |
| `citasSinRespaldo(texto, declarados)` → `[{ cita, indice, juntoA? }]` | Las que **no** respalda ningún identificador. `juntoA` solo aparece en una cita en prosa con un identificador declarado justo detrás (véase abajo). |

También se exportan `RE_ECLI`, `RE_ROJ` y `RE_CITA_JURISPRUDENCIA`.

## Qué reconoce

- **ECLI**: `ECLI:ES:TS:2021:1234`, `ECLI:EU:C:2019:801`.
- **ROJ** del CENDOJ: `ROJ: STS 1234/2021` (también `Roj STS 1234/2021`, sin los dos
  puntos, y la forma `Roj: STS 1/2020 - ECLI:ES:TS:2020:1`) y la sede entre el tipo y el número
  (`SAP M 1234/2020`, `STSJ CAT 1234/2020`, `STSJ M 9537/2023`, `SJM A 1014/2017`).
  Solo con los tipos de resolución de órganos españoles (sentencia `S` o auto `A` de
  TS, AN, TC, TSJ, AP y juzgados) y años de 1979 al año siguiente al actual. `RJ 2019/1234`
  o `Ley 39/2015` no son ROJ. Del TS, la AN, un TSJ o una AP, sin `ROJ:` ni sede,
  `STS 1234/2021` es el número de sentencia de una cita en prosa, no un ROJ: no la
  respalda. `STC 190/2020` sí vale, porque su número oficial coincide con el ECLI.
- **Respaldo**: una cita queda respaldada si su identificador es **el mismo** que uno
  declarado (tras normalizar), también entre un ROJ y su ECLI (salvo en juzgados, que
  se comparan solo por ROJ). `…:1234` no respalda a `…:12345`, ni `ROJ: STS 1234/2021`
  a `ROJ: STS 1234/20212`. Respaldo significa solo eso: que el identificador coincide
  con uno que declaras comprobado; no que la resolución exista ni que diga lo que el
  texto le atribuye.
- **Un identificador no respalda lo que nombra otra cita**: la búsqueda de una cita en
  prosa no salta por encima de un ECLI o un ROJ. En «el Tribunal Supremo (ECLI:…) y
  la sentencia 99/2020» hay dos citas, y la segunda sigue sin respaldo aunque el ECLI
  esté declarado. Si una cita, quitados sus identificadores, aún nombra un número/año,
  una fecha, `ECLI:` o `ROJ:`, tampoco queda respaldada. Una fecha escrita **delante**
  del identificador («STS de 12 de mayo de 2020 (ECLI:…)») cuenta como cita propia y
  se marca, con `juntoA` si ese ECLI está declarado. Lo que no detecta como cita no se
  marca nunca (véase más abajo).
- **Junto a un identificador declarado**: una cita en prosa sin identificador propio
  que lleva justo detrás, tras coma, punto y coma, guion o raya, o entre paréntesis,
  una cita respaldada («STS 123/2020, de 12 de mayo (ECLI:ES:TS:2020:1234)») sigue
  saliendo en
  `citasSinRespaldo`, con `juntoA: 'ECLI:ES:TS:2020:1234'`. No es respaldo: el número
  de sentencia no tiene por qué coincidir con el del ECLI y el texto puede pegar el ECLI
  de otra resolución, pero basta con comprobar que es la misma. Las demás citas salen
  sin `juntoA`. Entre la cita y el identificador caben, como mucho
  tres y en 80 caracteres: una fecha («de 3 de mayo», «de fecha 04/05/2021»), el
  órgano en palabras («del Supremo»), el asunto del TJUE («STJUE de 14 de marzo de
  2013, asunto C-415/11 (ECLI:EU:C:…)», que deja en ámbar las dos citas) y el número
  de recurso («(rec. 4567/2019)», cuyo año no se compara). Cualquier otra cosa deja
  la cita en rojo. En el [verificador web](https://lexarad.github.io/ecli-roj/) van
  aparte, en ámbar, con su propio recuento. **El ámbar no se usa si el detector ve una contradicción de año,
  órgano, sede o tipo** (lo que no ve está más abajo, en «Lo que todavía no
  reconoce»). Por eso no llevan `juntoA`, y siguen en rojo:
  - la cita cuyo año (del número/año, de la fecha larga o corta, también la del hueco)
    no es el del ECLI o ROJ de detrás, y la que no nombra ningún año;
  - la que nombra otro órgano: `STS`, `ATS`, «TS», «Tribunal Supremo» o «el/del/al
    Supremo» piden un ECLI o ROJ del TS; `SAN`/`AAN`, «AN» o «Audiencia Nacional», de
    la AN; `STC`/`ATC`, «TC», «Tribunal Constitucional», «el/del/al Constitucional» o
    «sentencia constitucional», del TC; `STSJ` o «Tribunal Superior de Justicia», de un
    TSJ; `SAP`, «AP» o «Audiencia Provincial», de una AP; el TJUE, «el Tribunal de
    Justicia» o un «asunto C-», `ECLI:EU:C`; un «asunto T-», `ECLI:EU:T`. «La
    Audiencia» a secas es una AP si la sigue un lugar del mapa («la Audiencia de
    Barcelona»); delante de la cita y sin lugar («la Audiencia, en sentencia…»), una AP
    o la AN. «El alto tribunal» admite el TS, el TC, el TJUE o el TEDH, no otro. `SJS`
    es el juzgado de lo social, que el CENDOJ escribe `SJSO`, y el órgano de un ROJ se
    compara entero (`SJPI B` es un juzgado de primera instancia de Barcelona, no
    `SJP` + `IB`). La abreviatura con la que empieza la cita cuenta también en
    minúsculas («la sts 99/2021»); dentro de la cita, las abreviaturas y las siglas,
    solo en mayúsculas y como palabra entera, también junto a letras con tilde («San
    Sebastián» no es una SAN, ni «APELACIÓN» una AP, ni «DEBÍAN» la AN). «AN» y «AP»
    cuentan dentro de la cita («la sentencia de la AP de Madrid 9/2021») y justo
    delante de ella («la AN, en sentencia 9/2021»); el órgano escrito entre la cita y
    el identificador («sentencia 1234/2021 del Supremo (ECLI:…)») también cuenta;
  - la que nombra otra sede: la provincia de una AP o un juzgado (`SAP Madrid`, «AP
    de A Coruña») o la comunidad de un TSJ (`STSJ de Euskadi`) tienen que ser la sede
    del ECLI o ROJ (`APM`, `APC`, `TSJPV`). El mapa cubre las 50 provincias, Ceuta y
    Melilla, y las 17 comunidades, con los nombres cooficiales y antiguos («Girona» y
    «Gerona», «Illes Balears» e «Islas Baleares») y la capital cuando la AP se nombra
    también por ella («Oviedo», «San Sebastián»). Un TSJ con varias sedes se compara
    por comunidad («STSJ de Andalucía (Sevilla)» es `TSJAND`). La sección, la sala
    o el número de juzgado entre el órgano y el lugar no lo tapan si van sin coma
    delante, entre paréntesis o entre dos comas y el ordinal va en cifra: «15», «15.ª» o
    «15ª» («Audiencia Provincial (Sección 15.ª) de Barcelona», «Audiencia Provincial,
    Sección 15.ª, de Barcelona», «SJS n.º 3 de Madrid»). Con una sola coma («, Sección
    15.ª de Barcelona,») o con otra forma («Sección 15a», «Sección 15 bis») puede no
    ver el lugar, y la cita queda en ámbar en vez de en rojo. La sección de la AP de
    Cádiz en Ceuta publica como `APCE` y la de Málaga en Melilla como `APML`, así que
    «Cádiz» admite `APCA` y `APCE`, y «Málaga», `APMA` y `APML`; los asuntos de Ceuta
    y Melilla en el TSJ son del de Andalucía. Si el identificador no lleva sede, o la cita nombra un lugar que no
    está en el mapa, no hay nada que comparar;
  - la que nombra otro tipo: un auto (`ATS`, `AATS`, «auto»…) pide un ECLI acabado en
    «A» o el ROJ de un auto, y una sentencia, lo contrario. Un ECLI de la UE no dice
    el tipo, y «autos» en plural («dictada en autos 123/2021») es el procedimiento,
    no un auto;
  - dos citas de número distinto, o de día distinto («3 de mayo» y «4 de mayo» o
    «04/05/2021», también cuando la fecha va entre la cita y el identificador), junto al
    mismo identificador: las dos. Un número y una fecha no se contradicen, ni el mismo
    día con año y sin él, ni el mismo número escrito «99/2021», «99/21», «099/2021»,
    «99 / 2021» o «99-2021»;
  - los elementos de una lista, la que está separada por dos saltos de línea y un ECLI
    o ROJ mal formado.

  En resumen, el ámbar compara el año, el órgano, la sede y el tipo, cada uno cuando
  la cita lo nombra y se reconoce. Si la cita no nombra órgano ni tipo, basta el año. El año de un asunto del TJUE
  («C-415/11», también con guion duro) es el de su entrada: ante un `ECLI:EU:` puede
  ser anterior al del ECLI, nunca posterior.
- **Abreviaturas** con lugar, sección, sala, «núm.» o «n.º» por medio, hasta 60
  caracteres: `SAP Barcelona núm. 55/2018`, `SAP de Madrid (Sección 28.ª) 9/2021`,
  `STSJ de Andalucía (Sevilla), Sala de lo Social, 1200/2020`,
  `SAP de Santa Cruz de Tenerife 9/2021`, y el número con espacios (`STS 99 / 2021`).
  Esa búsqueda no pasa de un «de AAAA» (salvo que siga el número de la sentencia) ni de
  otra abreviatura: en «la STS de 3 de
  mayo, que confirma la SAP 5/2019» el número es de la SAP. En plural (`SSTS`, `SSTC`, `SSAP`, `AATS`…) y en listas: en `las STS 1234/2021 y
  99/2020` o `sentencias 12/2020 y 45/2021` cada número/año es una cita aparte.
  «autos» en plural no: «en los autos 123/2020» es el número del procedimiento.
- «n.º», «N.ª», «4.ª» o «Sala 1.ª» y el **punto de millar** (`1.234/2021`) no cortan
  la cita. Un **salto de línea suelto** (el de un PDF pegado) tampoco, si la cita ya
  ha empezado: entre la abreviatura, «sentencia» o «auto» y su número o fecha. Tras el
  nombre de un tribunal o un «Asunto:» de encabezado sí corta, y dos saltos seguidos
  cortan siempre.
- **Nombres desarrollados y coloquiales**: «el Tribunal Supremo…», «el Constitucional…»,
  «la sentencia del Supremo…», «el TC…», «el alto tribunal…».
- **Fechas largas**: «sentencia del Tribunal Supremo de 12 de marzo de 2019».
- **Asuntos del TJUE** (`asunto C-415/2011`) y repertorios **Aranzadi** (`RJ 2019/1234`).

La rama de nombres desarrollados existe por un fallo real: un detector que solo
reconocía las abreviaturas dejó pasar diez citas inventadas seguidas, todas escritas
en la forma coloquial que usa un modelo cuando redacta para un lector no jurista.

### Lo que deliberadamente NO marca

«mi sentencia de divorcio de 2019» es el caso del propio usuario, no una cita de
doctrina. Un año suelto solo cuenta como cita cuando aparece junto a un tribunal
nombrado.

### Lo que todavía no reconoce

Lo que detecta como cita lo marca mientras no tenga su identificador declarado, pero
hay formas que no detecta: en una lista solo separa los elementos que son número/año
(«las SSTS de 3 y 5 de mayo de 2020» es una sola cita), no separa los asuntos
acumulados del TJUE («asuntos acumulados C-1/20 y C-2/20») y no conoce los juzgados
centrales ni los tribunales militares. Además:

- En una lista solo separa los elementos unidos por coma o «y»: con «o» o «ni»
  («las STS 1/2020 o 2/2020», «ni la STS 1/2020 ni la 2/2020») solo detecta el
  primero.
- Tras una abreviatura no lee la fecha con guiones o puntos (`STS 12-5-2020`,
  `STS 12.5.2020`), ni el número que sigue a un ROJ entre paréntesis («STS (ROJ: STS
  1234/2021) 99/2020»).
- Entre la abreviatura y su número caben 60 caracteres. Si la cita va por fecha, 45
  hasta el día (60 hasta el año en la misma línea; con un salto de línea suelto antes
  del año, solo los 45 hasta el día, y solo con el año no cruza el salto). Con más, no
  la detecta: «La STSJ de Madrid, Sala de lo Contencioso-Administrativo, Sección 2.ª,
  núm. 123/2021 declara X.» y «La STS, Sala de lo Contencioso-Administrativo, Sección
  3.ª, de 3 de mayo de 2021 declara X.» no dan ninguna cita.
- Quedan en rojo aunque lleven su identificador: la cita junto a un ECLI del TJUE
  escrito sin «ECLI:» («(EU:C:2021:164)») y la cita que sigue a dos lugares («la
  Audiencia de Madrid y la de Toledo, en sentencia 5/2020»), aunque el identificador
  sea de uno de ellos.
- El ámbar no compara el órgano de un juzgado escrito en prosa («la sentencia del
  Juzgado de lo Penal 9/2021» junto a un ECLI de la AN) ni la sede escrita tras una
  coma («SAP, Madrid, 9/2021» junto a un ECLI de Barcelona).
- El lugar de un ECLI de juzgado no se separa del órgano: en `ECLI:ES:JPIB:…` no
  distingue un juzgado de primera instancia de Barcelona (`JPI` + `B`) de uno de lo
  penal de Illes Balears (`JP` + `IB`). En un ROJ sí, porque lleva espacio.
- Los códigos de sede de Ceuta (`APCE`) y Melilla (`APML`) no están contrastados con
  el CENDOJ.

Que `citasSinRespaldo` devuelva una lista vacía no prueba que el texto no cite nada:
sigue haciendo falta que lo lea una persona.

### Verificador web

Está en <https://lexarad.github.io/ecli-roj/>. En el campo de identificadores comprobados no hay prosa, así que `STS 1234/2021` se lee
como `ROJ: STS 1234/2021`. En el texto, en cambio, `STS 1234/2021` sin `ROJ:` sigue
siendo un número de sentencia: no queda respaldado aunque declares ese ROJ, y la página
lo explica junto a la cita. La biblioteca no hace esta lectura: a `citasSinRespaldo`
hay que pasarle el ROJ con su prefijo. En un navegador sin lookbehind en las
expresiones regulares (Safari anterior a 16.4) el verificador no puede funcionar y la
página lo dice en el resumen.

## Alcance

Solo jurisdicción española. No consulta ninguna base de datos: comprueba **forma** y
**respaldo**, no que la resolución exista. Para eso hace falta contrastar el
identificador contra una fuente oficial — [CENDOJ](https://www.poderjudicial.es/search/)
o el [buscador ECLI europeo](https://e-justice.europa.eu/topics/legislation-and-case-law/european-case-law-identifier-ecli-search-engine_es) — que es justo el paso que
este paquete te obliga a dar.

## Si instalaste desde GitHub antes del 15 de diciembre de 2026

La 1.0.0 es la primera versión publicada; si empiezas con ella, sáltate este apartado.
El código que hubo en GitHub hasta entonces también decía `1.0.0` en su `package.json`,
pero no llegó a publicarse como versión y se comporta de otra forma.

### Lo que deja de aceptar

- Dejan de ser ROJ válidos las leyes y referencias de repertorios privados con forma
  parecida (`RJ 2019/1234`, `Ley 39/2015`, `LO 6/1985`, `RD 1/2021`, `RDL 5/2020`), los
  tipos de tribunales no españoles (`STJUE`, `STEDH`), `SJS` (el CENDOJ usa `SJSO`) y
  los años anteriores a 1979 o posteriores al siguiente al actual.
- El respaldo es por igualdad, no por contención: una cita cuyo identificador solo
  contiene o empieza por el declarado ya no queda respaldada.
- `detectarCitas` devuelve el identificador entero cuando lleva caracteres pegados
  (`STS 1234/20212`, `ECLI:ES:TS:2021:1234-B`) en lugar de su prefijo válido, y
  esas citas quedan sin respaldo. Un ECLI mal escrito (`ECLI:ES:TS:21:1234`) también
  cuenta ya como cita sin respaldo.
- Una cita en prosa ya no abarca un ECLI o un ROJ que vaya por medio: `detectarCitas`
  devuelve dos citas donde antes devolvía una, y la que no tiene identificador
  propio queda sin respaldo.
- La forma corta sin `ROJ:` ni sede del TS, la AN, un TSJ o una AP (`STS 1234/2021`,
  `SAP 55/2018`) deja de ser un ROJ: es el número de sentencia de una cita en prosa, y
  esa cita queda sin respaldo aunque se declare `ROJ: STS 1234/2021`, que antes la
  respaldaba. Para respaldarla, el texto tiene que llevar el identificador
  (`ROJ: STS 1234/2021` o el ECLI). `STC 190/2020` y los juzgados (`SJPI 1/2020`)
  siguen siendo ROJ.

### Lo que añade o devuelve distinto

- Son nuevas `ecliDesdeRoj`, `claveResolucion` e `identificadoresEnTexto`. Un ROJ y su
  ECLI se respaldan ahora entre sí, salvo en los juzgados y en un TSJ o una Audiencia
  Provincial sin sede.
- `detectarCitas` y `citasSinRespaldo` devuelven **más citas**: plurales (`SSTS`,
  `AATS`…), «sentencia n.º 12/2020», «sentencia 1.234/2021», las partidas por un salto
  de línea suelto y las que llevan más texto entre la abreviatura y el número.
- Los **elementos de una lista** salen como citas propias y a secas: en `las STS
  1234/2021 y 99/2020`, la segunda cita es `99/2020`, sin abreviatura.
- `RE_ROJ`, `esRoj`, `parseRoj` y `normalizarIdentificador` aceptan el prefijo sin dos
  puntos (`ROJ STS 1234/2021`, como lo publica el CENDOJ), y las tres primeras, también
  la sede (`SAP M 1234/2020`). `parseRoj` la devuelve en `sede` (`null` si no la lleva).
- Una cita de `citasSinRespaldo` puede llevar la clave **`juntoA`**: una comparación
  estricta de objetos (`deepEqual` contra `{ cita, indice }`) deja de pasar en esas
  citas. Las demás siguen siendo `{ cita, indice }`.

## Tests

```bash
npm test   # node --test, sin dependencias
```

## Licencia

MIT. Extraído del verificador de citas que usa [Zertidox](https://zertidox.com) para
que ningún documento salga con una cita que nadie ha comprobado.

---

**English:** validates and detects Spanish case-law citations (ECLI, ROJ) in
LLM-generated text. The interesting part isn't validating an identifier — it's
spotting that a sentence attributes a holding to a specific ruling when no
verifiable identifier backs it. Zero dependencies, ESM, Node ≥ 18.

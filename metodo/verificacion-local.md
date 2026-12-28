# Qué significa una comprobación en Filum

La persona elige un procedimiento de confianza para comprobar una condición concreta. El motor lo ejecuta en la carpeta del proyecto. Antes de aprobar un comando revisa qué hace y con qué datos va a trabajar. Usa una copia desechable para operaciones con efectos reales.

## Un ejemplo que distingue cuatro resultados

Queremos que un saludo diga «hola». Una prueba en `saludo.test.cjs` lee el saludo del disco y lo compara con el valor esperado. En **Procedimientos de prueba** se introduce un argumento por línea.

```text
node
--test
--test-reporter=tap
saludo.test.cjs
```

| Qué se observó | Resultado |
|---|---|
| La prueba se ejecutó sobre «hola» y terminó bien | Pasó |
| Leyó «adiós» y devolvió un error | Falló |
| Se saltó la prueba, no se seleccionó un caso o falta el resumen de Node | Pendiente |
| El parche cambió el archivo que iba a juzgarlo | Pendiente. Filum conserva el cambio y evita ejecutar la prueba sustituida |

Ante una discrepancia, abre el recibo y revisa el criterio. Recupera la prueba original o elige otra que falle al introducir el error en una copia de ensayo. Revisa y guarda los procedimientos locales. El siguiente intento tendrá su propio recibo. La evidencia histórica seguirá disponible.

## Qué queda fijado

Al guardar los procedimientos, Filum calcula una huella por criterio sobre los argumentos y los archivos locales que nombran. La contrasta antes y después de cada ejecución. Al comenzar un intento conserva esas referencias y sus comandos en el directorio Git privado. Reintentar sin volver a guardar los procedimientos conserva la referencia anterior. Los procedimientos guardados por versiones anteriores deben revisarse y guardarse una vez. Los recibos ya emitidos conservan el resultado original.

En una colección descubierta por convención se incluyen archivos de pruebas y algunos manifiestos visibles para Git. Si es importante acreditar una sola ruta, usa el archivo concreto. La huella cubre archivos locales identificados, no todas las dependencias transitivas de un script, las herramientas externas ni el contenido de servicios remotos. Un cambio de archivos durante las comprobaciones puede dejar la ejecución pendiente.

Filum interpreta los resúmenes TAP y estándar de Node. Un informe ambiguo o demasiado grande para el lector de 4 MiB queda pendiente. Los casos omitidos dejan en duda el criterio completo porque el motor desconoce cuál de ellos importaba. Acota el procedimiento al comportamiento relevante. También detecta algunos informes vacíos de Rust, Go y Python. Para un comando general la señal es el código de salida que eligió su autor. Se requiere un procedimiento que realmente falle ante el defecto. Un comando que siempre acaba bien, una dependencia indirecta cambiada o una prueba superficial pueden dar una confianza injustificada.

La evidencia mide lo observado por el procedimiento en una versión concreta. La aceptación humana sigue siendo una decisión aparte.

## Cómo repetir la prueba del propio Filum

Con la aplicación compilada y Chromium disponible, ejecuta `node --test tests/ejecucion.test.mjs`. Los casos usan una carpeta Git temporal y cruzan interfaz, MCP, servidor y disco. Para usar Chrome instalado define `FILUM_CHROMIUM` con la ruta al ejecutable. El caso del botón sustituye el CLI por una respuesta controlada. Estas pruebas no califican un modelo.

## Revisar la entrega

En una sesión compartida se puede consultar `revisar_entrega` por MCP con `documento_id`, `sesion` e `intento`. La misma petición sirve en `POST /api/ejecuciones/revisar`. Por omisión compara la carpeta, lo preparado en Git y el último commit local. El campo opcional `commit` acepta su identificador completo. La consulta no prepara cambios, ejecuta pruebas ni solicita objetos remotos. La hora del contraste y la del recibo se expresan en milisegundos desde el origen Unix.

Los recibos nuevos conservan una referencia de contenido y, en los reintentos, el ID del intento previo. Requieren un documento v8 al guardar. Los dibujos anteriores siguen abriendo sin reescritura. La consulta histórica de una carpeta v7 se conserva en `contrastar_evidencia`. Cuando falta una referencia equivalente, la nueva lectura muestra el límite en vez de extender esa prueba a otro destino.

La huella v8 incluye rutas, bytes sin filtros de texto, tipo y bit de ejecución de Git. Para los enlaces se usa el destino escrito en el enlace. Incluye archivos nuevos visibles para Git. Excluye los dibujos y los archivos exportados en `.filum/ejecuciones/`. Un archivo borrado ya no participa. Si hay submódulos, conflictos, objetos ausentes, entradas sólo anunciadas con `git add -N` o lecturas inestables puede faltar una conclusión. Se comparan observaciones al inicio y al final, sin bloquear a la persona. Un cambio transitorio restaurado entre ambas puede pasar inadvertido.

El manifiesto completo queda en la copia local del intento, fuera del dibujo y de la exportación. Permite listar diferencias adicionales con los filtros del inventario. En otra copia se conserva la comparación global y el detalle de los archivos del parche. Una diferencia de contenido no indica por sí misma un fallo de comportamiento. Una coincidencia no acredita el entorno, el remoto, un despliegue o una decisión humana.

## Archivos generados por criterio

En **Detalles del acuerdo → Archivos que necesitan las pruebas**, indica una ruta por línea sólo si una comprobación depende de un archivo generado. Un ejemplo sería comparar la salida con `dist/objetivo.txt`. La misma declaración se puede proponer por MCP con `contenido.entradas`, agrupada por K1, K2 y demás criterios. Al revisar el acuerdo se muestran las rutas. Si cambias la petición o los criterios, vuelve a revisar las asociaciones.

Se admiten hasta 8 archivos por criterio y 32 por acuerdo, de hasta 16 MiB cada uno. Son archivos regulares de texto, datos, recursos web o Wasm en `dist/`, `build/`, `out/`, `generated/`, `generados/` o `target/`. Se rechazan enlaces, rutas ocultas y nombres asociados a credenciales. No declares información privada. El filtro de nombres no determina el contenido de un archivo. Las rutas y las huellas viajan con el dibujo. El contenido no se adjunta. Lo que imprime la prueba puede quedar en la evidencia local.

Filum compara la entrada antes y después del procedimiento. Una ausencia o cambio deja pendiente ese criterio. Al revisar los destinos puedes ver un árbol coincidente y, por separado, que una entrada ignorada difiere o falta en Git. Esto pide reproducir la prueba en el entorno de entrega. No prueba por sí mismo un fallo. Tampoco se inspeccionan dependencias no declaradas, herramientas, red ni variables de entorno.

## Seguir un intento desde el agente

La consulta `contexto` con alcance `cambio` busca recibos de las revisiones vinculadas al paso actual por identidad. Da prioridad a una revisión vigente con resultado. Para un resultado preciso puedes pasar `contrato_id` o `intento`. El alcance `historial` permite volver a encontrar un intento aunque se haya movido su origen. Ambos devuelven como máximo un recibo completo y seis resúmenes por página. Usa `historial.siguiente` como `desde` y conserva el ID del intento. El resumen considera todos los intentos que entran en la consulta. Las horas corresponden al reloj que generó el recibo. Si faltan o se empatan, no deduzcas un orden por el ID.

En `revisar_entrega`, la consulta se limita al contrato del intento, incluso si su ubicación cambió. Reúne el acuerdo original, las fuentes citadas, las excepciones, la revisión actualmente aprobada, las huellas del primer parche y del aplicado, los criterios que faltan y la integridad de los registros. Se marcan resultados opuestos para el mismo criterio y sello incluso si las versiones son distintas. Se distingue el subconjunto con igual referencia de código, procedimiento representado y entradas de ese criterio. Compara también los archivos previstos y los tocados. Un archivo adicional merece revisión. La comprobación es estructural y no puede juzgar si una prueba describe bien la intención humana.

## Abrir la primera diferencia

**Ver diferencia** pide una sola ruta del parche. En el MCP, repite la misma llamada a `revisar_entrega` con el campo `archivo`. Usa como `destino` una de las claves `carpeta`, `indice` o `commit`. Toma la `ruta` de sus archivos, la `huella` del destino completo y su `referencia`. En el índice la referencia es nula. Si elegiste otro commit, conserva ese parámetro. Si el destino cambió hay que leerlo de nuevo.

El campo `fragmento` compara la primera línea que difiere en dos copias identificadas por SHA-256. Busca los bytes probados en esa misma ruta de la carpeta, el índice o el commit consultado. Las líneas se numeran desde 1. Se muestran hasta 240 caracteres, con el recorte indicado. La primera diferencia puede ser un salto de línea. Una inserción puede desplazar el resto de las líneas. Esta vista no atribuye la autoría del cambio.

La lectura requiere una ruta permitida y texto UTF-8 de hasta 2 MiB. Se distinguen archivo ausente, fin del archivo y copia no disponible. Este último caso deja `distinto` sin conclusión. Los enlaces no se abren. El texto se devuelve al cliente que lo pide y queda fuera del dibujo y del resumen. Revisa el contenido de tus fuentes antes de mostrarlas.

## Qué recibe cada ejecutor

Filum fija un encargo por intento. En el chat MCP se leen fragmentos con `leer_fuente_intento` y se consulta el recibo con `consultar_ejecucion`. Los perfiles que abren la captura leen los archivos allí. Los perfiles de inferencia piden fragmentos con `leer`. Ambos tipos de perfil responden con el JSON acordado. Volver a consultar un intento mantiene el canal que lo tomó, incluso si se consulta desde otro cliente.

`guia_sha256` identifica los bytes UTF-8 del arreglo JSON compacto `[guia, consumidores, formato]`, en ese orden, sin espacios adicionales. El formato incluye las instrucciones de entrega de ese canal. Los encargos antiguos conservan su referencia externa a `consumidores.md`. Los nuevos incluyen el texto. El sello de la revisión, los permisos, el inventario, las órdenes y el resultado se comprueban por separado. La huella de la guía por sí sola no acredita que el agente haya seguido esas instrucciones.

## Execution channels

MCP chats use the snapshot tools. Terminal profiles read the snapshot locally. Inference profiles request indexed fragments with `leer`. Both kinds of profile return structured JSON. Retrieving an assignment preserves the original channel. To reproduce `guia_sha256`, hash the compact UTF-8 JSON array `[guia, consumidores, formato]` with SHA-256, in that order. Older records keep the consumer guide in a separate file. The hash covers those instructions only. Check scope, sealed revision, procedures and outcomes separately.

## ¿Qué demuestra un ejemplo exacto?

Al revisar el acuerdo, compara la entrada, la unidad y el resultado esperado. Confirma los ejemplos antes de aprobar. Si pediste diez ventanas con dos dañadas y la prueba usa kilogramos, la cobertura es parcial aunque el procedimiento termine correctamente.

Un agente puede proponer `["filum:ejemplo","registro.cjs"]` para un criterio y vincularle un escenario con su entrada y resultado en JSON. El programa debe estar en el alcance del acuerdo. Filum le entrega la entrada por la entrada estándar y compara su respuesta JSON con el valor aprobado. El comparador se queda en el motor. Autorizar pruebas para el chat deja el proyecto en espera hasta que el agente reclama el intento.

Los ejemplos exactos para JavaScript o Python y **Solo comprobar** requieren Linux con Bubblewrap y prlimit. Si falta el aislamiento, la comprobación queda pendiente. Los procedimientos ordinarios autorizados pueden escribir en tu proyecto. Lee los comandos antes de aprobarlos.

### Repetir el recorrido

Con el binario compilado, Git, Node.js y Chromium disponibles, ejecuta `FILUM_EXIGIR_AISLAMIENTO=1 node --test tests/consolidacion.test.mjs` en Linux. La prueba abre una pizarra libre, crea la primera figura y un proyecto Git local vacío, retiene el acuse de la aprobación y entrega un primer archivo por MCP. Guarda el acuerdo durante el intento y el resultado después. Vuelve a abrir el dibujo desde otro perfil.

Se ensayan tres versiones en carpetas distintas. La correcta pasa seis criterios. Al introducir un error solo en las piezas debe fallar el primer criterio y pasar el de kilogramos. Al permitir coincidencias parciales en la búsqueda exacta debe fallar el quinto y pasar el sexto. Un cliente de prueba aporta el código de las tres versiones. El ejercicio comprueba la capacidad de distinguir los resultados. La calidad de un modelo y la facilidad de uso requieren evaluaciones aparte.

## Reproduce the exact example

Check the input, unit and expected result before confirming an example. A check in kilograms gives only partial coverage for a request about individual items. An agent can propose `["filum:ejemplo","registro.cjs"]` for a scoped program with a JSON input and expected result. Filum supplies the input on stdin and compares JSON output against the approved value. Approving tests for chat waits for the agent to claim the attempt.

Exact JavaScript or Python examples and **Checks only** require Linux with Bubblewrap and prlimit. Without isolation, the check stays pending. Other authorized commands can write to your project.

After building Filum, run `FILUM_EXIGIR_AISLAMIENTO=1 node --test tests/consolidacion.test.mjs` on Linux with Git, Node.js and Chromium. Each case draws on a free board, creates an empty Git project, delays the approval acknowledgement and delivers a file over MCP. It saves the agreement and then the result, and reopens the board in a new profile. The reference program passes six checks. A count defect must fail only the first. Using a partial match for an exact lookup must fail only the fifth. A test client supplies each program. Model quality and human usability need separate evaluations.

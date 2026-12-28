# Entregar un lote

Forma {acciones:{id:{id,nombre,entrada,resultado,decisiones:[texto],fuentes:[{ruta,simbolo,linea:entero,rol}],subacciones:[id],conexiones:[{desde,hasta,etiqueta}],certeza:"observado"|"inferido",motivo}},raices:[id],cobertura:{ruta:explicacion},pendientes:[texto],resueltas:[texto],entradas:{clave_exacta:id_accion},agrupaciones:{id:motivo}}.
Cada ficha nueva exige decisiones y subacciones como listas. Si alguna está vacía usa []. Ejemplo de una única raíz en fase fuentes, sin copiar el contenido del ejemplo a otra aplicación.

```json
{"acciones":{"abrir":{"id":"abrir","nombre":"Abrir la ventana","entrada":"Se pulsa Abrir","resultado":"Se ve la ventana","decisiones":[],"subacciones":[],"fuentes":[{"ruta":"vista.js","simbolo":"abrir","linea":2,"rol":"responsable"}],"certeza":"observado"}},"raices":["abrir"],"responsabilidades":[{"id":"ventanas","nombre":"Ver ventanas","proposito":"Mostrar el contenido","acciones":["abrir"]}],"cobertura":{"vista.js":"Abre la ventana"}}
```

En la fase fuentes lee los archivos del lote y entrega acciones, cobertura y dudas. Deja entradas vacío. En la fase entradas usa como claves únicamente las cadenas literales de entradas_pendientes, incluyendo archivo, verbo HTTP y ruta. Cada valor es el ID de una ficha. En la fase decisiones indica cuáles dudas resolviste y la fuente que sustenta la respuesta.

En la fase portada usa las claves de agrupaciones_pendientes como IDs y sus valores como rutas HTTP. Para cada grupo, desglosa cada ficha que combine intenciones independientes en subacciones navegables con un resultado cada una.
Separa también por gesto de interfaz y usa un nombre breve de producto.
Conserva la identidad de la ficha anterior como padre, enlaza las nuevas subacciones y reasigna entradas.
Solo si son distintas entradas al mismo resultado documenta en agrupaciones:{id:motivo} por qué se agrupan.
Sigue la entrada del usuario hasta el efecto, distingue alternativas parecidas, registra pruebas integrales que activen el mismo gesto desde la interfaz, incluyendo variantes de tamaño o concurrencia.
Al terminar los archivos, verifica las preguntas pendientes, incluye su texto exacto en resueltas cuando el código lo acredite y vincula cada clave de entradas_pendientes con su acción por ID.
Entrega fichas completas con todos los interiores referenciados y líneas reales.
Explica todos los archivos del lote.
Usa IDs existentes cuando corresponda.

Usa documento_id, version y lote_id de la última consulta mapear_repo. Al reenviar ese mismo lote, conserva su contenido exacto.

En Codex, contenido se transmite como texto JSON. La respuesta de recepción confirma el lote. Tras un error de validación puedes corregirlo con el mismo lote_id, porque aún no fue incorporado.

## Campos del mapa navegable

Incluye un propósito breve en cada ficha y conserva sus campos de cobertura. Para el comportamiento que se puede recorrer, entrega `flujo` con `inicio`, `pasos` y `relaciones`. Cada paso tiene `id`, `nombre` y `tipo` (accion, decision o resultado). `regla` contiene los detalles opcionales. Si el paso abre una acción que ya tiene ficha, `accion` contiene su ID canónico.

Cada relación contiene `id`, `desde`, `hasta`, `tipo` (secuencia, uso o pertenencia), `etiqueta` y `fuentes`. Usa una fuente con ruta relativa, símbolo, línea y rol por cada afirmación observada. Para una decisión, especifica las salidas de secuencia, por ejemplo «Disponible» y «Agotado». Un resultado de error tiene tanta importancia como el éxito. Una regla que solo describe una propiedad puede quedarse en la ficha. No transformes una lista de reglas en una secuencia.

En el nivel del lote, `responsabilidades` agrupa acciones por ID: cada grupo tiene `id`, `nombre`, `proposito` y `acciones`. Asigna cada raíz a una responsabilidad; los interiores se recuperan a través de sus acciones. El campo `relaciones` del lote expresa las relaciones acreditadas entre IDs canónicos de acciones. Se pueden agrupar visualmente sin perder sus fuentes. En la síntesis final, comprueba que se alcanza el primer paso, cada pregunta tiene alternativas explicables y que es posible seguirlas hasta el efecto. Conserva lo incierto en pendientes.
En la fase sintesis, lee sintesis_pendiente y fichas_sintesis. Conecta la portada y repara las citas caducadas señaladas. Usa los IDs de las fichas ya entregadas. La pizarra pide el desglose después, una acción por lote. Resuelve las preguntas que puedas acreditar y deja abiertas las demás.
Al refrescar, una huella distinta exige contrastar el código. Si confirmas que una relación global dejó de existir, entrega su ID en retirar_relaciones. Las relaciones vigentes conservan sus IDs y fuentes.

## Ejemplo de decisión y comprobación de lectura

Supón que una reserva consulta el inventario, devuelve «En espera» cuando la cantidad es cero y en el resto de los casos descuenta una unidad y confirma. En el flujo, «¿Hay cero unidades?» tiene una salida «Cero» hasta «Dejar en espera» y otra «Cantidad distinta de cero» hasta «Descontar una unidad». Esta última continúa a «Confirmar reserva». Si la fuente compara con cero, afirmar que exige una cantidad positiva requeriría otra comprobación.

Al acreditar «Cero», cita la comparación y el retorno del aviso. Ensaya la pregunta «¿Qué ve alguien que reserva la última unidad disponible?» con una unidad como entrada. Debe poder seguir el descuento y la confirmación. Un dibujo con solo «Entrada» y «Resultado» y una nota que menciona el inventario todavía no responde esa pregunta. Conserva como pendientes las decisiones que siguen únicamente en prosa. Para una condición comprobada como descriptiva, conserva el dato en la entrada, el resultado o la regla pertinente.

En cada cita usa como línea la instrucción que compara, devuelve o produce el efecto. Abre esa línea y lee lo que quedaría resaltado. Si solo identifica la declaración de la función, localiza la instrucción y corrige la cita antes de entregar. Usa los roles responsable, consumidor o prueba.

Para acciones iniciadas desde la interfaz, `controles` es una lista opcional de etiquetas literales observadas del mismo control. Una transición a otro recorrido usa el ID canónico en `flujo.pasos[].accion`. Si la petición devuelve trabajo en curso, documenta el mecanismo que lleva su resultado hasta la pantalla.

En las actualizaciones, `actualizacion.cambios` distingue archivos nuevos, modificados y eliminados desde el inventario anterior. `en_diff_git` indica si la ruta también difiere del commit de partida (null si esa base Git no está disponible). `acciones` contiene IDs previos que corresponde contrastar. Reutiliza los IDs vigentes al entregar las fichas y conserva la cobertura de los archivos ajenos al lote.

Una ficha admite `resumen: {entrada: string, resultado: string}` y `ejemplo: string` opcionales. Un resumen puede constituir toda la vista de una acción simple. Mantén también los campos completos de entrada y resultado y sus fuentes. La presencia de un ejemplo documentado no convierte ese caso en una salida general. Solo usa secuencia para transiciones observadas.

### Ejemplo de una alternativa sin cambio

En el paso `comparar` usa un nombre como «¿Cambió el contenido?». La regla puede precisar la igualdad que realmente usa el código. En la rama de igualdad, el paso de resultado puede llamarse «Conservar la vista actual». Una fuente de lote se expresa como `{"ruta":"visor.ts","linea":18,"rol":"responsable","simbolo":"actualizarVista"}`. Filum asigna la huella al incorporarla.

- `flujo.lectura` contiene IDs del camino principal en orden. Cada ancla usa `paso.actor` y `paso.fuentes`. Para un lector, «Pizarra · Consultar el avance» permite abrir el paso y encontrar el símbolo `seguirMapa`.
- `flujo.desenlaces` contiene objetos como `{"clase":"sin_cambio","condicion":"El contenido recibido coincide con la vista","paso":"conservar","fuentes":[…]}`. La clase admite `efecto`, `error` y `sin_cambio`. El paso debe ser un resultado alcanzable o un destino externo alcanzable de la secuencia. Si falta la transición, omite el paso y conserva la cita de la condición que necesita investigación.
- Comprueba en el código si el efecto se observa sólo mientras sigue abierto el mismo documento, si hay un caso equivalente, y qué hace quien recibe un error. Da una salida a cada alternativa observada. En acciones simples usa una ficha breve.

### Lote de profundidad

Devuelve exclusivamente `{"acciones":{"ID":{"profundidad":{...}}},"cobertura":{}}` reemplazando ID por accion_pendiente. Se conservan los campos omitidos de ficha_pendiente. Puedes actualizar decisiones, flujo, fuentes, entrada, resultado y resumen. Conserva cada nota previa de la ficha. Escribe cada condición nueva una vez como regla del paso de decisión que muestra sus alternativas. Para una respuesta lineal usa por ejemplo `{"tipo":"lineal","actor":"Navegador"}`; para un recurso documental usa tipo documental. Clasifica notas puramente descriptivas copiándolas literalmente en propiedades. Para un recorrido, incorpora el flujo completo dentro de la ficha y usa por ejemplo `{"tipo":"recorrido","actor":"Persona","condiciones":{"¿Cambió la rama?":"comparar"},"limites":[{"desde":"comparar","salida":"Rama desconocida","pregunta":"¿Dónde se consume el rechazo?"}]}`. Cada condición textual en decisiones corresponde a un ID distinto de decisión en condiciones. Cada decisión tiene regla y al menos dos salidas con nombres distintos. Todos los pasos necesitan actor y fuente; cada secuencia y desenlace necesita fuente. Los desenlaces conocidos nombran su paso de resultado. Para una salida desconocida utiliza limites y omite ese desenlace. Añade en disparadores solo IDs de pasos que empiezan por un evento independiente. lectura sigue un camino dirigido desde inicio.

En una ficha con ramas, `flujo` y `profundidad` son campos hermanos dentro de la misma acción. En una acción que siempre devuelve el mismo valor basta la ficha lineal. Si una prueba externa compara ese valor, el resultado de la comparación pertenece a la prueba. No añadas una bifurcación al programa salvo que el código la tenga.

En profundidad, copia literalmente una pregunta previa en limites[].pregunta si corresponde a esa salida. En la fase decisiones, resueltas contiene las preguntas contestadas. Para una duda general cuyo código no está en el inventario, entrega acciones y cobertura vacíos y preguntas_abiertas con objetos {pregunta,accion_id,fuentes}. Copia la pregunta literal y cita el último punto observado de la acción revisada. La pregunta queda visible al finalizar como mapa parcial.

La pizarra conserva las notas previas. Para una decisión descubierta durante el desglose puede tomar la regla del propio paso como nota si carece de vínculo explícito. Las condiciones de la portada se cotejan también cuando el parche omite decisiones.

Un límite identifica una continuación del algoritmo. Si la duda se refiere al texto visible de un control, un nombre o un origen documental, regístrala como pregunta general con fuente en la fase de cierre. Para una acción con condiciones nuevas y sin notas previas puedes omitir decisiones, condiciones y propiedades del parche. El taller obtiene las condiciones de los pasos dibujados.

## Palabras del pizarrón

En profundidad puedes añadir a la ficha `textos`, un objeto por identidad. Las claves admitidas son `accion`, `paso:<id>` y `relacion:<id>` del flujo de esta ficha. Filum calcula la huella sobre la ficha acreditada. Nunca edites `lenguaje` directamente. Omite claves donde la lectura original ya sea clara. Conserva la regla técnica completa aunque cambie el rótulo.

Para una reserva cuya fuente comprueba exactamente cero y la deja pendiente, una traducción posible sería la siguiente.

```json
{"textos":{"paso:stock":{"nombre":"¿Quedan cero unidades?","explicacion":"El inventario comprueba la cantidad antes de reservar.","alias":["existencias"]},"relacion:sin-stock":{"nombre":"Cero unidades","explicacion":"La reserva queda en espera y no se descuenta nada."}}}
```

Prefiere rótulos de una o dos líneas. El máximo es 120 caracteres, con explicación hasta 1000 y hasta 16 alias de 120 caracteres cada uno. Al cambiar una condición, vuelve a comprobar el texto que la explica.

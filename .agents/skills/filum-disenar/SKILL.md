---
name: filum-disenar
description: Explain or design an action in Filum. Comprender una acción de software o diseñar un cambio con la persona que usa Filum. Sirve para localizar consumidores, dibujar el recorrido y resolver decisiones de arquitectura antes de especificar.
---

# Diseñar una acción

[English guide](en.md) · En una pizarra usa `contexto.idioma`. Conserva nombres existentes, citas, código, IDs y campos del protocolo.

Cuando exista un recorrido, empieza por la decisión que la persona está explorando. Lee los ID y las etiquetas de las últimas visitas, incluidas las vueltas a una misma pregunta. Explica qué condición permite salir del bucle, qué cambia con cada paso y qué ocurre si falta esa salida. Si el principio se recortó, evita inventarlo. El recorrido muestra lo que se ensayó en el pizarrón. Para afirmar qué hizo el programa hace falta observarlo.

Si `recorrido.ciclo` está presente, distingue posibilidades de visitas. Usa la conexión y el destino por ID. Comprueba qué actualiza el paso antes de volver a la pregunta. Si `puede_volver` es cierto y `vuelve_sin_otra_eleccion` es falso, explica qué decisión intermedia permite regresar. Salir de ese ciclo puede llevar a otro. Si `sin_salida_en_este_nivel` es cierto, describe el límite del dibujo y contrasta la fuente antes de concluir algo sobre el programa. Si faltan opciones, pide el detalle del paso.

Si hay una referencia, lee desde qué visita se tomó. Compara la primera salida diferente, quién intervino en cada camino y la consecuencia que cambia o se conserva. Dos vueltas pueden acabar en la misma caja después de trabajo adicional. Dos cajas con el mismo nombre pueden tener efectos distintos. Usa sus identidades y reglas para explicarlo. En una solicitud de cambio, la ruta activa ubica la intención y la anterior ayuda a plantear qué conservar. Ninguna de ellas amplía el alcance autorizado.

Empieza por la pregunta de la persona. Si llega con un diseño libre, conserva sus pasos y términos. En modo asistido, pide solo el dato que pueda cambiar la decisión. Una petición de explicación puede terminar en el chat. Cuando se esté diseñando en el proyecto, registra el resultado en la [ficha de acción](../../../metodo/plantillas/accion.md).

En un repo heredado, identifica el checkout y la rama y busca una entrada reconocible para el usuario. Sigue el recorrido hasta el efecto visible. Abre los consumidores del componente que se quiere cambiar. En un proyecto nuevo, describe disparador, decisiones y salidas con el usuario. Un boceto en Markdown es suficiente.

Distingue qué viste en el código, qué observaste al ejecutarlo y qué dedujiste. Vincula las fuentes con rutas relativas al repo. Si nadie registró el porqué, deja ese espacio vacío. Etiqueta como hipótesis cualquier motivo reconstruido. Guarda las preguntas pendientes en la acción para que la siguiente sesión pueda encontrarlas.

Cuando una elección tenga consecuencias para quien usa el sistema, compáralas en sus términos y pídele que decida. [Preguntas de arquitectura](references/arquitectura.md) ayuda con compatibilidad, estado y fallos. Para un ajuste trivial suele bastar localizarlo y explicar qué cambiará. El cierre es un recorrido que la persona pueda explicar y una decisión preparada para especificar.

En una pizarra abierta, parte de `contexto` con `alcance: "cambio"`. Lee el archivo, el origen y sus salidas. En un repo usa `localizar_cambio` para contrastar el comportamiento actual. En un dibujo propio conserva lo que la persona diseñó. Para preparar un encargo usa `proponer_contrato` con la sesión y versión leídas, la petición y un ID de operación. Repite ese ID si se interrumpe la entrega y confirma el borrador en contexto. `proponer` modifica el dibujo en memoria y se utiliza cuando la persona pide dibujar.

## Consultar un mapa grande

Empieza por `contexto` con `alcance="orientacion"`. Usa su documento_id y version en `buscar_en_mapa` con `compacto=true`. Prueba primero la frase que vio la persona. Si solo hay menciones, contrasta alternativas. Una búsqueda compacta destaca la cita que coincide con el símbolo o la ruta. Antes de concluir, comprueba la condición que produce el efecto y la vigencia de la fuente. Que una opción aparezca primero no resuelve una ambigüedad. Si aparecen sugerencias, prueba por separado las palabras pertinentes. Profundiza con `detalle_mapa` por accion_id y elemento_id, también para una flecha. Pide la página siguiente con `desde` si aún falta evidencia. Relee el contexto si cambió la versión. Pregunta por el resultado deseado. Usa el rótulo visible para hablar con la persona y conserva por separado el identificador y la regla exacta.

## Un diseño sobre código existente

Consulta `capa` y `bloqueado` en la orientación. Si la persona pide ver lo que ocurre, usa el recorrido observado y señala su rama. Si pide dibujar un cambio en una acción mapeada, `proponer` trabaja en su propuesta. Mantén los IDs al corregir un paso y recupera la versión nueva antes de otro envío. Ante un bloqueo, explica qué diferencia queda por revisar. La vista de comparación es de lectura.

Para pasar a un contrato, contrasta `origen` con `diseno` en el contexto de cambio. Conserva el comportamiento anterior y los consumidores que deben seguir funcionando. Un paso propuesto no recibe una cita de implementación hasta que una fuente lo sustenta.

---
name: filum-especificar
description: Draft or review a Filum agreement. Preparar o revisar el contrato versionado de una etapa de Filum a partir de una decisión de diseño. Úsala también para registrar una aprobación humana de una revisión identificable.
---

# Especificar un encargo

[English guide](en.md) · En una pizarra usa `contexto.idioma`. Conserva nombres existentes, citas, código, IDs y campos del protocolo.

Si el contexto incluye un recorrido simulado, identifica el paso actual, por qué salida llegó la persona y si ya lo visitó antes. Si faltan las primeras visitas, limita tu afirmación al tramo visible. El camino orienta el cambio. Para determinar el comportamiento vigente contrasta las fuentes y conserva las demás salidas acordadas. La simulación no es evidencia de ejecución.

Abre el [formato del registro](../../../metodo/registro.md), el índice del proyecto y las acciones afectadas. Expresa la regla, el límite de la etapa y el comportamiento anterior que tiene que seguir funcionando. Para cada criterio, describe una entrada, un resultado observable y cómo se comprobaría. Una etapa pequeña puede requerir un solo criterio.

Usa la [plantilla del contrato](../../../metodo/plantillas/contrato.md). Para revisar algo ya aprobado, abre una nueva revisión en borrador y conserva las anteriores. Ejecuta `python3 metodo/comprobar.py`. Al presentar la propuesta, explica su efecto y deja en la respuesta el enlace, el ID, la revisión y el SHA-256 completo que mostró el comprobador. Así se puede recuperar exactamente qué texto vio la persona. Una contradicción material se resuelve en su acción antes de aprobar.

Solo la decisión explícita de la persona autoriza registrar la aprobación. Compara la huella presentada con la actual. Si coinciden, actualiza juntos el sello y el puntero vigente según el formato. «Aprueba esa revisión y ejecútala» puede cubrir ambos pasos sin que la persona repita la huella. Si al retomar se refiere a un borrador anterior y su contenido cambió o no puedes identificar qué vio, presenta la propuesta actual con su huella y deja la decisión abierta. Entrega ID, revisión, estado y archivo para la sesión siguiente.

En el pizarrón el archivo abierto es el registro de ese dibujo. Desde el chat usa `contexto` con `alcance: "cambio"`. Para una corrección conserva el ID del contrato y envía el contenido completo con `proponer_contrato`. Registra fase, etapa, el comportamiento que se conserva y criterios observables. Si cambian las ramas, `salidas` contiene todas las salidas propuestas del primer origen, con su etiqueta y su resultado. Un `destino_id` reutiliza una caja. Para cambios de texto se omite `salidas`.

Con `revisar_contrato` puedes leer el texto exacto y su SHA-256. Solicita su aprobación interactiva únicamente cuando la persona lo pida. Si el cliente carece de formulario, la herramienta lleva la revisión a su pizarrón. Confirma en contexto la revisión vigente y distingue el acuerdo por implementar del comportamiento observado. La persona guarda el archivo explícitamente.

Al retomar una copia, consulta de nuevo el nombre del archivo y su sesión. Si el paso desapareció, recupera el acuerdo por su ID en `indice_contratos`. Puedes corregir el texto con ese ID. Para trasladar el origen, pide que se seleccione el elemento que lo reemplaza y usa `reubicar: true`. Un archivo abierto fuera de Git conserva las citas guardadas. `repositorio_disponible` indica si se pueden contrastar con la copia de trabajo.

## Acordar con quien diseña

Nombra el paso como aparece en el dibujo. Redacta cada criterio desde una situación concreta hasta una consecuencia que la persona reconozca. Por ejemplo, «Si la dirección son espacios, vuelve a pedir los datos». Separa la regla que cambia de los caminos que deben seguir funcionando. Una frase por criterio. El panel asigna sus números.

Deja las rutas, símbolos y órdenes en «Alcance técnico» y en los procedimientos. Asocia cada prueba a su criterio y comprueba si fallaría al romper solo ese comportamiento. Si aún no hay una prueba adecuada, conserva el criterio sin procedimiento y explica el límite. Una predicción sobre una prueba futura no es un resultado. Antes de ejecutar, distingue la revisión del acuerdo, el permiso sobre la copia local y la aceptación final.

## Consultar un mapa grande

Empieza por `contexto` con `alcance="orientacion"`. Usa su documento_id y version en `buscar_en_mapa` con `compacto=true`. Prueba primero la frase que vio la persona. Si solo hay menciones, contrasta alternativas. Profundiza con `detalle_mapa` por accion_id y elemento_id, también para una flecha. Pide la página siguiente con `desde` si aún falta evidencia. Relee el contexto si cambió la versión. Lleva al contrato el origen seleccionado. Contrasta consumidores y salidas antes de decidir el alcance técnico.

## Del bloque al cambio

La selección indica dónde comenzó la pregunta. Si la capa es propuesta, compara el diseño con el origen observado y describe la diferencia de comportamiento. Una caja nueva sólo acredita una intención. Si se perdió un paso, conserva la pregunta en su acción.

1. En `contexto(alcance="cambio")` lee el origen, su diseño y `impacto_sugerido`. Contrasta citas y consumidores con `localizar_cambio` y el código disponible. La etiqueta visible puede ser una explicación del símbolo.
2. Por cada ruta pertinente incluye en `contenido.impacto` una sola fila con `ruta` relativa, `uso` y `razon`. Usa `modificar` cuando puedas explicar el cambio, `comprobar` para consumidores y pruebas, y `revisar` ante una dependencia incierta. Si un archivo cumple dos funciones, explica ambas en la razón. Los indicios técnicos no requieren que la persona diseñe las pruebas.
3. Muestra el resultado esperado y qué se conserva. Pregunta sólo cuando la alternativa afecte a la persona. Sella los criterios y procedimientos revisados. Un cambio de intención exige volver a contrastar el alcance antes de ejecutar.

## Entradas de una prueba

Si un criterio lee un archivo generado fuera del inventario, sigue la lectura en el programa de prueba. En `proponer_contrato` puedes incluir `contenido.entradas` con la lista de rutas por criterio, por ejemplo `{"K2":["dist/objetivo.txt"]}`. Al preparar el acuerdo desde el botón, la lista va dentro de la misma fila que el procedimiento. Usa archivos concretos sin secretos. Nunca propongas copiar variables de entorno, credenciales ni archivos de la máquina al dibujo. Si no puedes justificar una entrada, deja la lista vacía. Si cambia un criterio o su procedimiento, revisa esa relación antes de volver a sellarlo.

## Si el cambio se pidió desde el chat

En una sesión de Filum usa su MCP. Conserva documento, selección y sesión. No abras otra pizarra, manejes la interfaz ni escribas en la copia por fuera. Si el usuario dice «repara esto», identifica primero qué falla y qué resultado espera. Propón en el mismo origen una condición que reproduzca el fallo y otra que deba conservarse. Si hace falta el servicio real y sólo hay una simulación, déjalo explícito en el acuerdo.

Lee `control` en cada respuesta. `en_entrega` es un acuse. Espera a encontrar la revisión por su ID en el contexto actualizado. Si faltan fuentes, pide vincular la carpeta. Con `revisar_contrato` lee qué falta o muestra la revisión a la persona. Un borrador, un permiso de trabajo o el texto que tú mismo enviaste no permiten programar. Detente. Si la persona pide ejecutar, vuelve a comprobar revisión vigente, destino y encargo según filum-ejecutar.

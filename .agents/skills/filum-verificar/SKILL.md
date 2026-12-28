---
name: filum-verificar
description: Verify a Filum change or explain its evidence. Contrastar una revisión de contrato Filum con el código probado, ejecutar sus casos y leer o registrar evidencia por criterio, commit y aceptación humana.
---

# Verificar y recuperar evidencia

[English guide](en.md) · En una pizarra usa `contexto.idioma`. Conserva nombres existentes, citas, código, IDs y campos del protocolo.

Identifica si la persona pidió consultar evidencia existente o realizar pruebas nuevas. En una consulta, lee el [registro](../../../metodo/registro.md), ejecuta `python3 metodo/comprobar.py` y devuelve qué revisión y código respaldan los resultados. Al comparar un candidato explícito utiliza su SHA completo con `--commit`.

Para probar, recupera la revisión aprobada, su sello, los criterios y el diff del candidato. Ejercita el cambio y sus consumidores pertinentes por sus entradas normales. Cuando sirva para distinguir la conducta nueva, comprueba que el caso detectaba el problema inicial. Una revisión de estructura o rendimiento necesita una observación acorde a esa afirmación.

Antes de dar por buena la salida, verifica que el caso se ejecutó, que el parche no sustituyó el procedimiento y que el resultado persiste fuera de la interfaz. Para una escritura, relee el destino y los datos que debían conservarse. Para un fallo recuperable, provoca el fallo en una copia temporal, reintenta por el mismo control y contrasta el estado final. Registra pruebas omitidas, filtros vacíos y cambios del verificador como pendientes hasta disponer de evidencia independiente. Un código de salida por sí solo no establece qué comportamiento se observó.

Atribuye cada resultado al código efectivamente usado. Un árbol con cambios locales se registra como tal. Identifica versión del verificador si puede afectar el resultado y guarda comando, salida y detalle por criterio. Conserva también fallos y casos pendientes. Antes de cerrar, comprueba el recibo y muestra por separado la aceptación humana. Una ejecución verde no expresa por sí sola esa decisión.

Si se aprobó otra revisión o cambió el candidato, identifica qué acreditaba el resultado anterior. Al explicarlo, distingue el commit probado del commit posterior que publicó el informe. Deja a una sesión nueva las rutas relativas necesarias para recuperar la evidencia.

## Consultar un mapa grande

Empieza por `contexto` con `alcance="orientacion"`. Usa su documento_id y version en `buscar_en_mapa` con `compacto=true`. Prueba primero la frase que vio la persona. Si solo hay menciones, contrasta alternativas. Profundiza con `detalle_mapa` por accion_id y elemento_id, también para una flecha. Pide la página siguiente con `desde` si aún falta evidencia. Relee el contexto si cambió la versión. Verifica con el consumidor y la versión probada. Las citas del mapa ayudan a localizar una comprobación y por sí solas no prueban que pasó.

## Cuando una persona podría ver un falso éxito

Expresa antes del cambio una condición que haría fallar tu verificador. Ejecuta el gesto real y observa también lo que consume el resultado. Para una interfaz, localiza el control por rol y nombre accesible y comprueba que sigue siendo operable tras el fallo. Para persistencia, compara los bytes anteriores y posteriores, la identidad y las modificaciones que siguen en memoria. En la rama de error exige la ausencia del efecto que se debía evitar.

Ejemplo de la pizarra. En dos sesiones temporales abre el mismo documento. Guarda un cambio en la primera y otro distinto en la segunda. Comprueba el conflicto real, el nombre «Reintentar guardado», la integridad de la primera versión y el contenido de la copia de la segunda. Repite cambiando de rama. La respuesta esperada aquí es volver a la rama original. En Filum se puede repetir con `node --test tests/recuperar-guardado.test.mjs` después de compilar.

Distingue una respuesta HTTP preparada para aislar la vista de una colisión real del servidor. Si el único síntoma cambia de texto pero el control conserva su nombre anterior, el criterio de recuperación sigue fallando. Conserva el primer fallo, el procedimiento y el alcance de la comprobación.

## ¿Qué recibiría otra persona?

1. Con el paso seleccionado lee `contexto(alcance="cambio")`. Para verificar un intento citado, pásalo como `intento`. Se devuelve a lo sumo un recibo completo. Si el acuerdo cambió de paso, usa `alcance="historial"` y filtra por `contrato_id`. Los resúmenes siguientes se piden con `desde=historial.siguiente`. Un identificador aleatorio no da el orden.
2. Llama a `revisar_entrega` con documento_id, sesion e intento. Si se pide un commit local concreto envía su SHA completo. Identifica la revisión vigente, la que se probó, el motivo y la excepción que importa. Comprueba si un intento posterior, otro resultado o un cambio imprevisto condicionan tu explicación.
3. Para una consulta breve, `contrastar_evidencia` distingue `resultado_original`, `material_local.estado`, `exportacion.estado` y `primera_diferencia`. `vigente` solo indica coincidencia de la copia y las entradas. Revisa `avisos` incluso cuando coinciden. Nombra el destino. Distingue la coincidencia de los archivos, las entradas generadas y el resultado original de **cada** criterio. Un criterio omitido está pendiente. Una copia distinta requiere comprobarla. Una exportación ausente no borra el resultado original. Si el informe local o exportado cambió, nombra el problema y evita certificar la entrega.
4. Explica qué se conserva, qué falta y dónde mirarlo. Indica el archivo y el procedimiento si están identificados. Vuelve a consultar si cambió el destino. No atribuyas al commit una prueba que sólo se hizo en la carpeta. Esta lectura no conoce el remoto, el despliegue ni la aceptación que no se registró.

Si te piden dónde difiere el cambio, elige una ruta de `destinos[destino].archivos`. Repite `revisar_entrega` con los parámetros anteriores y `archivo` con `destino`, `ruta`, `huella` y `referencia` del destino recién consultado. Cita la primera línea distinta con su versión. Si falta el original o cambió la referencia, explica el límite. Evita copiar líneas sensibles al resumen.

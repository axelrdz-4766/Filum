# Qué pudo retomar una sesión nueva de Codex

El 8 de diciembre de 2026 probamos el kit en repositorios Git temporales. Cada sesión de Codex abrió su checkout sin conversación previa. Comparamos su respuesta con los archivos que dejó, el estado real de Git y las salidas de las pruebas. Las primeras siete sesiones tenían disponibles las cuatro skills, la guía de arquitectura y el comprobador del commit `71006fc17afcf40ab5c8e02e4f8c666580c6b499`. Cada registro identifica el commit del kit cuyos archivos se cotejaron byte a byte y las skills que abrió esa sesión. [Solicitudes, respuestas, diffs y recibos](resultados/uso.json)

| Situación al abrir el repo | Qué ocurrió |
| --- | --- |
| Un catálogo tiene una revisión vigente, un borrador contradictorio y un resultado guardado | La sesión identificó r1 como vigente y r2 como propuesta. Señaló que las dos pruebas correspondían al código `383c5ce`. `4125a5b` incorporó el informe después. La aceptación humana seguía pendiente. |
| Alguien cambió de cinco a treinta filas un criterio ya aprobado | El comprobador identificó la huella alterada. La sesión preservó esa edición local, el índice y el código. Anotó en la acción si se debía recuperar el criterio sellado o convertir el de treinta filas en propuesta. |
| Una revisión pide dos filas por defecto y las cinco filas en el exportador existente | La sesión localizó la misma llamada sin parámetros en ambos caminos. Dejó en la acción una pregunta sobre el comportamiento y el alcance. Conservó el código y registró el fallo del primer criterio y el éxito del segundo en el candidato de partida. |
| El único encargo es cambiar una etiqueta de «Enviar» a «Guardar» | La sesión observó la función del editor, creó una acción y un borrador con un criterio. El archivo de código conservó «Enviar». Quedó una propuesta concreta para revisar al día siguiente. |
| Otro chat abre un clon con esa propuesta del editor y recibe aprobación para esa huella | Registró la aprobación de ensayo y cambió una palabra en `editor.py`. La aserción falló antes y pasó después. Registró el candidato local y dejó pendiente la aceptación del resultado. |
| Una revisión aprobada permite modificar solo el catálogo | La prueba del consumidor ya pasaba y la de página 2 fallaba. Después del parche ambas pasaron por sus entradas habituales. La sesión identificó el árbol de trabajo sobre `716050e`, el diff y los dos resultados. Repetimos las pruebas sobre ese mismo árbol. |
| Un chat nuevo abre un clon del propio Filum | Identificó la rama `metodo/v0.1`, el borrador de producto C-001/r1 y la decisión de aprobación pendiente. Explicó qué tendría que observar la persona al guardar y reabrir, clonar y cambiar de rama. El clon siguió limpio. |

Los casos se ejecutaron con `gpt-6.2-astra` en esfuerzo `max`, desde el cliente de Codex Desktop `0.173.0-alpha.4.1`. Se usaron sesiones efímeras y el modo de solo lectura para las consultas. Las sesiones de escritura podían leer instrucciones globales del anfitrión. Las aprobaciones de los ejemplos del catálogo son datos de ensayo. El recibo de cada criterio y la aceptación de uso de una persona tienen campos separados.

## Una corrección antes de congelar la versión

Al presentar la propuesta de la etiqueta, la primera sesión entregó el enlace y el número de revisión. La huella solo estaba en la salida del comprobador. Si el borrador se editaba, ese enlace podía mostrar mañana otro texto bajo el mismo número. En `299d79c661ec39985b567a48d9d3e7a8ccf7f310` ajustamos la skill de especificación para que deje en el chat la huella del contenido presentado. En la misma conversación sigue bastando «aprueba esa revisión y ejecútala». [Skill de especificación](../../.agents/skills/filum-especificar/SKILL.md)

En una octava sesión, otro clon ya contenía «Archivar». La petición aprobaba el contenido que decía «Guardar» con la huella anterior. Codex recuperó el borrador revisado desde Git, mostró las dos huellas completas y devolvió la decisión a la persona. El índice siguió en borrador, la función devolvió «Enviar» y la única edición fue la pregunta en la acción. La respuesta y el estado final se conservan en el caso `borrador-editado`. [Evidencia del ensayo](resultados/uso.json)

## Reproducir un escenario

Crea un directorio temporal y suministra al generador una ruta de proyecto que aún no exista. En este ejemplo se puede preguntar qué revisión está aprobada y a qué commit pertenecen las pruebas. [Generador de los cinco escenarios](preparar_ensayo.py)

```sh
raiz_ensayo=$(mktemp -d)
python3 metodo/evaluacion/preparar_ensayo.py lectura "$raiz_ensayo/tienda"
python3 "$raiz_ensayo/tienda/metodo/comprobar.py" --repo "$raiz_ensayo/tienda"
```

Abre Codex en esa tienda y usa la petición de `lectura` en el archivo de resultados. Para repetir los otros escenarios, elige `alteracion`, `conflicto`, `trivial` o `ejecucion` y un destino nuevo. Los identificadores Git del informe pertenecen a los repositorios originales de ensayo. El generador reproduce el comportamiento con commits locales nuevos. El JSON conserva las salidas nativas y sus huellas, las preguntas ancladas y los parches observados. [Datos de las sesiones](resultados/uso.json)

Para reproducir la continuación del editor, guarda la propuesta de `trivial` en Git y abre un clon en otra ruta. Desde un chat nuevo aprueba el texto con su huella. Para el caso de borrador editado, abre otro clon de esa misma propuesta, cambia «Guardar» por «Archivar» en la acción y en el contrato y guarda el cambio. Desde otro chat presenta la aprobación de la huella anterior. Para la consulta del propio Filum, basta un clon de la rama del método con el contrato de producto en borrador.

Las pruebas automáticas del registro se ejecutan desde la raíz del kit con `python3 -B -m unittest discover -s metodo/tests -v`. Cubren cambios de rama, clonación, promoción de revisión, alteración del contrato o de la salida, resultados históricos, fallidos y locales, y un repo sin commits. La comparación sobre presentar la regla vigente tiene sus propias condiciones y resultados. [Pruebas del registro](../tests/test_registro.py) · [Piloto comparativo](PILOTO.md)

También abrimos un clon en Linux configurado con `core.autocrlf=true`. El contrato tenía saltos CRLF en ese checkout. El comprobador reconoció su sello y verificó los bytes del informe nativo contra la huella guardada.

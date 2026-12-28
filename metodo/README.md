# Usar el método Filum 0.1.0

Para trabajar hoy bastan un repositorio Git local, Python 3.9 o posterior y Codex con las skills del proyecto. Tú decides qué cambio tiene sentido. El agente conserva esa decisión y devuelve una prueba que otra sesión pueda encontrar.

## Primera sesión

Abre Codex en la raíz de este checkout. Prueba con **«Usa $filum-disenar para mostrarme cómo se retomaría el trabajo mañana»**. El registro de esta distribución comienza vacío. Para ver qué revisiones están aprobadas, ejecuta:

```sh
python3 metodo/comprobar.py
```

Para usar el método en otro repo, incorpora `metodo/` y las carpetas `filum-*` de `.agents/skills/`. Conserva las skills que ya tenga. Crea allí un `.filum/indice.json` con `{"formato":1,"contratos":{}}`. Copia también el archivo [.filum/.gitattributes](../.filum/.gitattributes) para conservar los bytes de los informes en cada plataforma. Copia las plantillas cuando aparezca la primera acción, contrato o ejecución. Así el registro describe el proyecto que abriste. La quinta skill, `filum-mapear`, se usa con el taller para reconocer proyectos existentes. El binario también la distribuye al agente mediante el MCP. Git permite que después viaje con él. [Formato y ejemplos](registro.md)

## Una vuelta completa

| Lo que puedes pedir | Trabajo del agente | Lo que podrás abrir después |
| --- | --- | --- |
| «Ayúdame a entender qué hace esto» | **$filum-disenar** recorre desde un comportamiento hasta sus decisiones y consumidores. En un proyecto nuevo puede empezar con tu diseño libre o construirlo contigo. | Acción, recorrido, fuentes e incógnitas. |
| «Dejemos claro qué vamos a cambiar» | **$filum-especificar** propone una revisión con criterios comprobables. Tú puedes aprobarla y pedir su ejecución en la misma respuesta. | Contrato de una etapa y revisión vigente identificable. |
| «Ejecuta esta etapa en mi rama» | **$filum-ejecutar** comprueba el checkout, recupera lo acordado y trabaja dentro del alcance. Una decisión nueva queda anclada a la acción. | Parche, pregunta pendiente si la hubo y punto de reanudación. |
| «¿Qué quedó y cómo lo sé?» | **$filum-verificar** coteja cada criterio con el candidato y el diff real. La aceptación humana se registra cuando la persona la expresa. | Recibo con revisión, código, procedimiento, salida y resultados. |

La acción cuenta cómo funciona el software. Una fase expresa un objetivo de desarrollo y una etapa agrupa un tramo que se puede revisar. Un contrato puede tocar varias acciones. Conviene dividirlo cuando una parte se pueda decidir, implementar y comprobar de manera independiente.

## Ejemplo de lectura

En un ensayo anterior al kit, un exportador llamaba a un catálogo sin parámetros. Añadir paginación planteó una decisión de compatibilidad. La revisión probada conservó los cinco registros para el exportador y devolvió los registros 3 y 4 al pedir la segunda página. La prueba del exportador ya pasaba al principio. La segunda falló antes y pasó después. El código probado corresponde a `2535103`. El commit `ea26953` guardó el JUnit posteriormente, en aquel repo de ensayo.

Con Filum, alguien que mañana proponga «por defecto entregar solo dos filas» crea otra revisión. El exportador es el lugar para explicar el impacto. La revisión vigente y su resultado quedan consultables mientras se discute la nueva.

## Retomar

Abre la copia de trabajo elegida, consulta rama y HEAD reales, lee el índice y entra solo en la acción y el contrato pertinentes. Mira las preguntas abiertas de la acción y la rama anotada en la ejecución antes de editar. Guardar archivos mantiene el trabajo entre sesiones. La persona decide cuándo incorporarlos a Git.

[Procedencia de las ideas](fuentes.md) · [Ensayos de uso del kit](evaluacion/USO.md) · [Piloto sobre la regla vigente](evaluacion/PILOTO.md)

# Preguntas de arquitectura según el cambio

Escoge la pregunta cuya respuesta pueda alterar el diseño. Para comparar dos alternativas, señala quién posee el estado, qué deben saber los clientes y qué observaría la persona al usar cada una.

| Si cambia… | Pregunta que conviene resolver | Evidencia posible |
| --- | --- | --- |
| Una API o biblioteca | ¿Qué consumidor existente debe seguir funcionando, incluso con datos antiguos? | Una llamada al consumidor y una prueba por su interfaz pública. |
| Una escritura | ¿Qué ocurre si se interrumpe y se reintenta? ¿Qué operación tendría que ser atómica? | Un caso sobre datos temporales que interrumpe y reanuda. |
| Una interacción de pantalla | ¿Qué debería ver la persona cuando las respuestas llegan fuera de orden? | Un recorrido que controle el orden y observe la pantalla. |
| Una frontera entre módulos | ¿Qué dependencia debe permitirse y quién posee esa decisión? | Un análisis de imports, además de la prueba del comportamiento. |
| El rendimiento | ¿Qué demora, carga o consumo importa y en qué condición real? | Medir la misma carga antes y después con una unidad explícita. |

Si se repite la misma corrección de arquitectura, considera expresar esa regla en una interfaz, tipo, prueba o control de dependencias. Conserva junto a la acción el motivo que ayuda a reconsiderarla.

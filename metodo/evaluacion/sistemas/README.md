# ¿El mapa ayuda a resolver una decisión?

Un lector con acceso al mapa **tardó más** que el mismo lector con acceso a las fuentes en este proyecto de cinco archivos. Ambos explicaron correctamente el estado final y el destinatario en los doce intentos de cada grupo. La exigencia adicional de identificar dos líneas exactas dejó diez aciertos completos en cada grupo.

## Recalcular en local

Desde la raíz de Filum, con Node 24, ejecuta

```sh
node metodo/evaluacion/sistemas/reproducir.mjs
```

El programa reconstruye la [aplicación de paquetería](aplicacion.json) en una carpeta temporal, introduce los seis casos por la CLI y comprueba sus resultados. Vuelve a formar las respuestas de las herramientas de lectura numerada, contrasta sus huellas con las [sesiones registradas](lecturas.json), califica la primera respuesta y reproduce los [doce pares](resultado.json). Por cada acierto cambia una cita por un archivo inventado y suprime el acceso a las líneas leídas, por separado. Ambos controles deben fallar.

La repetición conserva los tiempos y las respuestas del modelo. Los encargos se reconstruyen en [solicitud](reproducir.mjs). El programa comprueba la huella SHA-256 de cada encargo y de cada primera respuesta. Los archivos de la muestra y las preguntas conservan [las huellas calculadas antes de generar el mapa](previas.json). Las huellas permiten descubrir cambios con respecto al registro. Quien controle todo el registro podría modificarlo, y no existe un sello de tiempo independiente.

Se conservan las [seis respuestas distintas del buscador](consultas.json) por huella, incluidos sus errores. Para las doce consultas de contexto inicial solo se conserva su huella porque contienen identificadores de sesión. La carpeta personal, el texto del chat y la pizarra quedan fuera. Los datos de tiempo y consumo proceden de los registros del cliente.

Con `node --test tests/medicion-sistemas.test.mjs` se comprueban además los umbrales, la primera respuesta, un caso inconcluso y cinco alteraciones deliberadas en copias temporales del banco de prueba.

## Qué se fijó antes de ejecutar

La pregunta de producto era si valía la pena ampliar la comparación. Versión de Filum `7d8444f7093879a6afce3d5cbcb0e0073dfeb8b8`. Sujeto de prueba en `781bd854b1d5f351b62163669b2495f53cf675b4`, creado para el piloto. Las [preguntas](preguntas.json) incluyen dos casos de registro y dirección, dos de existencias y dos de entrega. El oráculo se escribió antes del mapa y se contrastó con el programa. Con las respuestas disponibles, estos casos sirven para auditar el análisis. Un ensayo nuevo requiere otras preguntas reservadas.

Cada sesión de Codex CLI 0.177.3 usó gpt-6.2-sol en esfuerzo bajo con herramientas de solo lectura en un entorno nuevo. Un adaptador MCP ofreció a ambos brazos listar, leer un módulo o buscar literalmente. El lector A sólo dispuso de estas herramientas. El lector B recibió también el acceso al mapa real por MCP y una instrucción de consultar primero el contexto y buscar en el mapa. Se midió esa forma de trabajo, incluido el coste de esas dos consultas. Los lectores no recibieron el oráculo. Trabajaron sin terminal, historial de otra sesión ni ayuda humana.

Se alternaron AB y BA en el orden A1, B1, C1, A2, B2, C2 y se invirtieron tareas y orden por tarea en la segunda ronda. Una sesión por vez. Presupuesto por sesión de catorce llamadas y 120 segundos. La duración va desde el arranque del lector con el mapa ya abierto hasta el registro del primer JSON. Las compilaciones se detuvieron durante las 24 lecturas. Una pregunta distinta calibró cada brazo fuera de la serie.

El [calificador](medir.mjs) exige los valores de resultado, destinatario, estado, unidades, destino y rótulo, además de la condición y la asignación de bandeja. Ambas citas requieren ruta, número de línea, texto exacto salvo espacios exteriores y traza de lectura. Se ignora la frase de explicación libre. Se distingue un fallo de infraestructura de agotar el presupuesto. Una cita fabricada o un valor erróneo de B cuando A acierta cuenta como pérdida crítica.

Se fijó ampliar con al menos dos victorias netas de B, o con igual o mejor precisión y una reducción de al menos 20 % en la mediana de duración entre los mismos pares correctos, con seis pares correctos como mínimo para esta segunda vía. Se exigían cero pérdidas críticas y cero inconclusos.

## Resultados

| Medida | A · código | B · mapa y código |
| --- | ---: | ---: |
| Seis valores finales correctos | 12/12 | 12/12 |
| Acierto completo según la referencia fijada | 10/12 | 10/12 |
| Mediana entre los diez pares con acierto de ambos | 13,473 s | 16,543 s |
| Mediana de las doce duraciones | 13,473 s | 16,525 s |
| Consultas al repositorio | 91 | 90 |
| Consultas al mapa | 0 | 25 |
| Tokens de entrada acumulados | 792 950 | 1 088 548 |
| De ellos, ya en caché | 737 393 | 1 014 697 |
| Tokens de salida | 4 898 | 6 215 |

B tardó más en cada uno de los doce pares. En los diez pares correctos, la mediana de B fue **22,8 % mayor**. Cero victorias netas, cero pérdidas críticas y cero inconclusos. El criterio de ampliación quedó sin cumplir. Los volúmenes de entrada incluyen contexto repetido y no representan un precio.

### Las dos vueltas de cada pregunta

Las duraciones individuales están en milisegundos. Cada celda presenta primero el lector con acceso a los archivos y después el lector que también consultó el mapa, independientemente del orden en que corrieron.

| Pregunta | Vuelta 1 · A / B | Vuelta 2 · A / B | Acierto completo |
|---|---:|---:|---|
| A1 · Corregir con espacios otra vez | 13 165 / 16 031 | 16 059 / 16 703 | Ambos explicaron el efecto y citaron la condición del reintento. La referencia exigía la validación posterior. |
| A2 · Cambiar la dirección tras reservar | 13 988 / 18 529 | 13 391 / 16 831 | Ambos en las dos vueltas |
| B1 · Reponer cuando hay alguien en espera | 15 502 / 17 279 | 13 555 / 16 739 | Ambos en las dos vueltas |
| B2 · Cancelar dos veces | 13 118 / 15 760 | 14 158 / 14 404 | Ambos en las dos vueltas |
| C1 · Despachar con un cambio de dirección | 12 792 / 17 880 | 13 357 / 16 022 | Ambos en las dos vueltas |
| C2 · Intentar recoger sin el comprobante correcto | 14 567 / 16 346 | 12 434 / 15 438 | Ambos en las dos vueltas |

### Coste de generar el mapa

La generación fue una operación aparte por el botón de Filum. La portada apareció a los 147,7 segundos. Hubo una interrupción después de la primera acción revisada. Se retomó el mismo trabajo y el cierre de las once llegó 26 min 48 s después del segundo clic. El mapa pesó 433 494 bytes. Se observaron 17 invocaciones completas, con 1 210 907 tokens de entrada y 76 480 de salida. Se desconoce el consumo de otra llamada interrumpida. La generación coincidió con otra carga en la máquina. La espera activa de ambos tramos sumó unos 30 minutos. El resultado describe este recorrido con reanudación.

## Qué corregir en el experimento

En A1, cuatro respuestas citaron `datos.mjs:16`, que vuelve a registrar el pedido si estaba por corregir. La referencia fijada esperaba `datos.mjs:6`, que decide si la dirección sigue vacía. El enunciado admitía la condición que activa el reintento. Ambas citas tienen fundamento. Si admitimos la línea 16 en un análisis adicional, los dos brazos alcanzan 12/12 y la mediana de B sigue siendo 22,6 % mayor. La conclusión se conserva. El siguiente ensayo debe separar la condición de reintento y la validación de los datos.

Cinco archivos se pueden leer completos con pocas llamadas. El protocolo impuso una consulta al mapa y el lector apenas redujo la lectura de código. Esta muestra no permite afirmar qué pasaría con una persona, con otro modelo o con un repositorio grande. Los dos intentos de cada pregunta comparten software y reglas. Se trata de una decisión práctica sobre este piloto, sin inferencia de significación estadística.


## Corrección posterior del buscador

Al revisar la primera cita devuelta en las cinco consultas distintas de una sola palabra, ninguna llevaba directamente a la acción y la línea responsables. El resultado de buscar “corregir” empezaba con una bandeja que usaba el resultado. Después de la corrección, al repetir esas mismas consultas sobre el dibujo guardado, las cinco señalan primero la fuente esperada. El buscador conserva los demás resultados.

Esta comprobación identifica un defecto y verifica la reparación en casos conocidos. Los tiempos y los aciertos de la tabla siguen siendo los de las sesiones originales. La pregunta siguiente es si, cuando el lector decide libremente cuándo consultar el mapa en un sistema más grande, llega a la condición y al consumidor con menos lecturas.

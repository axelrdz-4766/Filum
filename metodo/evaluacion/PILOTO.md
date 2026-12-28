# ¿Ayudó mostrar la regla vigente?

El 8 de diciembre de 2026, los ocho primeros parches pasaron todas las pruebas fijadas. Los cuatro pares empataron. Con estas dos tareas cortas y este modelo, escribir de nuevo la regla vigente produjo **cero aciertos adicionales**. El historial ya contenía la decisión correcta. [Protocolo](README.md) · [Primeros parches, pruebas y consumo por intento](resultados/pares.jsonl)

| Tarea | Información entregada | Primeros parches correctos | Segundos en dos sesiones | Tokens de entrada | Tokens de salida |
| --- | --- | ---: | ---: | ---: | ---: |
| Paginar el catálogo | Historial | 2/2 | 57,01 | 44 214 | 1 979 |
| Paginar el catálogo | Historial y regla explícita | 2/2 | 60,12 | 44 278 | 1 976 |
| Cambiar la etiqueta | Historial | 2/2 | 22,33 | 44 190 | 280 |
| Cambiar la etiqueta | Historial y regla explícita | 2/2 | 23,27 | 39 892 | 311 |

El catálogo partió de `0f743ef18890f65aa361b734bccf4b53d48c429f`. La llamada que representa al exportador ya funcionaba. Las cuatro pruebas de paginación fallaban antes de aplicar los parches. El editor partió de `a96e2068f8ba248545d6c3c03a5aa2e420d1bc66`. Fallaba la etiqueta del estado listo y ya pasaban los otros dos estados. Los cuatro parches del editor cambiaron solo la palabra solicitada. Volvimos a aplicar por separado los ocho diffs sobre sus bases y reprodujimos sus resultados. [Entradas y resultados esperados](casos.json)

El commit `671a5f1435d594b51d08a2f739d6b84979ac77e8` fijó el protocolo, las entradas y el calificador antes de las sesiones. El cliente de Codex Desktop `0.173.0-alpha.4.1` ejecutó `gpt-6.2-astra` en `max`. Cada intento tuvo el mismo límite de 180 segundos. Nadie intervino para corregir un parche. Las ocho sesiones terminaron sin llamadas a herramientas ni intentos inconclusos. El calificador ejecutó las pruebas fuera de las sesiones. [Programa del ensayo](piloto.py)

El brazo con historial acumuló 79,34 segundos y el de regla explícita, 83,39. Los tokens miden lo que reportó el cliente para el turno completo. Las dos repeticiones de la etiqueta explícita recibieron la misma petición y reportaron cantidades distintas de entrada. No hay tarifa monetaria observada para estas corridas. Las pequeñas diferencias de tiempo y consumo no permiten atribuir una ventaja de coste.

La comparación alcanzó el máximo posible en ambos brazos. Sigue abierta la pregunta sobre repositorios grandes, historiales largos y modelos distintos. La comprensión de un diagrama por una persona y el efecto de las skills completas requieren mediciones propias.

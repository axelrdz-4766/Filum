# Registro del proyecto · formato 1

Las rutas de esta guía son relativas a la raíz Git. El registro está en `.filum/`. Las fichas Markdown usan UTF-8. Los IDs se conservan aunque cambie el título. Las cuatro skills comparten esta definición.

## Acciones y contratos

La [plantilla de acción](plantillas/accion.md) se guarda como `acciones/A-001.md` dentro del registro. Usa el ID en el título y describe disparador, pasos, decisiones y resultado. Relaciona hechos con rutas relativas al proyecto y, si importa para interpretarlos, con la revisión o la ejecución de donde salen. Un motivo vacío puede completarse más tarde. Una explicación posterior inferida lleva la palabra «Hipótesis». Una duda que bloquea un contrato se anota en «Preguntas abiertas» con su ID y revisión. Al resolverla, conserva la respuesta.

La [plantilla de contrato](plantillas/contrato.md) se guarda en `contratos/C-001/r1.md`. El título identifica contrato y revisión. Las líneas `Acciones`, `Fase` y `Etapa` indican a qué pertenece. Separa varias acciones con comas. En «Criterios» escribe una línea por criterio, empezando por `- [K1]`, `- [K2]` y así sucesivamente. Cada línea describe una observación y cómo obtenerla. Los números pertenecen a esa revisión. El texto del contrato fija la regla que debe implementarse, incluso si mañana cambia el dibujo.

El índice de un contrato con una primera propuesta es:

```json
{"formato":1,"contratos":{"C-001":{"vigente":null,"revisiones":{"1":null}}}}
```

1. Crea o edita la propuesta. Ejecuta `python3 metodo/comprobar.py` y, al presentar la revisión, deja en la respuesta el enlace al contenido, el ID, el número y la huella completa. Un enlace a un archivo editable puede mostrar otro texto mañana. La huella permite cotejar lo presentado incluso desde otro chat.
2. Si la persona la aprueba explícitamente, vuelve a comprobar la huella de lo que revisó. Si coincide, guarda en una sola actualización del índice el número entero en `vigente` y la huella en la entrada correspondiente de `revisiones`. Si cambió mientras se discutía, presenta el cambio. Una misma respuesta humana puede aprobar y autorizar la ejecución.
3. Para otra propuesta crea `r2.md` y añade `"2":null`, conservando el puntero vigente. Cuando se apruebe, mueve el puntero y conserva la revisión y el sello anteriores. Los cambios de contenido de una revisión sellada se hacen en una revisión nueva.

El sello es SHA-256 del texto UTF-8 con saltos de línea LF, incluido el salto final si existe. Comprueba que la ficha conserva el contenido acordado. La decisión humana procede de la conversación. El índice y las fichas se pueden revisar con el diff de Git. Las relaciones de acciones, criterios y resultados se cotejan estructuralmente; las afirmaciones sobre el programa se cotejan con sus fuentes.

## Ejecución y evidencia

Copia la [plantilla de ejecución](plantillas/ejecucion.json) a `evidencias/<id-de-ejecucion>.json` dentro del registro. Elige un nombre nuevo por intento. Al iniciar trabajo, anota la versión del método, contrato, revisión, sello, rama real y SHA completo de partida en `base`. Si el repo todavía no tiene commits, `base` admite `null`. Rellena un resultado para **cada** criterio de esa revisión. Un recibo abierto usa `codigo: null`, `salida: null` y resultados pendientes. Revisa esa rama, la revisión y el trabajo local cuando reanudes.

Cuando ejecutes la prueba, anota el comando o procedimiento real. Sitúa el informe nativo o un registro de observación en `evidencias/salidas/`. `salida` identifica su ruta relativa a `.filum/` y el SHA-256 de sus **bytes**. Calcula esa huella con `sha256sum` o `hashlib.sha256`. Si guardas salida de un comando, comprueba también su código de salida. Conserva en el detalle de cada criterio el caso exacto que pasó o falló y qué se observó. Si alguno quedó pendiente, indica por qué.

- **Candidato confirmado en Git.** Usa `"codigo":{"tipo":"commit","sha":"<SHA completo del código probado>"}`. Para atribuir el resultado al commit, prueba un checkout limpio de ese candidato o demuestra la equivalencia de lo probado. Puedes capturar la salida fuera del checkout y copiarla después.
- **Cambios locales.** Usa `"codigo":{"tipo":"trabajo","sha":"<HEAD de partida>","cambios":"<diff o descripción de lo que difiere>"}`. El SHA puede ser nulo en un repo nuevo. El informe se refiere al árbol de trabajo. Para acreditar el candidato limpio, abre otra ejecución y pruébalo.
- **Resultado y aceptación.** Los estados de criterio son `pasó`, `falló` y `pendiente`. La aceptación humana toma `pendiente`, `aceptada` o `rechazada`. El agente conserva `pendiente` hasta recibir la decisión de la persona, aunque todas las pruebas pasen.

El comprobador compara los recibos con HEAD. Para inspeccionar un candidato anterior usa `python3 metodo/comprobar.py --commit <SHA-completo>`. El commit que incorpora el recibo suele ser posterior al probado. Un clon necesita los objetos Git referenciados para cotejarlos. El código de salida cero significa que las relaciones y huellas son consistentes; cada resultado de prueba aparece por separado en el informe. Un error estructural detiene la comprobación y muestra la referencia afectada.

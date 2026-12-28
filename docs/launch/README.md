# Two rooms. One confusing error.

[Español](#dos-salas-un-error-confuso) · [Try the project](../../examples/cinema/) · [Watch the demo](demo-en.mp4) · [Downloads](release.md)

![Think in systems. Build with AI. A booking decision branches into Book or Sold out.](Filum-social-en.png)

The last seat has gone. One person sees **Sold out**. Another sees **ERR_07**. Both rooms have a step called *Sold out*. How do you point your agent to the right one?

### 01 · Sketch what should happen

Codex drew this on an empty Filum board over MCP. We gave it the four labels, approximate positions and the two outcomes.

![The agent draws a booking decision and its two branches.](Filum-drawing.gif)

### 02 · Find the right branch in a real program

We switched to a small project with a prepared map. Codex found both matches, opened the North room and checked the source behind the selected step. The label describes the outcome. The code tells us what the customer actually sees.

[![North’s Sold out branch is highlighted. Open the source view.](02-north.png)](03-source.png)

The source line in the side panel scrolls horizontally. Here is the complete line before the change.

```js
module.exports = n => n > 0 ? 'Booked' : 'ERR_07';
```

[Inspect the source view](03-source.png) · [Read North.js](../../examples/cinema/North.js) · [Compare South.js](../../examples/cinema/South.js)

### 03 · Agree on the change

Show **No seats left** in North when the room is full. Keep South and all successful bookings as they are. The proposal identified the file and how to check both rooms. We reviewed it and used browser automation to click approval in the test session.

![Selected outcome and proposed change awaiting approval.](04-review.png)

### 04 · Check the result

Codex submitted one patch through Filum. The only file changed was `North.js`. We ran the same [four tests](../../examples/cinema/seats.cjs) before and after.

| Room | Seats left | Before | After |
| --- | ---: | --- | --- |
| North | 0 | `ERR_07` | **No seats left** |
| North | 2 | Booked | Booked |
| South | 0 | Sold out | Sold out |
| South | 2 | Booked | Booked |

![The receipt records one changed file and four passing checks.](05-receipt.png)

The proposal also mentioned one remaining seat. We checked that separately in both rooms. Those checks are outside the **3/4 → 4/4** count.

**About the film.** We edited multiple guided Codex CLI sessions, shortened waits and paraphrased prompts. A missing read permission in the test client interrupted the handoff. Once enabled, the agent resumed the same attempt. The film shows a working example under these conditions. It does not measure speed, first-try success or autonomous mapping.

## Dos salas, un error confuso

[Ver la demo en español](demo-es.mp4)

![Piensa en sistemas. Construye con IA. La pregunta ¿Hay lugar? lleva a Reservar o Agotado.](Filum-social-es.png)

Dos salas tienen una salida llamada *Sold out*. Al llenarse la sala Norte, el cliente ve **ERR_07**. En la Sur ya aparece el mensaje correcto.

1. [Dibuja la idea](01-sketch.png). En una pizarra vacía, Codex trazó por MCP los pasos y las salidas que le indicamos.
2. [Encuentra el problema](02-north.png). Cambiamos al proyecto de ejemplo, que ya tenía un mapa. Codex encontró las dos coincidencias y [consultó la fuente de Norte](03-source.png).
3. [Revisa la propuesta](04-review.png). Queríamos mostrar **No seats left** solo en Norte cuando ya no quedaran lugares. Revisamos la propuesta y automatizamos el clic de aprobación en la prueba.
4. [Comprueba el resultado](05-receipt.png). Solo cambió `North.js`. Las mismas pruebas pasaron de tres a cuatro aciertos. Comprobamos aparte que ambas salas permiten reservar cuando queda un lugar.

La película reúne sesiones guiadas de Codex CLI, resume los mensajes y acorta las esperas. Faltaba un permiso de lectura en el cliente de prueba. Tras habilitarlo, el agente retomó el mismo intento. La demo muestra este caso concreto. El tiempo de pantalla no mide el tiempo de ejecución.

[Repite la prueba con el proyecto inicial](../../examples/cinema/) · [Descargas de la beta](release.md#en-español)

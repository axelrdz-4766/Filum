<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Language in Filum · Idioma en Filum

[English](#english) · [Español](#español)

## English

[Connect an agent](agents.md) · [Practice a code change](practice.md)

Choose **Language** on the desktop start screen or open **Settings → Language** on a board. You can switch languages while editing. The choice is local to the Filum profile on that computer and survives a restart or a change of port.

| Choice | What you see |
|---|---|
| Automatic | Spanish for a Spanish browser or desktop webview, including regional variants. English for other languages. |
| English | English controls, built-in prompts, status messages and guides for new work. |
| Español | The same workflow in Spanish. |

**Try it.** Open [Book.filum](../metodo/evaluacion/cine/Book.filum) or `Ejemplos/Book.filum` in the download. Select **Are seats available?** Switch to Spanish. The buttons change, the question stays in English, and the selected step keeps its identity. [Reservar.filum](../metodo/evaluacion/cine/Reservar.filum) contains the Spanish version of that example.

**What stays as written.** Opening a file never translates its contents. Titles, notes, existing maps, approved wording, code, exact error text quoted from a project and raw test results retain their original language. A board can contain more than one language. Switching languages does not authorize a change, run a model or refresh a map.

**Connected agents.** Read `contexto` at the start of a turn, including `idioma` (`en` or `es`) and `instruccion_idioma`. Write new explanations and labels in that language. Keep quoted strings and identifiers intact. A running assignment keeps the language it started with. If a client caches the descriptions from `initialize` or `tools/list`, reconnect it to reload them. The live context is the reference for the current turn.

Ask “Show me the flow for the selected step” to check the connection. An agent might use [filum-usar](../.agents/skills/filum-usar/en.md) to find the right tool and [filum-mapear](../.agents/skills/filum-mapear/en.md) to map a project. The client and model determine how closely they follow the guidance.

## Español

[Conectar un agente](conexiones.md) · [Practicar un cambio con código](../metodo/practica/README.md)

Elige **Idioma** al iniciar la aplicación de escritorio o abre **Configuración → Idioma** en la pizarra. Puedes cambiarlo durante la edición. Filum guarda la elección en el perfil local del equipo. Se conserva al volver a abrir la aplicación o cambiar de puerto.

| Opción | Qué verás |
|---|---|
| Automático | Español cuando el navegador o la vista de escritorio usen español, incluidas las variantes regionales. Inglés en los demás casos. |
| Español | Controles, instrucciones de Filum, avisos de estado y guías para encargos nuevos en español. |
| English | El mismo recorrido en inglés. |

**Pruébalo.** Abre [Reservar.filum](../metodo/evaluacion/cine/Reservar.filum) o `Ejemplos/Reservar.filum` en la descarga. Selecciona **¿Quedan lugares?** y cambia a inglés. Cambian los botones, la pregunta sigue en español y el paso seleccionado conserva su identidad. [Book.filum](../metodo/evaluacion/cine/Book.filum) contiene la versión inglesa de ese ejemplo.

**Qué se conserva.** Los títulos, las notas, los mapas existentes, el texto aprobado, el código, los mensajes citados del proyecto y las salidas originales de las pruebas conservan su idioma. Un dibujo puede combinar varios idiomas. Cambiar la interfaz deja intactas las aprobaciones y el mapa, sin ejecutar ningún modelo.

**Agentes conectados.** Lee `contexto` en cada turno. Sigue `idioma` (`es` o `en`) e `instruccion_idioma` para redactar etiquetas y explicaciones nuevas. Respeta las citas y los identificadores. Los encargos en curso mantienen el idioma con el que empezaron. Si el cliente conserva las descripciones de `initialize` o `tools/list`, reconéctalo para renovarlas. El contexto activo indica el idioma del turno.

Pide «Muéstrame el flujo del paso seleccionado» para comprobar la conexión. Consulta [filum-usar](../.agents/skills/filum-usar/SKILL.md) y [filum-mapear](../.agents/skills/filum-mapear/SKILL.md). La respuesta del agente también depende de su cliente y del modelo.

## CLI · MCP

Tool names, keys and protocol values stay stable. Los nombres de herramientas, claves y valores del protocolo se mantienen estables.

```sh
filum --filum-usar en
filum --filum-mapear es
```

In the ZIP, use `Soporte/filum-web` or `Soporte\filum-web.exe`. Without `en` or `es`, the CLI reads your Filum preference. In automatic mode it checks `LC_ALL`, `LC_MESSAGES` and `LANG` in that order. If all three are empty, it asks the operating system for its preferred language. It uses English if it cannot detect Spanish.

En el ZIP usa `Soporte/filum-web` o `Soporte\filum-web.exe`. Si omites `en` o `es`, la terminal usa tu preferencia de Filum. En modo automático consulta `LC_ALL`, `LC_MESSAGES` y `LANG` en ese orden. Si las tres están vacías, consulta el idioma preferido del sistema operativo. Si no reconoce español, usa inglés.

### Local checks · Pruebas locales

From the source tree with Chromium installed for Playwright. Desde la carpeta del código fuente con Chromium instalado para Playwright.

```sh
npm ci
npm run build
cargo build --locked
npm run test:idiomas
```

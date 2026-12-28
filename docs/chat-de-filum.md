# Usar un chat dedicado en Codex Desktop

Para trabajar desde la propia carpeta del código usa [Conectar mi agente](conversaciones.md#trabajar-desde-el-proyecto-habitual-en-codex). Esta guía cubre la opción de crear una carpeta aparte para un chat dedicado.

Selecciona **¿Quedan lugares?** en `Reservar.filum` y pregunta *«¿qué tengo seleccionado?»*. Comprueba que el agente reconoce la decisión y el archivo. Ésta es la prueba corta de conexión. Puedes hacerla sin presentar un contrato ni modificar código.

## La primera vez

1. Abre una pizarra en Filum. Para analizar código, abre la carpeta de tu repo o usa **MCP local → Vincular repositorio**. Elige una copia de prueba.
2. Pulsa **MCP local → Nuevo chat → Preparar Codex Desktop**. Copia la ruta de la carpeta de conversación. En Windows puedes pegarla en la barra de direcciones del selector de carpetas.
3. En Codex Desktop abre **esa carpeta** como proyecto local. Revisa su contenido antes de confiar en el proyecto. En **Review hooks** o **Ajustes → Hooks**, comprueba los dos controles de Filum. Ambos llaman a `turno_filum` del servidor `filum`. El primero se activa con cada mensaje y el segundo antes de las herramientas compatibles. Habilítalos si estás de acuerdo. [Cómo revisa Codex los controles locales](https://learn.chatgpt.com/docs/hooks).
4. Abre un chat nuevo en el proyecto preparado. Selecciona un paso y envía la pregunta. Si el chat está pendiente, su primer mensaje se detiene para mostrar seis caracteres. En **MCP local** compara el código con el del chat antes de pulsar **Conectar**. Puedes elegir **Ajustar acceso** para limitarlo.
5. Repite la pregunta. Busca **El chat consultó la pizarra** y verifica el paso que te describe. Al pasar a otro archivo, confirma de nuevo qué pizarra recibe el chat.

El chat de esta carpeta aparte queda vinculado a la pizarra abierta. Por defecto puedes usarlo mientras Filum esté abierto. También puedes limitarlo a 30 minutos o retirar el acceso antes. La solicitud pendiente caduca en tres minutos. Para conservar el permiso al reiniciar, [conecta el cliente al proyecto](conversaciones.md). Los controles de Codex dependen de la carpeta y de su definición. Si cambian el puerto, la instalación o los archivos del proyecto, prepara de nuevo la carpeta y revisa lo que cambió. La ruta puede ser distinta.

### Qué significa lo que ves

| Señal | Qué acredita | Qué hacer |
|---|---|---|
| Un código junto al botón Conectar | Hay una solicitud de acceso. El nombre del cliente lo declara el propio cliente. | Compara los seis caracteres. Si no reconoces el origen, deniega la solicitud. |
| Mensaje | Llegó un evento del chat con acceso. | Si falta leer la pizarra, espera su consulta antes de confiar en la selección. |
| Control | El cliente preguntó por una herramienta. | El contador incluye los intentos detenidos. |
| Bloqueo | El canal detuvo una petición. | Revisa el motivo en el chat. Si moviste la selección, confirma el objetivo en un mensaje nuevo. |
| El chat consultó la pizarra | Hubo una respuesta válida de contexto en el turno actual. | Confirma el archivo y el paso. La comprensión del agente se juzga por lo que explica. |
| Aún falta leer la pizarra en este turno | El mensaje llegó, pero el chat aún no recuperó el contexto. | Si ya respondió, pídele que consulte el paso antes de continuar. |
| Borrador | La persona puede revisar un cambio concreto. | Lee qué cambia, qué se mantiene y las comprobaciones propuestas. |
| Historial con un intento y un recibo | Filum registró una ejecución. | Contrasta el criterio, la revisión y el código probado. Reproduce el fallo original. |

Si Codex intenta abrir el navegador, editar por su cuenta o hablar de otro archivo, detén el intento. Comprueba que abriste el proyecto de conversación, que elegiste un chat local nuevo y que están activos los dos controles. Si tu edición de Codex carece de esos controles, usa la [conexión MCP convencional](pizarras.md#conectar-un-chat-y-dibujar) o el botón de Filum en modo Controlado. Un chat con herramientas propias puede actuar fuera de Filum.

## De «repara esto» al primer parche

Supón que al pedir un asiento con la sala llena aparece «Error». Selecciona el resultado y escribe *«Si no quedan lugares quiero ver Sala llena. Conserva la reserva cuando hay sitio»*. Si sólo escribes *«repara esto»* y falta el resultado esperado, el chat debe preguntarte.

- El agente pide `contexto` con `alcance="cambio"` y `peticion`. Filum identifica la selección y prepara la base del encargo en `guia_chat`. El agente contrasta las fuentes y completa los criterios.
- El agente envía `proponer_contrato` y conserva el campo `retomar` del acuse. Tú revisas la propuesta en Filum. **Conectar** concede acceso a la pizarra. **Aprobar r1** decide sobre el contenido de una revisión.
- Si escribes *«dale»* para pedir la ejecución, el agente devuelve esa referencia en `contexto`. Si continúa en borrador, debe esperar. Si cambió el paso, el contenido o el destino, debe revisar la referencia contigo.
- Con una revisión aprobada consulta el intento antes de iniciarlo. El botón y el chat recuperan el mismo encargo. El agente lee lo necesario y entrega el parche por MCP. El repositorio y la evidencia permiten comprobar qué sucedió. Guardar el dibujo, crear un commit o desplegar son decisiones distintas.

## Qué hay dentro del proyecto preparado

Sólo tres archivos. [AGENTS.md](../src/codex/plantillas/AGENTS.md) orienta al chat. [La configuración](../src/codex/plantillas/config.toml) apunta a la dirección local de Filum con el puerto de la aplicación y pide modo de lectura, sin terminal ni control del navegador. [Los dos controles](../src/codex/plantillas/hooks.json) envían el evento y el identificador del turno. Al comprobar una herramienta también envían su nombre. No incluyen el texto de tu mensaje, las instrucciones de la herramienta, los argumentos ni las credenciales.

El agente sí recibe tu conversación y los datos que consulta por las herramientas del proyecto. Si usas un proveedor remoto, revisa antes qué puedes compartir. Para preparar la carpeta Filum no copia el repositorio ni escribe en el perfil de Codex. Si encuentra una carpeta modificada la conserva y usa otra.

El servidor reserva el modo guiado para `/mcp?canal=codex`. Allí exige los eventos correspondientes y una consulta correcta de contexto antes de operar. Una conexión MCP convencional recibe instrucciones y permisos de Filum. Cada cliente decide qué herramientas ofrece y qué controles admite. Los eventos del cliente sirven para coordinar el trabajo. No prueban la identidad de un modelo ni aíslan por sí mismos un cliente hostil. Filum comprueba las operaciones que recibe. No puede interceptar las herramientas de otra carpeta, acciones fuera de MCP o una respuesta de texto libre.

Si trabajas en otro cliente, revisa [qué partes de este recorrido son comunes a cualquier agente](conexiones.md#si-integras-otro-agente). La guía llega por MCP al conectar. Instalar una skill aparte es opcional.

### Leer un proyecto sin abrirlo en el chat

Al mapear en el espacio preparado, el chat consulta `mapear_repo`. Los demás clientes pueden pedir `compacto=true`. La respuesta conserva los identificadores del lote a la vista. El índice `secciones` permite pedir sólo lo que falte con `mapear_repo({pagina:{lectura_id,seccion,numero}})`. Empieza en 1, sigue `siguiente` y concatena el texto hasta recibir `null`. Para reutilizar la guía o el formato compara sus huellas SHA-256. Si hay secciones de datos, reconstruye sus campos JSON antes de entregar.

Con acceso de trabajo, `leer_fuente_mapa` acepta el identificador de lectura y una fuente con su ruta, huella y líneas. El límite es de 200 líneas y 32 KiB de código por tramo. Comprueba el último número devuelto y las páginas de la respuesta. El permiso se limita al lote del cliente, las referencias de sus fichas y hasta 32 archivos vecinos directos admitidos por el inventario. Una consulta nueva del lote sustituye el identificador anterior. Si faltan referencias, deja constancia de lo que aún queda por explicar. Las copias de archivos privados excluidas del inventario quedan fuera de este lector. Un archivo de código admitido aún puede contener información sensible.

## Por qué se tomaron estas decisiones

**Recuperar contexto antes de actuar.** [Codex documenta](https://developers.openai.com/codex/mcp/) que lee las instrucciones del servidor al conectar y recomienda concentrar lo fundamental en los primeros 512 caracteres. Por eso el comienzo de [filum-usar](../.agents/skills/filum-usar/SKILL.md) explica cómo empezar, qué hacer ante un cambio y cuándo esperar. [ToolScope](https://aclanthology.org/2026.acl-long.1573/) investiga cómo reducir la selección irrelevante de herramientas. En Filum acotamos la siguiente acción de la conversación con `guia_chat` y las referencias disponibles con el lote activo.

**Separar la recomendación de la comprobación.** Los [controles de Codex](https://learn.chatgpt.com/docs/hooks) permiten consultar un servidor al recibir el mensaje y antes de una herramienta. El canal puede rechazar un desvío que pase por esos eventos. La distinción entre prevención y detección del [trabajo de Google DeepMind sobre control de agentes](https://deepmind.google/blog/securing-the-future-of-ai-agents/) motivó una segunda comprobación en el servidor de Filum y señales en la pizarra. Los controles del cliente son una ayuda para coordinar herramientas. Un cliente modificado puede omitirlos o declarar eventos por su cuenta. Tampoco aseguran que una respuesta de texto sea correcta.

**Observar el estado final.** [τ-bench](https://arxiv.org/abs/2406.12045) compara el estado tras una interacción con un resultado de referencia y estudia la consistencia entre repeticiones. Aquí se cuentan las aperturas de un servidor de pantalla simulado y se compara el contenido real del archivo antes y después de aprobar. Es una prueba reproducible del transporte y las reglas de Filum. Las referencias anteriores orientan el diseño. Sus resultados experimentales pertenecen a sus propios sistemas.

### Reproducir el ensayo sin cuenta ni modelo

Con las dependencias de desarrollo del [README](../README.md), Chromium y el ejecutable local de Codex disponible, en Linux ejecuta lo siguiente desde la raíz. Si no tienes el navegador de Playwright, señala el ejecutable de Chromium mediante `FILUM_CHROMIUM`.

```sh
npm run build
cargo build --locked
node --test --test-concurrency=2 tests/{canal-chat,turno-filum,lectura-mapa,proyecto-codex}.test.mjs
node --test tests/codex-escritorio.mjs
```

El último comando usa [este guion de ensayo](../tests/codex-escritorio.mjs) con el protocolo del motor de Codex. Levanta un proveedor de respuestas local con llamadas prefijadas y un segundo servidor MCP que sólo cuenta intentos de abrir una pantalla. Crea un perfil temporal sin credenciales. La decisión de confiar en los dos controles y las aprobaciones de las herramientas se reproducen dentro de ese perfil. La instalación de la persona queda fuera del ensayo.

Con Codex app-server 0.177.3 en Linux se observó lo siguiente.

| Comprobación | Resultado observado |
|---|---|
| Mismo intento de abrir la pantalla con permisos de laboratorio iguales | Una apertura en el control convencional y cero en el chat guiado. El evento del segundo registró una denegación. |
| Antes de conectar y después de detener Filum | El mensaje de prueba se detuvo antes de llegar al proveedor. |
| La persona dice «Dale» mientras r1 sigue en borrador | La guía indicó esperar la aprobación. La línea de ejemplo siguió devolviendo «Error». |
| Tras aprobar y pedir la ejecución | Se recibió el primer parche y el archivo pasó a devolver «Sala llena». |
| Consultar el proyecto después del parche | El motor recibió los mismos bytes de la guía y el formato, y leyó la línea actualizada por MCP. |
| Responder sólo con texto en el mensaje siguiente | Filum registró el mensaje y retiró la señal de lectura del turno anterior. |
| Dos salas tienen la salida «Sin lugares» y el chat intenta controlar la pantalla después de mostrar una | Se resaltó la salida de la Sala Norte, el segundo servidor no recibió la llamada y la consulta siguiente confirmó el mismo documento, sesión y destino. Los bytes del dibujo siguieron intactos. |

El ensayo no mide la probabilidad de que una IA elija por sí sola una herramienta ni certifica el cliente nativo de un tercero. Para la prueba humana usa un proyecto de ensayo, un chat nuevo, un paso identificable y las señales de la tabla. Comprueba el resultado directamente en la aplicación que cambiaste.

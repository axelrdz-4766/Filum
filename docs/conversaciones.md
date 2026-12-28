# Identidad de una conversación de proyecto

Dos personas pueden abrir el mismo commit y la misma rama en rutas distintas. Incluso una sola persona puede abrir dos conversaciones en una de ellas. Antes de leer una pizarra hay que distinguir la conversación, su copia y el documento autorizado.

## Ensayo de transporte

Ejecuta `node --test tests/codex-identidad.mjs` con Node 24, Git y Codex local en Linux. No necesita una cuenta. Usa perfiles temporales, dos copias Git sin código, dos conversaciones en A y una en B dentro del mismo app-server. El proveedor local devuelve llamadas fijas. Las tres esperan a que hayan llegado las demás. [La sonda](../tests/sonda-transporte.mjs) registra sólo datos del ensayo, sin abrir las fuentes. Un archivo vacío representa la disponibilidad del destino, no una instancia de Filum.

| Señal | Codex app-server 0.177.3 en Linux | Si falta |
|---|---|---|
| Conversación | El identificador del evento coincidió con el hilo del cliente y con el de las llamadas. | Usar un enlace individual por conversación. Nunca adivinar por orden de llegada. |
| Carpeta | La de cada evento y el directorio del proceso coincidieron con la copia de ese hilo. | Pedir el proyecto y comprobarlo contra la vinculación local. |
| Turno | Los mensajes y sus controles comparten turno. El mensaje siguiente lleva uno diferente. | No reutilizar una lectura o un permiso de operación de otro turno. |
| Transporte | Tres procesos MCP por stdio para tres conversaciones. Un hilo conservó el suyo al volver a consultar. | No suponer que otro cliente mantiene esta correspondencia. Si mezcla hilos sin distinguirlos, separar los canales antes de compartir datos. |
| Destino tardío | Un chat empezó con el testigo ausente y usó el mismo proceso al aparecer. Los otros dos empezaron con el testigo presente. | Explicar cómo reconectar si el cliente no admite la activación tardía. |

La prueba compara cada respuesta con el hilo que la recibió. Un ID declarado sirve para encaminar la petición y no concede permisos. Una [sesión de transporte MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) no identifica necesariamente al usuario. Los [controles de Codex](https://learn.chatgpt.com/docs/hooks) requieren revisión y un servidor ya conectado.

Falta comprobar la experiencia en la aplicación nativa de Windows, el comportamiento de un modelo real y las versiones de otros clientes. El ensayo de transporte no acredita esas superficies.

## Pizarras de la copia abierta

Al abrir una carpeta en Git se usa la raíz física de esa copia. Si hay una sola pizarra, se abre automáticamente. Si hay varias, elige por ruta en **Documentos**. Con cero puedes crear una pizarra, explorar el proyecto o dibujar libremente.

Las pizarras de la raíz aparecen por sí solas. Para compartir una de otra carpeta, usa **Documentos → Añadir pizarra de otra carpeta**. Introduce, por ejemplo, el nombre relativo de un dibujo que ya exista. Filum sólo entonces escribe un índice opcional en `.filum/proyecto.json` de este tipo.

```json
{"formato":1,"pizarras":["diseños/pagos.filum"]}
```

El índice de contratos del método sigue en `.filum/indice.json`. El catálogo omite enlaces, carpetas generadas y copias anidadas. Un aviso indica qué pizarras ignora Git. Para compartirlas comprueba también qué archivos vas a incluir en tu commit. Abrir un archivo suelto funciona aun sin índice ni Git.

El servidor compartido de escritorio distingue las conexiones con código. Si hay varias ventanas, pulsa **Conectar** en la que le corresponda a ese chat. **Cambiar de pizarra** termina ese acceso y ofrece un código nuevo para elegir de nuevo. Una invitación puntual, en cambio, conduce a su propia ventana.

## Trabajar desde el proyecto habitual en Codex

1. Abre tu proyecto Git y una pizarra en Filum. En **MCP local**, elige **Conectar mi agente**. Revisa el nombre del proyecto y el acceso que darás.
2. Al elegir **Activar para este proyecto**, Filum escribe una sección delimitada en el `config.toml` del perfil de Codex. Registra `filum_proyecto` por [stdio](https://learn.chatgpt.com/docs/mcp) y los controles de mensaje y herramienta. La configuración del cliente permite reconocer nuevas conversaciones. Sólo se habilita una copia cuando la persona la conecta en ese equipo.
3. En Codex Desktop elige esa misma carpeta. En **Ajustes → Hooks**, revisa [los dos controles](https://learn.chatgpt.com/docs/hooks) de `filum_proyecto`. Si la lista se queda cargando, comprueba que elegiste un proyecto y vuelve a entrar. Si cambiaste de instalación, revisa que el programa que aparece sea el de esa instalación.
4. Selecciona un paso en Filum. Abre un chat nuevo en la carpeta de código y pregunta «¿Qué tengo seleccionado?». Comprueba la pizarra, el nombre del recorrido y el paso. Dos salas de cine pueden tener la misma pregunta «¿Hay asientos?». Si la aplicación no detecta los cambios al abrir un chat, reiníciala. La herramienta de Filum para empezar es `contexto`. El chat dedicado anterior usa su propio servidor `filum`.
5. Para conectar otro proyecto, repite la activación en su carpeta. **Desconectar proyecto** retira el vínculo de una sola copia. Al quitar el último proyecto se retira la sección que escribió Filum. Las decisiones de confianza de Codex quedan en el perfil, incluso cuando aparecen antes del comentario de cierre de Filum. Si Filum indica que se editó su configuración, guarda una copia antes de revisarla. Conserva las tablas de confianza al corregir las líneas modificadas.

**Si el chat te pregunta si puede leer el proyecto** después de pedirle «Hazme el mapa de esto», revisa la carpeta de la cabecera. Para hacer el mapa, el chat puede necesitar leer fragmentos de los archivos. Confirma sólo si quieres compartirlos con ese agente. La pizarra mostrará «Preparando la portada» cuando reciba la solicitud. Si sólo querías explorar un mapa que ya existe, pide «Enséñame cómo funciona» y nombra el paso.

El ajuste no cambia el sandbox ni concede aprobación automática de herramientas. Mantén juntos los dos ejecutables de la distribución. Los clientes de escritorio lanzan `filum-web --mcp codex`. En una compilación del núcleo se usa `filum --mcp codex`. Esta conexión funciona por el directorio de la copia, sin publicar servicios ni incluir claves en el repo. El proceso comprueba la identidad de la instancia local antes de enviar la petición. Si la entrega se interrumpe, consulta el intento antes de repetirla.

El editor puede arrancar con programas distintos de los que encuentra la aplicación. El conector ubica la copia física por su directorio o archivo `.git` más cercano. La aplicación comprueba el proyecto y la rama con Git antes de compartir los datos. Si la ventana tarda en contestar, Filum corta el control a los ocho segundos y devuelve una negativa. En Codex, Claude Code y Gemini CLI se reservan quince segundos en el cliente para incluir el arranque del proceso y entregar la respuesta. La espera de un control es independiente de la duración de una prueba o un parche.

Si el editor no llega a iniciar el conector o ignora sus controles, Filum no puede detener otras herramientas de ese editor. Antes de trabajar confirma que la pizarra registra el mensaje, los controles y la consulta de la selección. Si falta alguno, revisa la conexión en el cliente. La prueba de [servicio demorado](../tests/codex-demora.mjs) en Linux retrasa diez segundos una consulta de Git. El servidor de pantalla simulado debe recibir cero llamadas.

La prueba `node --test tests/codex-proyecto.mjs` usa el app-server de Codex y un proveedor programado sin cuenta. La prueba `node --test tests/conexion-proyecto.test.mjs` cubre el cambio de puerto, la reposición en la misma dirección, otro clon y una configuración en conflicto. Compila el binario y la web antes de correrlas.

### Activación y elección del dibujo

En **Duración del acceso**, elige cuánto dura el permiso de este cliente en esta copia. Puedes cambiarlo en **Ajustar conexión** o retirarlo con **Desconectar proyecto**.

- **Mientras Filum esté abierto** es la opción inicial. Al cerrar la última pizarra del proyecto termina el permiso. Para volver a concederlo, usa **Renovar acceso**.
- **30 minutos** cuenta desde la activación. Las consultas del chat no reinician el plazo.
- **Hasta que lo desconecte** recuerda el permiso en este equipo aunque reinicies Filum. Para leer una pizarra con Filum cerrado también debes activar **Consultar al cerrar**.

**Automática por proyecto** funciona mientras coincidan la copia física, el cliente activado y la autorización. Si hay varias pizarras, el primer mensaje devuelve un código. En la pizarra que quieras usar elige **Conectar** junto al código. La siguiente vez el vínculo recupera la ruta y la identidad de ese documento. Cambiar de ventana no lo mueve. Para elegir otro destino usa **Cambiar de pizarra** antes de cerrar el primero. Si lo cerraste antes, vuelve a abrirlo.

**Individual** deja libres los demás chats. Solicita la herramienta `capacidades` de Filum y permite el código de la conversación elegida. **Excluir este chat** deja pasar las herramientas del cliente por fuera de Filum. **Retirar acceso** impide que una nueva consulta reactive automáticamente un permiso retirado. Tanto la exclusión como la elección se registran localmente con huellas de los identificadores. El dibujo no lleva permisos. La pizarra indica cuándo hace falta **Renovar acceso**. Los permisos por chat quedan limitados por los del proyecto.

Un control de herramienta del mismo turno que perdió la conexión se detiene. El siguiente mensaje sin Filum abierto vuelve al uso habitual. Si se perdió la respuesta de una entrega, consulta el intento al volver al proyecto. Reiniciar a ciegas puede duplicar trabajo.

### Consultar el último guardado al cerrar

En **Ajustar conexión → Activación → Consultar al cerrar** puedes mantener disponible una pizarra ya guardada durante 30 minutos o hasta que desconectes el proyecto. Al cerrar la interfaz el conector sirve la consulta local cuando se la pidas. No necesita dejar una ventana o un segundo ejecutor en segundo plano. Sólo se puede consultar el archivo que elegiste. Se vuelven a comprobar la identidad, la rama y el permiso en cada consulta. Los chats que elegiste para otros archivos conservan ese destino.

La respuesta de `contexto` identifica el origen guardado, sin selección en vivo. La versión es la huella de los bytes del archivo. Usa `revisar_contrato` para leer el acuerdo y distinguir el borrador de la revisión aprobada. Para señalar, cambiar o aprobar, abre la pizarra de nuevo. No cierres el archivo esperando conservar ediciones que no guardaste. **Detener al cerrar** vuelve a la activación automática sin borrar nada ni extender el permiso. **Desconectar proyecto** retira la integración de esa copia.

Al cerrar una pestaña, el navegador avisa a Filum para retirar la selección. Si el navegador se interrumpe sin enviar ese aviso y el servicio local sigue activo, el agente conectado puede recibir la selección anterior hasta que pasen 45 segundos desde la última actualización de la pizarra. Comprueba que `contexto` indique **guardado · sin pizarra abierta** antes de tomar el archivo guardado como referencia en ese caso.

### Cliente MCP convencional

El indicador **Editor externo disponible** recuerda que el chat conserva herramientas propias. Filum muestra el aviso al vincular. Al recibir ambos controles muestra la actividad observada. Eso sólo describe los eventos que envió ese cliente. Elegir el nombre de un modelo no acredita que se hayan revisado controles.

**Historial** y `contexto` con alcance `historial` comparan los cambios locales de Git con las huellas de los recibos de esta pizarra. En MCP el apartado es `sin_recibo`. Una ruta allí puede ser anterior a la conversación, una edición directa o trabajo de otra pizarra. No se deduce autoría. El inventario filtra rutas privadas y generadas. Se avisa cuando la comparación es parcial. Una lista vacía no acredita una ejecución ni revisa por sí sola el historial de commits. Para atribuir una prueba a un intento usa su recibo y `revisar_entrega`.

### Preguntar qué cambió

Después de «muéstrame» comprueba la selección en el mismo dibujo. Para «repara esto» el chat propone un borrador. «Dale» permite consultar el estado. Sólo una revisión aprobada en la pizarra, con su referencia vigente y una petición de ejecución, puede iniciar el intento. Repetir la misma entrega recupera la primera.

Si solo ves el borrador, abre **Revisar para aprobar**. Lee qué se conservará y cómo se comprobará cada resultado. Si faltan pruebas, puedes pedir «Busca cómo comprobarlo y actualiza el borrador». Revisa que los comandos propuestos correspondan a un proyecto de confianza antes de dar permiso.

**Elige por el nombre del botón.** Cuando el chat abre la revisión, Filum destaca la opción de seguir en esa conversación. Si abres la revisión a mano, destaca **Aprobar y ejecutar**, que inicia otro trabajo.

- **Aprobar con pruebas para el chat** guarda en esta copia el permiso para comprobar esa revisión. Aparece cuando hay pruebas propuestas y un destino de trabajo. Después pide en el chat «Arréglalo y comprueba si funciona».
- **Aprobar r1** aprueba la primera revisión sin dar un permiso nuevo para ejecutar pruebas. Los criterios sin comprobación quedan pendientes.
- **Aprobar y ejecutar** inicia el trabajo desde la pizarra con el agente configurado.

En **Revisar entrega** y en `revisar_entrega.resultado_visible` lee por separado el resultado de cada intento, la coincidencia de la carpeta y el último contraste del mapa. El contraste en vivo necesita la versión de partida, el mismo documento y rama y la cobertura de los archivos aplicados. Una comparación parcial o ausente queda pendiente. La comparación abarca el mapa, que puede incluir otros cambios. Al reabrir el archivo permanece el recibo guardado. El resumen de la última comparación en vivo no se incorpora al dibujo.

El ensayo `node --test tests/ciclo-proyecto.mjs` usa una respuesta programada y el cliente local de Codex sin cuenta. Distingue dos salas con salidas del mismo nombre, mantiene la otra intacta y ejecuta pruebas sobre la copia. También provoca un fallo, reintenta y modifica la carpeta después.

### Claude Code desde la misma carpeta

Elige **Claude Code** en **Conectar mi agente**, o **Conectar otro agente** si ya activaste Codex. Filum registra el servidor de usuario en [la configuración MCP de Claude Code](https://code.claude.com/docs/en/mcp) y dos [controles de mensaje y herramienta](https://code.claude.com/docs/en/hooks). En el perfil normal se usan `~/.claude.json` y `~/.claude/settings.json`. Reabre el cliente en tu proyecto y revisa `/mcp` y `/hooks`. Conserva los permisos de Claude. Si la organización deshabilita los controles, usa un vínculo individual desde **MCP local**.

El mensaje aporta la sesión y la carpeta. El control previo de herramienta añade una referencia de un solo uso a los argumentos. El conector local la retira antes de llamar a la herramienta de Filum. El cambio de turno la invalida. Durante el turno vinculado se deniegan las ediciones directas que Claude envíe a ese control. Un aviso al cliente no puede impedir cambios de otros programas.

Los perfiles JSON conservan los demás valores. El formato del archivo puede cambiar al guardar. Filum guarda bajo la configuración local únicamente sus propias entradas y la información necesaria para retirarlas. Si hay conflicto con una entrada de otro dueño, se detiene. Desconecta el último proyecto antes de quitar la aplicación. Si modificaste manualmente la sección, comprueba el aviso al retirarla.

El ensayo en Linux con Claude Code 2.1.353 se reproduce con `unshare -Urn sh -ec 'ip link set lo up && node --test tests/claude-nativo.mjs'`. El binario carga la configuración, transmite la selección y bloquea una escritura que el perfil de prueba permitía. Sólo se usa un proveedor programado en la misma máquina y un perfil temporal. Para los casos de dos conversaciones y conflictos usa `node --test tests/cliente-claude.mjs` después de compilar también `cargo build --example ventanas`.

### Gemini CLI

Selecciona **Gemini CLI** y vuelve a abrirlo desde tu carpeta. Comprueba `filum_proyecto` en `/mcp` y los controles en `/hooks`. Filum registra el [servidor local](https://geminicli.com/docs/tools/mcp-server/) y [BeforeAgent y BeforeTool](https://geminicli.com/docs/hooks/reference/) en el mismo `~/.gemini/settings.json`. Tu autenticación y las decisiones de confianza del cliente se conservan.

El cierre de Filum durante un turno protegido impide continuar esa operación en otro editor a través de los controles. Con la activación automática, un nuevo mensaje con Filum cerrado vuelve al uso habitual. Al reabrir el proyecto, vuelve a pedir la selección. Un clon separado necesita su propia vinculación.

En una ejecución sin interfaz, Gemini puede omitir del catálogo las herramientas que necesitarían confirmación. Revisa sus [políticas](https://geminicli.com/docs/reference/policy-engine/). Filum no instala una excepción general. Si no puedes activar ambos controles, usa una conexión convencional desde **MCP local**.

La prueba `node --test tests/cliente-gemini.mjs` cubre activación, retirada, interrupción, recuperación y separación. En Linux, `unshare -Urn sh -ec 'ip link set lo up && node --test tests/gemini-nativo.mjs'` usa un perfil de laboratorio, servicio programado y una política efímera para probar el cliente sin una cuenta. Gemini CLI 0.74.1 recibió el catálogo, señaló la selección e impidió que su herramienta de escritura alterase el archivo de control.

### Cursor

En **Conectar mi agente** elige **Cursor**. Usa una ventana con la carpeta real del proyecto. Revisa `filum_proyecto` en los ajustes de MCP y los controles de mensaje y herramienta. El adaptador de escritorio añade entradas de usuario en `~/.cursor/mcp.json` y `~/.cursor/hooks.json`. El nombre de cada herramienta lleva el prefijo `filum_` para reconocerla incluso si el [evento del editor](https://cursor.com/docs/agent/hooks) sólo indica el nombre de la herramienta. El primer paso del chat es `filum_contexto`. Al ampliar una acción, espera a que la pizarra muestre la flecha y a que el MCP confirme su selección.

Con Filum abierto, la conexión automática e individual usa una dirección de bucle local. Si cambia el puerto, la aplicación puede actualizar una entrada que siga bajo su gestión. Vuelve a cargar el servidor en Cursor si aún apunta al puerto anterior. Al consultar el catálogo de herramientas no se obtiene acceso al dibujo. Para cada llamada Filum contrasta la referencia de un solo uso del control con la sesión, carpeta y turno. Si abres varias carpetas y falta la identidad de la copia, Filum pide elegir una. Los demás proyectos pueden seguir trabajando.

Hay un servidor por perfil de Cursor. **Consultar al cerrar** necesita que Cursor pueda iniciar un proceso local, también para los demás proyectos del perfil mientras alguno utilice esa modalidad. En caso de error, abre Filum y elige **Detener al cerrar** para volver al servidor de la aplicación. Si tu versión del editor no admite los controles o no entrega los argumentos actualizados, usa un enlace de **MCP local** para cada chat y comprueba el indicador de acceso. Un cliente sin controles puede usar su propio editor. No des por hecho que una conversación remota o en la nube ejecuta los controles locales.

En Linux, `node --test tests/cliente-cursor.mjs` comprueba el protocolo de los controles con eventos programados, la identidad de la conversación, la reapertura y la ampliación en la misma pizarra. `tests/cursor-nativo.mjs` es un ensayo separado con perfil efímero, red limitada a bucle local, Xvfb, Git, Node, Chromium, ImageMagick y la ruta al ejecutable de Cursor en `FILUM_CURSOR_BIN`. Reserva una pantalla de prueba, un directorio temporal corto y define `FILUM_XVFB=1`. La extensión de prueba sólo registra la identidad del editor y la carpeta. Se comprueban el evento nativo de apertura, los controles cargados y el inventario MCP del editor. La conversación de una cuenta requiere otra prueba.

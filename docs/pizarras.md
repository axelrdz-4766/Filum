<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Guía de Pizarras

[Inicio](../README.md) · [Dibujar](#probar-una-idea-en-el-pizarrón) · [Mapear](#encontrar-dónde-cambiar-el-código) · [Ejecutar](#ejecutar-la-revisión-aprobada) · [Pruebas](#comprobar-la-beta) · [Origen de Filum](#por-qué-existe)

## Abrir Pizarras

Si ya tienes el paquete de prueba, sigue la [guía de escritorio](../escritorio/README.md). La pizarra de ejemplo y las skills de colaboración vienen dentro del ZIP. Puedes conectarte por MCP sin instalar esas carpetas en tu proyecto.

En Linux x86_64 puedes instalar la ventana de escritorio de Filum en tu cuenta. Usa Git, Python 3, Node con npm, Rust estable, GTK 3, WebKitGTK 4.1 y las dependencias de compilación de Tauri 2. El selector de archivos utiliza el portal de tu escritorio. [Dependencias por distribución](https://v2.tauri.app/start/prerequisites/#linux)

```sh
./escritorio/instalar.sh
```

Abre **Filum** desde el menú de aplicaciones. La ventana de inicio recuerda hasta seis destinos locales. Las sesiones libres permanecen fuera de esa lista. El botón MCP distingue la disponibilidad del enlace de la última consulta recibida. En el navegador, la biblioteca ordena primero los dibujos recientes de la carpeta abierta. Puedes crear un documento, abrir un archivo o una carpeta y empezar una **Sesión libre**. En una sesión libre, **Guardar** te permite elegir un archivo nuevo. La copia guardada se abre en su propia ventana. **Inicio** vuelve al selector. Al abrir otra carpeta, el trabajo anterior sigue en su ventana. **Conectar un chat** en el inicio muestra el enlace MCP de la instancia.

Para usar el servidor desde la terminal necesitas Git, Node con npm y Rust estable. Desde el clon de la rama `main`, compílalo e indica la carpeta en la que quieres dibujar.

```sh
npm ci
npm run build
cargo build --release --locked
./target/release/filum /ruta/al/repositorio
```

Abre en el navegador la dirección que imprime Filum. Normalmente será `http://127.0.0.1:4371`. Si ese puerto está ocupado, Filum elige otro sin interrumpir la primera sesión. Puedes pedir un puerto libre con `FILUM_PORT=0` o reservar uno concreto con `FILUM_PORT=4372`. En ese último caso Filum te avisa si ya está en uso.

Escribe `login.filum`, pulsa **Crear documento** para abrir tu pizarra. Elige **Acción** o **Decisión** en la paleta y pulsa el punto del lienzo donde quieras colocarla. Arrastra un paso para moverlo. En **Seleccionar**, arrastra desde un espacio vacío para encerrar varias figuras y flechas. Arrastra cualquiera de las figuras seleccionadas para mover el grupo. **Backspace** o **Supr** borra la selección y las flechas que dependían de los pasos eliminados. Con **Flecha**, pulsa el origen y después el destino. La conexión queda seleccionada para que puedas escribir su etiqueta. **Mover vista** y los controles de zoom te permiten recorrer el diagrama. El inspector permite editar la regla, el motivo opcional, un borrador y una referencia relativa al código.

**Guardar** escribe un archivo JSON legible en la carpeta abierta. El botón muestra **✓ Guardado** al completarse la escritura y vuelve a **Guardar** al editar. Puedes crear tantos documentos como necesites y añadirlos a Git cuando quieras. Desde otro clon puedes abrirlos en la lista de la pizarra o iniciar el binario indicando el archivo concreto.

```sh
./target/release/filum /ruta/al/repositorio/login.filum
```

Si cambias de rama fuera de Filum mientras editas, vuelve a la rama indicada en la vista para guardar. Si otra instancia ya escribió una versión distinta, la pizarra conserva tu edición en pantalla. **Guardar una copia** te permite ponerle otro nombre. **Reintentar guardado** vuelve a comprobar el archivo antes de escribir. Para recuperar el antiguo `.filum/taller.json`, escribe un nombre nuevo y pulsa **Importar pizarra anterior** y **Guardar**. El registro de la metodología sigue en la carpeta `.filum/`.

### Elegir el agente de los botones

Consulta la [matriz de la beta](conexiones.md) para distinguir las conexiones reales, las pruebas con dobles y las operaciones que siguen sin comprobar.

Abre el engrane a la izquierda de **Filum**. En **Agentes**, añade un perfil. **Comprobar configuración** comprueba en tu equipo que existe el programa o la referencia local. La conexión real se contrasta al usarla. Para cambiar de destino elige el perfil, revisa qué fuentes podrá recibir y pulsa **Usar en esta carpeta**. Los cambios de perfil requieren terminar o detener primero el trabajo activo.

**Permisos** explica el alcance. En una ejecución con impacto delimitado, las rutas para comprobar o revisar son de lectura. En **Acceso a los archivos** puedes autorizar rutas concretas para el próximo intento de esa revisión y rama. Un cambio en el comportamiento requiere otra revisión. Si el contrato carece de rutas, se usa el inventario admitido del proyecto.

Los nombres de perfiles y sus límites se guardan en `$XDG_CONFIG_HOME/filum/agentes.json` o en `~/.config/filum/agentes.json`. La configuración del equipo queda fuera del dibujo. Para usar una clave temporal introdúcela en **Solo en memoria**. Si prefieres el llavero de Linux, crea un alias y consulta el identificador asociado a la dirección de envío. Con `secret-tool store --label=Filum aplicacion filum perfil IDENTIFICADOR` se solicita la clave de forma interactiva. Para una variable del servidor, configura el nombre mostrado antes de iniciar Filum. Evita escribir claves en el alias, la dirección o el nombre de un perfil.

El chat conectado por MCP y los botones tienen conexiones independientes. Los permisos de un chat externo se administran también en ese cliente.

Al añadir un perfil puedes ajustar el máximo de llamadas en **Límites del encargo**. Para una terminal se cuentan invocaciones del programa. Si llegas al límite durante el mapeo, conserva la portada y retoma los lotes restantes con **Actualizar mapa**. El perfil integrado de Codex mantiene el mapeo continuo para repositorios grandes. Para ponerle un límite al mapeo, crea un perfil de Codex con el máximo que prefieras.

### Elegir cómo aplicar un cambio

En **Configuración → Permisos** revisa la carpeta, la rama y el perfil. **Controlado** es el modo inicial. Pulsa el modo que quieras usar para activarlo en esta sesión. Elige YOLO por tu cuenta y riesgo. Aplica el parche autorizado y ejecuta las comprobaciones acordadas en la carpeta de trabajo. Usa solo repositorios y procedimientos de confianza.

**YOLO asistido** necesita Linux con `/usr/bin/bwrap`, `/usr/bin/prlimit` y espacios de nombres de usuario disponibles. Al activarlo, Filum comprueba que puede crear el aislamiento. Las pruebas reciben una copia de solo lectura con las fuentes permitidas, las pruebas protegidas del acuerdo y sus entradas declaradas. Cuentan con una carpeta temporal, las herramientas del sistema y Node cuando está disponible. Las credenciales del proveedor, el repositorio original, los sockets del usuario y la red externa quedan fuera de esa ejecución. Las dependencias sin instalar o una prueba que necesite escribir en el proyecto pueden impedir la comprobación.

Si **todos** los criterios pasan, el motor incorpora los cambios comprobados. Una edición concurrente compatible provoca otra comprobación de la combinación. Un conflicto, una cancelación o un criterio pendiente deja el proyecto intacto. Abre **Ver cambios del intento** para revisar la propuesta. La copia aislada y los registros permanecen en el directorio Git local de ejecuciones. Al volver a abrir la pizarra o elegir otro agente, activa de nuevo el modo que necesites. El chat MCP se mantiene en Controlado.

**YOLO directo** modifica el proyecto real. El perfil puede pedir diagnósticos de sintaxis de JavaScript o Python y revisar el diff de los archivos modificados. Filum media esas órdenes, ejecuta los procedimientos que hayas acordado y reserva la copia para un solo escritor de Filum. Confía solo en proyectos y comandos que conozcas. Los procedimientos pueden ejecutar código con tus permisos. El conector carece de órdenes de publicación, commit o push.

**Detener ejecución** interrumpe el trabajo que sigue en curso. Lo escrito permanece en la carpeta, también si falla un criterio. Revisa **Ver cambios del intento → Diferencias observadas en tu carpeta**. La comparación tiene en cuenta archivos de Git y nuevos sin ignorar. Excluye pizarras y recibos exportados. No identifica al autor de cada cambio ni efectos externos. Si cambia el índice, la rama o el contenido mientras llega la propuesta, compara la copia y prepara otro intento.

Al activar cualquiera de los modos **YOLO** permites hasta dos correcciones después del primer intento. El contador aparece sobre el resultado. Filum repite todas las pruebas del mismo acuerdo y guarda cada intento, aunque el siguiente funcione. En asistido se reemplaza la propuesta de la copia. En directo la siguiente edición parte de lo que ya quedó en la carpeta. Si necesitas cambiar la regla, prepara otra revisión.

Las tres entregas comparten el plazo de la operación y el límite de llamadas del perfil. Una petición de lectura también consume una llamada al modelo cuando requiere otra respuesta. Para programas de terminal el contador mide invocaciones del programa, que puede hacer varias consultas internamente. Si hay una respuesta incompleta, una prueba ausente o un fallo que el motor no reconoce como fallo de código, la serie se detiene. Tras una interrupción del servicio consulta el último intento. Volver a abrir la pizarra no inicia otra petición.

### Volver a la parte que falló

En **Detalles del acuerdo → ¿Qué parte comprueba cada prueba?** puedes elegir la salida que acredita cada criterio. La preparación automática también puede proponerla. Revisa la ubicación antes de aprobar. Cuando un criterio falla, **Ver el fallo** muestra en rojo el elemento evaluado y en ámbar los destinos inmediatos por revisar. La marca describe la comprobación, sin adjudicar la causa del problema. Si falta la ubicación, el botón te lleva al recorrido. Un resultado nuevo reemplaza la marca actual y conserva el recibo anterior.

**Preparar corrección** deja un borrador con lo esperado, lo observado, el intento, la versión y las referencias del acuerdo. La persona decide si lo aprueba. En otro equipo puedes leer el resultado de una prueba aislada aunque el directorio privado que la produjo no esté disponible.

Por MCP, usa `contexto` con `alcance: "cambio"` en el paso o su flecha y lee `fallos`. Cada ubicación referencia el nivel y el elemento del origen. En un interior, el nivel contiene el ID de acción. La salida se identifica por el ID de la conexión. El recibo distingue la conexión y la huella del perfil de la aceptación humana.




### Usar Claude Code

En una terminal comprueba `claude --version` y `claude auth status`. Si necesitas iniciar sesión usa `claude auth login`. En **Agentes** elige **Claude Code**, indica el modelo si quieres fijarlo y comprueba el perfil. La comprobación consulta la sesión instalada y no envía archivos del proyecto. La extensión de un editor puede tener una sesión distinta.

El botón inicia Claude Code en una carpeta temporal vacía. Activa el modo seguro, deshabilita herramientas y servidores MCP del programa y entrega la petición por entrada estándar. Los fragmentos adicionales pasan por el control de lectura de Filum. Una política administrada de la organización puede seguir vigente. Usa una instalación de confianza. El límite de llamadas cuenta las invocaciones de Filum. Los límites de contexto y respuesta del perfil sirven para admitir o rechazar datos y no garantizan la factura del programa.

### Usar Gemini CLI

Comprueba `gemini --version` y elige **Gemini CLI** en **Agentes**. Puedes usar la clave que la CLI recupera del llavero, configurar `GEMINI_API_KEY` en el proceso que inicia Filum o usar una sesión de Google admitida por la CLI. Mantén las claves fuera de la carpeta del proyecto y de la pizarra. Si falla el acceso personal de Code Assist, consulta el [aviso de Google](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals) y comprueba el nivel de [facturación de tu proyecto](https://ai.google.dev/gemini-api/docs/billing) antes de usar una clave.

El botón inicia la CLI en una carpeta privada y efímera. Solo esa carpeta recibe confianza temporal. La política desactiva herramientas, MCP y extensiones para esta llamada. Los mensajes intermedios forman una propuesta cuando llega el resultado final. Una advertencia de progreso puede preceder al resultado, pero una sesión cortada o una llamada de herramienta lo invalidan. La cuota de Google se aplica también a las solicitudes que la propia CLI haga internamente.

Un perfil **API compatible** con un modelo Gemini y un perfil **Gemini CLI** usan programas, credenciales y cuotas diferentes. Si la conexión falla, Filum conserva tu elección y la última entrega confirmada. Antes de cambiar de perfil deja terminar la operación o pulsa **Detener**.

### Trabajar con un solo modelo local

Puedes mapear, preparar y ejecutar con el mismo perfil. Abre **Agentes**, selecciona **Ollama local** y escribe el nombre completo que aparece en `ollama list`. El destino predeterminado es `http://127.0.0.1:11434/api/chat`. Si te falta el modelo, descárgalo desde tu terminal, por ejemplo con `ollama pull qwen3:4b-instruct`. Con Ollama iniciado, pulsa **Comprobar configuración** y después **Usar en esta carpeta**.

Filum consulta el modelo con `/api/show`, adapta la ventana al límite anunciado y rechaza los modelos identificados como remotos. Una dirección local puede ocultar un intermediario. Para comprobar que tu instalación funciona desconectada, descarga antes el modelo y repite el recorrido con la red externa bloqueada. También puedes usar un servidor local compatible desde **API compatible**.

Una respuesta truncada o una herramienta fuera de alcance detiene el encargo. El diagnóstico y el último lote confirmado te permiten decidir si ajustar los límites, revisar la propuesta o retomar el trabajo. Filum mantiene tu elección de agente. La prueba del proyecto determina si el cambio funciona.

### Usar una API compatible

En **Añadir perfil** elige **API compatible**. Indica la ruta completa que termina en `/chat/completions`, el modelo exacto y la referencia de credencial. Las direcciones remotas requieren HTTPS y resolución pública. Para servir en tu equipo usa `127.0.0.1` o `[::1]`. Filum fija la dirección al iniciar la petición, evita redirecciones y no reenvía peticiones inciertas. En OpenRouter se exige un proveedor concreto y se desactiva la sustitución. Comprueba también las condiciones del intermediario.

La vista registra las llamadas y el consumo que informa el proveedor. **Límites del encargo** limita solicitudes y salida. La estimación de contexto se basa en bytes y el proveedor aplica su propio tokenizador. Un límite de llamadas no equivale a un límite de facturación. Usa una clave de pruebas con un tope de gasto en tu proveedor.

El modo por fragmentos requiere SSE con cierre explícito. Hasta que el motor recibe y valida la respuesta completa solo avanza el contador de bytes. El agente puede pedir un fragmento de fuente por ruta, versión y líneas. Activa la opción de herramienta nativa si el servidor admite llamadas de función. La lectura por JSON funciona también con esa opción apagada.

### Entender un control del mapa

Abre un documento mapeado, pulsa **Ver flujo** y elige **Guardar**, **Actualizar mapa** o **Documentos**. La pizarra abre el algoritmo registrado y conserva el archivo tal como estaba. También puedes buscar un paso por nombre, símbolo, archivo o entrada HTTP, por ejemplo `GET /api/mapa/estado`. Los resultados indican la acción de origen y el motivo de la coincidencia.

En tu chat conectado por MCP puedes pedir *«¿Por qué llegó un mapa y no me pidió guardar? Muéstrame la rama»*. El agente puede recuperar condiciones y citas con `buscar_en_mapa`, señalar las transiciones con `mostrar_flujo` y comprobar en `contexto.resaltado` qué recibió la pizarra. Pulsa **Escape** para quitar el resaltado. Puedes contrastar la línea citada desde la ficha cuando el repositorio está disponible.

### Conectar un chat y dibujar

Abre la pizarra y pulsa **MCP local** en el pie.

- **Con tu carpeta habitual** elige **Conectar mi agente** y selecciona Codex Desktop, Claude Code, Gemini CLI o Cursor. Revisa el acceso y los controles del cliente. Abre una conversación nueva en esa copia, selecciona una caja y pregunta «¿qué tengo seleccionado?». Si hay varios dibujos, comprueba el código que te da el chat y pulsa **Conectar** en el elegido. Lee la [guía de conversaciones](conversaciones.md) para elegir la modalidad, comprobar el resultado y retirar la conexión.
- **Con un proyecto de conversación aparte en Codex Desktop** elige **Nuevo chat → Preparar Codex Desktop**. Sigue la [guía del chat dedicado](chat-de-filum.md).
- **Con Codex CLI** abre **Nuevo chat → Copiar inicio para Codex CLI**. Pégalo en una terminal de tu proyecto. El comando de esta sesión configura Filum, pide un entorno de lectura y deshabilita control de pantalla y navegador en la CLI compatible. El cliente puede tener otras integraciones configuradas. Comprueba la pizarra que te indique antes de seguir.
- **Con otro cliente** copia el enlace en **Nuevo chat** y úsalo como servidor HTTP de MCP. Es privado y vale para la primera conexión en los próximos tres minutos. Copiar uno nuevo invalida la invitación pendiente. No lo publiques. Para clientes que guardan la dirección entre sesiones usa la opción permanente.
- **Si el chat ya tiene la dirección permanente**, pídele que consulte Filum. Compara los seis caracteres con tu chat y pulsa **Conectar**. El nombre lo declara el propio cliente.

Estas opciones permiten leer y dibujar, mapear, proponer y entregar parches sobre revisiones vigentes en modo controlado. La persona aprueba en Filum. Para el proyecto, **Duración del acceso** empieza en **Mientras Filum esté abierto**. También puedes elegir **30 minutos** o **Hasta que lo desconecte**. Una invitación de un solo uso concede hasta 30 minutos en el documento abierto. Puedes retirarla desde el mismo panel. En **Ajustar acceso** puedes limitar el chat a explorar o dibujar y elegir si confías en sus diálogos de aprobación. MCP no activa los modos YOLO. Estos controles se aplican a operaciones de Filum. Para limitar las herramientas propias del editor, usa sus ajustes.

Si el transporte del cliente no envía un ID de sesión, configura un valor Bearer aleatorio exclusivo de 32 o más caracteres. Usa un valor nuevo por cliente. Sirve para reconocerlo durante las rondas y también necesita tu autorización. Mantén las claves de proveedor fuera de este campo.

#### Ejemplo con Codex CLI y dirección permanente

Si prefieres configurar un cliente convencional, copia el enlace **MCP** de la ventana o de la terminal del proyecto que quieres compartir. Esta modalidad tiene su propia configuración de permisos. Registra ese enlace en Codex y abre un chat que cargue esa configuración. El siguiente comando usa el puerto habitual.

```sh
codex mcp add filum --url http://127.0.0.1:4371/mcp
```

Con el documento abierto, comprueba el nombre junto a **Pizarra MCP**, selecciona una decisión y escribe en el chat *«Usa Filum. Si la sesión ha expirado, propón una salida que regrese al formulario»*. También puedes pedir el primer boceto con el lienzo vacío. El lápiz de **Codex** dibuja cada paso y cada conexión a su ritmo. Un primer boceto grande se encuadra automáticamente. **Ver todo** vuelve a encuadrar el flujo y los puntos del fondo acompañan el desplazamiento y el zoom. El origen de cada figura puede situarse entre 0 y 20 000 en ambos ejes. Al empezar a editar puedes tomar la caja al primer intento. **Ver cambio** te lleva a la zona afectada y la preferencia de movimiento reducido del sistema activa el resaltado estático. Puedes editar cualquier parte o pulsar **Deshacer último cambio de Codex**. Filum conserva tus ediciones posteriores y las conexiones que dependen de ellas. **Guardar** conserva ese último cambio reversible en el documento, disponible también al reabrir. Un pendiente guardado con una versión anterior sigue esperando tu decisión.

Cada servidor abierto desde la terminal comparte el último documento que abriste en él. Si hay dos servidores, usa nombres distintos al registrarlos en Codex y comprueba el archivo en cada uno antes de pedir un cambio. Para compartir otro, ábrelo en la lista. El servidor escucha en localhost. Si eliges otro puerto con `FILUM_PORT`, usa ese mismo puerto al configurar el MCP. El contenido que Codex consulta se transmite mediante tu sesión de Codex.

### Diseñar sobre lo que hace el software

Selecciona un grupo en la portada para ver sus acciones y abrir una directamente. **Otras acciones** reúne las que el mapa todavía no asignó a un grupo y muestra ejemplos de su contenido.

En el interior de una acción, **Actual** muestra el flujo observado. Cuando la ruta se detenga en una decisión, elige la salida que te interesa para continuar. **Volver al desvío** recupera tu lugar. En recorridos largos, usa el **Minimapa** para desplazarte y **Ruta** para volver al tramo activo.

Pulsa **Diseñar aquí** y cambia una caja, añade una salida o pide a tu agente que la dibuje. **Comparar** marca las altas, los cambios y las retiradas y muestra la lista de diferencias. **Actual** conserva las citas que describen el programa. **Propuesta** recupera tu alternativa y su último deshacer. Al actualizarse la acción se combinan los campos independientes. Si las dos versiones cambian el mismo campo de forma distinta, Filum te pide elegir qué conservar.

**Guardar** conserva la propuesta en el archivo. Puedes encontrar los diseños en **Historial**, incluso si su acción desapareció del mapa. Pulsa **Descartar diseño** para retirar esa alternativa. Los contratos que ya creaste conservan su propia revisión.

### De una acción a un contrato

Para empezar basta con decir qué esperas que ocurra en el paso elegido. Por ejemplo, *«Si la sala se llena, avísame antes de pedir mis datos»*. **Preparar cambio** pide al agente que proponga el acuerdo. **Crear borrador** conserva tu idea en la pizarra sin llamar al agente. En **Detalles del acuerdo** puedes concretar las condiciones. Si al revisar falta una comprobación, elige **Completar borrador**.

Si abriste el dibujo fuera del proyecto, ve a **MCP local → Vincular repositorio**. Elige la carpeta en la aplicación o pega su ruta en el navegador. Puedes mapearla o profundizar una acción sin abrir otra pizarra. La relación dura esa sesión. Si cambias de rama, vuelve a la original o reabre el dibujo para vincular otro destino. **Guardar** sigue escribiendo el dibujo donde lo abriste. Antes de ejecutar, verifica la rama del proyecto vinculado.

1. Selecciona una caja, una decisión o una flecha. Pulsa **Proponer cambio** o pídeselo al chat con permiso para dibujar. Filum registra el origen, cómo funciona hoy, la petición, qué debe conservarse y cómo reconocer el resultado.
2. Para cambiar una bifurcación, activa **Cambiar salidas del flujo**. Alterna **Hoy** y **Propuesta** en el mismo pizarrón. Los cambios sencillos de texto se revisan en la ficha.
3. Si partiste de una propuesta, revisa la descripción que Filum preparó a partir del dibujo. Escribe qué cambia y pulsa **Preparar cambio**. **Alcance técnico** distingue los archivos a modificar, los que hay que comprobar y los que necesitan revisión. Puedes abrirlo para leer el motivo de cada uno. Lee qué se conservará y cómo se comprobará. Resuelve las preguntas pendientes y pulsa **Revisar para aprobar**. **Aprobar y ejecutar** inicia el trabajo en la rama indicada. **Historial** recupera la petición y sus resultados desde cualquier nivel del documento. Puedes aprobar en la ficha o en un cliente MCP que admita confirmación interactiva. **Aprobado · por implementar** identifica la revisión elegida. Si la corriges, la revisión aprobada sigue disponible junto al nuevo borrador.
4. Pulsa **Guardar**. El archivo `.filum` incluye el dibujo y las revisiones. En otro chat, selecciona el mismo paso y pide *«Usa Filum. ¿Cómo funciona hoy, qué revisión está aprobada y cómo sabremos si se cumplió?»*. La herramienta `contexto` con `alcance: "cambio"` devuelve esos datos.

Para compartir el acuerdo basta con copiar el archivo. Quien lo reciba puede abrirlo con `./target/release/filum /ruta/mi-dibujo.filum` incluso en una carpeta sin Git. **Documentos → Guardar como…** crea una copia que se puede editar o vaciar por separado. Las citas viajan dentro del archivo. Al abrirlo junto al código puedes contrastarlas con las fuentes.

### Ejecutar la revisión aprobada

Desde una caja de la pizarra con una ruta escrita a mano, **Preparar cambio** contrasta el archivo al empezar y al terminar de preparar el primer borrador. Si alguien lo modifica durante ese tiempo, tu petición sigue disponible. Si cambió después, comprueba las diferencias y decide si el acuerdo sigue siendo válido antes de autorizar otra vez el inicio de la ejecución. La revisión aprobada se conserva.

En la ficha de la revisión comprueba el destino Git. En **Procedimientos de prueba**, indica para cada criterio el ejecutable de confianza y sus argumentos, uno por línea. Guarda esos procedimientos locales antes del intento. Un criterio sin procedimiento aparecerá como pendiente. Filum fija una huella de la prueba al guardarla. Si el parche la sustituye o Node omite los casos, pide revisar la comprobación. [Qué se comprueba y cómo recuperar un intento](../metodo/verificacion-local.md).

Pulsa **Ejecutar r1** o pide a tu chat con permiso para trabajar que use `consultar_ejecucion` e `iniciar_ejecucion` y entregue su primer parche mediante `entregar_parche`. El botón utiliza el perfil activo en la pizarra. Filum conserva la primera entrega y aplica los cambios compatibles en la carpeta de trabajo. Ante líneas superpuestas puedes abrir **Ver cambios del intento**. El índice de Git conserva lo que ya tenías preparado.

Tras aplicar un parche, Filum pide al perfil activo que actualice las acciones afectadas si existe un reconocimiento local compatible de ese archivo y esa rama. El resultado de las pruebas se conserva aunque el mapa siga en revisión. Si falta la base local, comprueba la carpeta y pulsa **Actualizar mapa**. Abre el recibo y **Archivos modificados** para contrastar los cambios con el alcance previsto.

### ¿Qué recibiría otra persona?

[Probar con una taquilla de cine](../metodo/evaluacion/entrega/README.md). El ejercicio genera una corrección local que aún falta en la versión que compartirías.

Abre **Revisar entrega** desde el resultado del paso o desde **Historial**. Elige **Mi carpeta** para ver lo que tienes ahora, **Preparado en Git** para el siguiente commit o **Último commit** para la última versión registrada en este equipo. En **Comparar otro commit** puedes pegar el identificador completo de otra versión local.

Por ejemplo, cambiaste un saludo y su prueba pasó. Si el último commit tiene otra versión del archivo, al compartir ese commit podrías enviar el saludo anterior. Pulsa **Ver diferencia** para contrastar la primera línea distinta. Si hay más archivos, puedes compararlos en **Archivos del cambio**. Abre el criterio para ver qué se probó. Revisa los avisos sobre otros intentos. **Preparar resumen** vuelve a consultar el destino y selecciona el texto al inicio de la ficha. Puedes copiarlo o pulsar **Volver al detalle** para recuperar la comparación. Filum no envía nada a terceros.

La coincidencia describe archivos, con las [entradas y límites documentados](../metodo/verificacion-local.md). El resultado original conserva su fecha y sus criterios. La decisión de aceptar, los cambios en Git y la publicación siguen en tus manos.

Filum abre documentos v1–v9 sin reescribirlos. **Guardar** usa como mínimo v7 y mantiene la versión si es superior. Las ubicaciones por criterio y los recibos con conexión, modo y huella de perfil se conservan en v9. La autorización de YOLO, las claves, los alias del llavero y las copias de ensayo quedan fuera del archivo. Los recibos con captura y las entradas de prueba declaradas necesitan v8. Conserva los IDs, los sellos de las revisiones, las referencias y los recibos. Las explicaciones se vinculan a la huella de la ficha. Si cambian sus condiciones o fuentes, se conserva el texto para revisión. El diseño propuesto y el impacto de una revisión viajan en el mismo archivo. El código vive en el repositorio. **Guardar evidencia en el repo** exporta parches y resultados nativos a `.filum/ejecuciones/`. Comparte esa carpeta junto con el documento si quieres que otra persona pueda contrastar los archivos completos. Al abrir un archivo suelto, **Vincular repositorio** permite leer las fuentes históricas disponibles en Git y compararlas con la copia elegida. La pizarra guarda la captura de trabajo de cada intento en el directorio Git privado de la copia que lo ejecutó.

### Probar una idea en el pizarrón

Dibuja un pedido y la decisión «¿Está completo?». Conecta **No** con «Pedir datos» y dibuja una flecha de vuelta a la pregunta. Conecta **Sí** con «Enviar». Pulsa **Recorrer** junto al zoom. Sigue **No**, vuelve a la pregunta y prueba **Sí**.

- Elige un paso antes de recorrer para empezar ahí. Si hay varias entradas y ninguna seleccionada, Filum te deja elegir.
- Al señalar una salida se ilumina su destino. También puedes seguir la flecha en el lienzo. **Camino recorrido** te lleva a una visita anterior sin cambiar el dibujo. Al salir recuperas la selección y la vista.
- Desde siete pasos, **Minimapa** permite desplazarte por el dibujo. Puedes abrirlo también en móvil.
- **Proponer cambio aquí** parte del paso que estás viendo. Mientras recorres, el chat puede consultar las últimas 12 visitas, incluidas las salidas que elegiste. La ruta de la sesión se retira al salir. El borrador se revisa antes de aprobarlo.
- Si un camino regresa a la misma pregunta, **Vuelve aquí** indica que el dibujo lleva de vuelta sin otra elección. **Puede volver** indica que depende de otra decisión. **Sale del ciclo** deja atrás esa pregunta y puede continuar hacia otros pasos. Si falta una salida, Filum se refiere al nivel que estás mirando.
- En el resultado, **Probar otra salida** recupera la pregunta. Elige otra rama y compara los recorridos. El trazo discontinuo indica la salida anterior. Si la decisión se repite puedes elegir en qué visita quieres cambiar de camino. Comparar deja el dibujo en su estado original.
- Este recorrido simula decisiones. Para comprobar lo que ocurre en el software hace falta observar su ejecución.

### Encontrar dónde cambiar el código

Para explorar un mapa con sus citas, abre el [ejemplo del cine](../examples/cinema/).

Abre o crea un documento y pulsa **Mapear repo**. El botón usa el perfil que elegiste para la carpeta. También puedes pedir *«Mapea este repo con Filum»* en el chat conectado. Floorplan reconoce la estructura y los consumidores en la copia Git abierta. La skill `filum-mapear` guía la lectura de los archivos por lotes hasta encontrar las decisiones y sus efectos. La pizarra muestra la cobertura y conserva el progreso en el directorio Git privado de esta copia. Un mapa parcial se puede abrir, examinar y retomar. **Actualizar mapa** vuelve a examinar la copia de trabajo y, si hay trabajo pendiente, lo retoma con el perfil activo. La actualización compara el inventario efectivo con el último reconocimiento de esa copia y consulta el diff desde su commit base. El agente recibe los archivos modificados y sus dependencias directas pertinentes. Los archivos nuevos sin commit también cuentan. Un commit que solo publica contenido ya reconocido conserva su cobertura. Las acciones sencillas se presentan en una ficha con un nombre breve y los campos Entrada y Resultado. Seleccionarla abre las fuentes y, cuando existe, el ejemplo del ensayo. **Abrir recorrido** permite seguir acciones con una secuencia acreditada. Las relaciones de uso y pertenencia se consultan por separado. Las flechas del recorrido requieren evidencia. Pulsa **Guardar** para escribir el resultado en el documento.

Abre una acción con doble clic o con **Abrir flujo**. La ruta superior te devuelve a la vista anterior. Puedes buscar por nombre, archivo o símbolo. Selecciona un paso y pregunta en tu chat *«¿dónde cambio esto y qué debo conservar?»*. La ficha distingue el código responsable, los consumidores conocidos, las pruebas disponibles y las referencias que necesitan una revisión. Pulsa una fuente para leer el fragmento de la copia abierta y comprobar si coincide con la revisión del mapa. **Seguir recorrido** permite avanzar y elegir una salida en cada decisión. **Guardar** conserva el mapa estructurado, sus fuentes relativas y tus ediciones en un documento `.filum`. Los documentos anteriores también se pueden abrir. Al abrirlo desde otro clon puedes recorrerlo directamente.

Para revisar una ficha heredada, abre **Mejorar lenguaje** y elige **Esta acción** o **Todo el mapa**. El agente recibe los textos de cada ficha y su flujo, incluidas las referencias del flujo. Primero verás una comparación. **Aplicar al dibujo** adopta los rótulos en memoria y **Guardar** los escribe en el archivo. La regla observada se consulta desde **Regla exacta**. Si una explicación quedó desactualizada, se conserva para revisión y la ficha vuelve a su texto de origen.

La portada aparece en cuanto se puede navegar. Mientras el indicador cuenta las acciones revisadas, puedes abrir una ficha, editar el dibujo y pulsar **Guardar** para conservar la versión visible. Abrir una acción pendiente pide que se revise a continuación. Termina primero la acción en curso y se alternan las solicitudes con turnos ordinarios. Cada entrega posterior actualiza una acción. Una salida **Pendiente** permite seleccionar el último paso acreditado y consultar qué evidencia falta. Si una revisión falla, **Actualizar mapa** vuelve a intentar esa ficha.

Prueba **Mapear el repositorio → Actualizar mapa**. En **Quién hace qué** puedes seleccionar al participante y su paso, ver qué símbolo lo implementa y abrir la línea correspondiente. **Desenlaces** muestra qué condición llevó a un resultado, incluido un error o una operación que dejó el dibujo igual.

El MCP permite consultar el mapa por partes. `contexto` con `alcance="orientacion"` identifica archivo, versión y selección. `buscar_en_mapa` con `compacto=true` devuelve cinco coincidencias por página. Una flecha incluye su decisión, su consecuencia y los dos extremos. Una cita breve incluye la huella para contrastar su código. `detalle_mapa` con `accion_id` y `elemento_id` abre citas y vecinos sin alterar la pizarra. Estos tres métodos permiten investigar antes de mover la vista. `mostrar_flujo` acepta una secuencia de relaciones o `tramos` conectados por pasos que abren otras acciones. Confirma el destino visible con `contexto.resaltado`. Los clientes que omitan el alcance siguen recibiendo el contexto completo.

Con la pizarra abierta, pide en el chat «Muéstrame» seguido de un rótulo de tu mapa. El agente puede usar el rótulo exacto de la pizarra en `mostrar_flujo` y confirmar la subacción abierta con `contexto`. Si el rótulo corresponde a un paso local, queda seleccionado. Los nombres repetidos se distinguen por su acción.

Desde la terminal, `filum --inventario /ruta/al/repo` imprime el inventario local en JSON y `filum --filum-mapear` muestra la guía que recibe el agente. Mapear envía las fuentes pertinentes a la conexión elegida. Para explorar un mapa guardado basta con abrir la pizarra.

### Comprobar la beta

Para comprobar la práctica, los bucles, el protocolo y la recuperación con una copia sin historial, sigue la [prueba corta](development.md#comprobar-la-beta). La serie completa usa un clon con historia porque recupera dibujos de una revisión anterior. Las pruebas que invocan el CLI real de Codex se ejecutan por separado y consumen uso de tu cuenta.

Tras la compilación, instala Chromium con `npx playwright install chromium` y ejecuta `FILUM_BIN=./target/release/filum npm run test:taller`. Para usar tu Chrome instalado, indica su ejecutable en `FILUM_CHROMIUM`. La prueba separada con Codex real necesita una sesión autenticada y se inicia explícitamente con `FILUM_BIN=./target/release/filum node --test tests/codex-real.mjs`. Ambas usan repositorios y perfiles de navegador temporales.

Para probar la creación de un mapa desde el chat en otro repositorio usa `FILUM_BIN=./target/release/filum node --test tests/mapa-chat-real.mjs`. Esta prueba usa tu cuenta local de Codex y puede consumir créditos.

En la pizarra, las teclas **1–5** eligen Seleccionar, Mover vista, Acción, Decisión y Flecha. **Ctrl + rueda** acerca o aleja alrededor del puntero. Arrastra el divisor de detalles para leer código con más espacio. También puedes enfocarlo con Tab y ajustarlo con las flechas. En pantallas estrechas el panel se ajusta hacia arriba o abajo.

## Por qué existe

Filum nació durante el desarrollo de Infinite. Un login tomó dos días de trabajo con agentes. Al detener el desarrollo para entender qué ocurría, Axel encontró un backend que funcionaba, pero cuyo comportamiento se había alejado de la arquitectura que tenía en mente. Las decisiones estaban repartidas entre conversaciones, documentos, ramas y pruebas. Hasta una pregunta tan concreta como «¿qué hace hoy el agente minero?» se había vuelto difícil de contestar.

Floorplan le permitió orientarse en el backend. En el mapa que obtuvo podía seguir una llamada entre componentes. Para decidir qué cambiar necesitaba abrir el minero y entender cuándo intervenía, si cargaba su perfil, qué decisiones tomaba y qué le entregaba al siguiente agente. Una flecha hasta una API resolvía una parte de esa duda. Reconstruir el algoritmo y compararlo con la intención original exigía más trabajo.

Axel combinó ese mapa con una organización del contexto por niveles (ICM), OpenSpec y contratos de trabajo más pequeños. En su experiencia, un agente recién abierto podía ubicarse mejor y los cambios se acercaban más a lo que había pedido. Esa observación personal motiva Filum. Medir cuánto ayuda cada elemento sigue siendo una pregunta abierta.

## Qué debería poder hacer una persona

Quien desarrolla software, o conoce un problema y quiere aprender a resolverlo con software, debería poder señalar una acción y explicar **para qué existe, cuándo empieza, de qué depende, cómo decide y qué ocurre al terminar**. Si puede defender ese recorrido y sugerir una mejora con fundamento, ya comprende algo importante del sistema. Puede profundizar hasta el código cuando lo necesite.

Puedes partir de un sistema que ya existe o de una idea propia.

- **Al abrir un proyecto existente**, la primera petición puede ser «hazme un mapa general porque todavía no sé dónde trabajar». El agente reconstruye lo que encuentra. La persona revisa el mapa, entra en una acción y señala «así funciona hoy, pero aquí quiero que suceda otra cosa». El mapa debe permitir distinguir lo que se encontró en el código, lo que se infirió y lo que efectivamente se observó en una ejecución.
- **Al empezar algo nuevo**, la persona puede dibujar libremente un algoritmo o diseñarlo junto con el agente. El modo asistido es la experiencia preferida. Cualquiera de los dos puede empezar, completar un paso o cuestionar una decisión. La persona decide cuándo el diseño expresa suficientemente bien lo que quiere construir.

## Del algoritmo al trabajo ejecutable

Un diagrama responde «¿qué ocurre cuando alguien usa el sistema?». Las fases, etapas y contratos responden «¿cómo vamos a construir o cambiar ese comportamiento?». Sus límites pueden ser distintos. Una acción puede contener varias decisiones y un contrato puede cubrir varias acciones relacionadas.

| Concepto | Cómo lo usamos en Filum |
| --- | --- |
| Acción | Una unidad de comportamiento que se puede abrir. Desde fuera vemos su relación con el sistema. Dentro vemos los pasos, las decisiones y sus consecuencias. La imagen del *cubo* expresa esa posibilidad de profundizar. |
| Fase | Un objetivo de desarrollo que agrupa trabajo con un propósito común. Implementar el login de una aplicación sencilla podría caber en una fase. |
| Etapa | Una parte de la fase que se puede razonar y revisar por separado, como preparar formulario y endpoint, o implementar el procesamiento de credenciales. |
| Contrato | Un encargo digerible para un agente. Identifica la intención, el contexto necesario, las decisiones vigentes, los límites del cambio, el punto de partida y la evidencia esperada al terminar. Una etapa puede necesitar uno o varios. |

Pedir «haz un login» deja abierta hasta la pregunta de para qué sirve. Un formulario local para observar peticiones y una entrada a cuentas reales pueden parecer idénticos en un boceto. En modo asistido, hablar del propósito antes de elegir la arquitectura evita que el agente dedique días a resolver un problema distinto. El tamaño adecuado de un contrato depende de si podemos explicar qué cambia y reconocer el resultado cuando lo veamos.

En esta beta se ejecuta una revisión de un contrato por vez desde su ficha o desde un chat conectado. La fase y la etapa ayudan a situar el cambio. Si ya hay trabajo en otra acción, Filum verifica las diferencias al recibir el parche.

Una vez aprobado un contrato, el agente puede avanzar dentro de sus límites. Si descubre una decisión que afecta el comportamiento, el alcance o la validación, deja una pregunta vinculada a la acción y espera la resolución conjunta. Por ejemplo, si un formulario necesita distinguir dos fallos que el servidor comunica de manera idéntica, ampliar el endpoint es una decisión que debe poder discutirse antes de implementarla. La ejecución independiente de secuencias más largas queda abierta para el futuro.

## Qué significa «terminado»

Un borrador permite discutir cambios mientras la revisión aprobada sigue vigente. La evidencia de una prueba debe identificar el contrato, su revisión y el commit evaluado. Al aprobar otra revisión, el resultado anterior conserva su valor histórico. Verificar la revisión nueva requiere evidencia que le corresponda.

La notificación del agente, el resultado de una prueba y la aceptación humana expresan hechos diferentes. La persona puede revisar el diff, ejecutar el recorrido real y marcar su aceptación. También puede descubrir que una prueba pasó y aun así el comportamiento le resulta equivocado. La vista debería permitir entender qué ocurrió al consultar el estado de una acción, incluso cuando esas señales difieren. Los colores de avance, atención y fallo son una posibilidad de presentación.

## Conservar el porqué

Imagina que vuelves a un proyecto después de nueve meses y encuentras Redis. Saber dónde está conectado ayuda a ubicarlo. Saber que en hora pico se repetían consultas costosas y que el usuario podía tolerar datos de hace un minuto te permite decidir si todavía lo necesitas. Esa es la clase de pensamiento que vale la pena conservar junto a una acción principal.

La persona puede anotarlo o pedir al agente que redacte lo que acaban de discutir. Si nadie registró el motivo, el espacio queda vacío. Más adelante se puede completar. Si el agente reconstruye una explicación posible a partir del código, debe quedar expresada como hipótesis. El uso personal permite mantener este registro sin exigir cuentas, autorías formales, fechas manuales ni una justificación para cada conexión trivial.

El kit guarda en `.filum/` un registro versionable en Git y legible por humanos y agentes. Otro chat o un clon pueden recuperar qué regla está vigente, qué falta resolver y qué evidencia existe. Por separado, el archivo `.filum` de la pizarra conserva el diagrama, las decisiones y los resultados portables. [Formato del registro](../metodo/registro.md)

## Qué sigue y qué queremos aprender

La investigación inicial orientó la selección del kit. El objetivo es crear una herramienta que Axel pueda usar en proyectos grandes, que otros desarrolladores puedan aprovechar y que sirva como muestra pública de su criterio de ingeniería cuando se abra el repositorio. Estas preguntas siguen orientando sus versiones. [Procedencia de las decisiones del método](../metodo/fuentes.md)

- **Mapeo y trazabilidad.** Estudiar qué permiten hacer Floorplan, NodeSpec y ReqSeq desde el descubrimiento de un flujo hasta su relación con el código y las pruebas. [Floorplan](https://github.com/haydenschmitty/floorplan) · [NodeSpec](https://github.com/NodeSpec/NodeSpec) · [ReqSeq](https://github.com/ThomasBirkmaier/ReqSeq)
- **Método de trabajo.** La primera metodología combina la experiencia de Infinite con aportaciones de OpenSpec, Spec Kit y otras fuentes. Falta observar cuánto trabajo exige mantener el registro al construir la propia aplicación. [Decisiones y fuentes](../metodo/fuentes.md)
- **Evidencia experimental.** En el primer piloto, los cuatro parches que recibieron solo el historial y los cuatro que recibieron además la regla vigente pasaron las pruebas. El efecto en cambios más complejos sigue abierto, al igual que el del diseño visual. [Pregunta, resultados y primeros parches](../metodo/evaluacion/PILOTO.md)

- **Lectura de sistemas.** El [piloto de 24 sesiones](../metodo/evaluacion/sistemas/README.md) estudió si exigir el uso del mapa mejoraba las respuestas de un agente. Queda por contrastar cuándo ayuda a una persona a predecir, explicar y cambiar un proceso en un proyecto que acaba de conocer.

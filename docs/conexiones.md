<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Qué puede hacer cada conexión en la beta

**Los botones y el chat se eligen por separado.** Si recibes una pizarra, puedes abrirla y leer su historial antes de conectar un modelo. Para ejecutar, comprueba la carpeta, la rama, la revisión y las fuentes. La autorización de quien creó el archivo se queda en su equipo.

| Quiero… | Por dónde empezar |
|---|---|
| Usar el chat de la carpeta donde está mi código | [Conectar mi agente](conversaciones.md). Comprueba que el chat lea tu selección antes de pedir cambios. |
| Que mi chat me enseñe una decisión | [Conectar por MCP](pizarras.md#conectar-un-chat-y-dibujar), y preguntar por la acción. Para limitarlo a lectura, elige **Ajustar acceso → Explorar**. |
| Dibujar desde el chat | Conecta el chat a la pizarra. Podrás pedirle el dibujo o proponer un cambio antes de aprobarlo. |
| Usar los botones sin depender de un chat abierto | [Configuración → Agentes](pizarras.md#elegir-el-agente-de-los-botones). Elegir un perfil disponible para esa carpeta. |
| Comprobar una entrega en otra computadora | Abrir la ficha del acuerdo. El recibo indica qué se probó. Revisar si las fuentes locales coinciden y si está disponible el paquete de evidencia. |

## Qué se comprobó

Pruebas de C-089/r1 en Linux x86_64, Chrome 159, Node 24.21.0 y Git 2.56.1. **Verificado** se limita a la operación y la versión ensayadas. **Experimental** indica una prueba parcial o sólo simulada. Un requisito ausente se indica expresamente. El estado de la conexión no certifica la calidad de una solución nueva.

### Desde los botones

En cada repositorio temporal, una función devolvía «Adiós». Cada perfil debía mapearla, preparar el cambio a «Hasta pronto», dejar la función disponible y pasar una prueba suministrada después del mapeo. Se hizo una revisión simulada antes de ejecutar. Un proceso independiente comprobó el resultado de Node antes y después, el contenido exacto del módulo y la integridad de la prueba. Se contrastó el intento con MCP y el sello con el documento guardado. El refresco se comprobó por separado.

| Conexión de Filum | Versión o modelo observado | Resultado del recorrido en Controlado |
|---|---|---|
| Codex CLI | 0.177.3, modelo predeterminado de la sesión | Verificado desde el mapa hasta el recibo y el refresco. La CLI no indicó el nombre del modelo en este ensayo. |
| Gemini CLI | 0.74.1, `gemini-3.5-flash-lite` con API de Google | Verificado desde el mapa hasta el recibo y el refresco. |
| API compatible | Venice, `deepseek-v4-1-flash-1214` | Verificado desde el mapa hasta el recibo y el refresco. |
| API compatible | Venice, `gemini-3-5-flash-lite` | Verificado desde el mapa hasta el recibo y el refresco. Es una conexión distinta de Gemini CLI. |
| Ollama | 0.35.1, `qwen3:4b-instruct`, sólo red local de prueba | Experimental. Terminó el mapa. En la propuesta de comprobación perdió los dos guiones de un argumento. La revisión detuvo el ensayo antes de ejecutar. Otra tarea sí llegó a una entrega comprobada. |
| Claude Code | 2.1.353 | **Sin probar con cuenta real**. Se verificó la respuesta ante la falta de sesión y se ensayó el adaptador con un proceso simulado. |

También se probó localmente `deepseek-r1:1.5b` durante C-082. Hubo respuestas truncadas y un mapa incompleto. Se mantiene experimental. Otros modelos, proveedores compatibles y combinaciones sin observación directa, incluido OpenRouter, siguen siendo experimentales.

### Por MCP

Los ensayos de lectura usaron dos salas con la misma salida «Sin lugares». Cada ejecución sorteó IDs y un código por sala. El cliente debía localizar la Sala Norte, mostrar su flecha en la pizarra y confirmar el resultado. Otra sesión leyó la selección y el programa de prueba comprobó el resaltado visible y los bytes del archivo.

| Cliente | Lo que se observó | Límite |
|---|---|---|
| [Proyecto de Codex Desktop](chat-de-filum.md) con app-server 0.177.3 | El chat señaló la salida exacta. El control impidió que una llamada posterior llegara al servidor de pantalla simulado. La siguiente consulta confirmó el mismo paso. | Motor de Codex en Linux y respuestas prefijadas. Se probó contra el servidor de Linux y el ejecutable de Windows bajo Wine. Queda pendiente la interfaz nativa de Codex Desktop en Windows. |
| Codex CLI 0.177.3 | Un chat real eligió las herramientas, mostró la rama y devolvió el código correcto. También dibujó una salida y reconoció una edición humana simulada tras reabrir. | El primer intento sin interfaz se bloqueó por la confirmación de la propia CLI. En el ensayo posterior, sólo las herramientas necesarias de esa instancia temporal pudieron ejecutarse sin diálogo. |
| Gemini CLI 0.74.1 con Google | Un chat real señaló y confirmó la rama. El último intento devolvió el código pedido sin incluir el de la otra sala. | Dos intentos detenidos por una herramienta de narración de la CLI. Una respuesta posterior añadió el código de la otra sala. Se conservó como fallo de precisión. |
| Cursor 3.34.23 y VS Code 1.150.0 | Una extensión de ensayo con el SDK MCP 1.32.3 abrió una acción y envió una propuesta. Se comprobó la flecha y se deshizo el cambio en la pizarra. | Verificado en el proceso del editor mediante esa extensión. La conversación nativa de cada editor y Claude dentro de VS Code quedan sin verificar. |

La facturación, el inicio de sesión y los permisos de la aplicación que aloja un chat dependen de ese cliente. **Explorar** en Filum permite leer y señalar. El acceso del propio chat a otras herramientas o carpetas se administra fuera de la pizarra.

### Un acuerdo, tres modos

Se usó un segundo programa. Con cero plazas debía avisar «Sala llena» y con una debía mantener «Reserva confirmada». Antes del cambio fallaba el primer criterio y pasaba el segundo. DeepSeek por Venice generó el mapa. Qwen preparó el borrador localmente. El primer borrador agrupó dos órdenes en una fila. Durante el ensayo se reforzó la validación de argumentos y se reunieron las razones compatibles sobre un mismo archivo. En la repetición se conservaron las dos preguntas del modelo. La persona simulada las resolvió, vinculó el primer criterio al resultado y aprobó r1 sin ejecutar.

| Modo y conexión | Efecto observado en copias separadas del mismo acuerdo |
|---|---|
| Controlado, cliente MCP programado | Cierre antes de entregar, reapertura por otro cliente, recuperación del mismo intento. Dos envíos del mismo parche dejaron una aplicación y un recibo. |
| YOLO asistido, DeepSeek por Venice | Se comprobaron los dos criterios en aislamiento y se incorporó el cambio. El control externo repitió ambas pruebas en la carpeta. |
| YOLO directo, Qwen por Ollama | Se modificó la carpeta desechable y pasaron ambas comprobaciones. Se aisló la máquina de pruebas del exterior. El modo directo del producto trabaja sobre el proyecto elegido. |

Las tres copias terminaron con el mismo código y la misma huella del árbol probado, con identificadores de intento distintos. Los cambios personales de control permanecieron intactos. En una ruta nueva, Gemini CLI y Codex CLI recuperaron por MCP la revisión, el intento de la entrega asistida, su huella completa, los dos resultados, la aceptación humana pendiente y la ausencia del paquete local. Se comprobó lectura del recibo. Volver a ejecutar pruebas en el nuevo equipo es una acción distinta.

**Para elegir el modo** abre [Configuración → Permisos](pizarras.md#elegir-cómo-aplicar-un-cambio). Controlado es el inicial. Una pulsación cambia de modo para esa sesión. Los perfiles, secretos y permisos locales quedan fuera del archivo. Los dos modos YOLO permiten hasta dos correcciones adicionales dentro del presupuesto de la misma revisión. Asistido requiere aislamiento operativo. Si falta, permanece deshabilitado. Directo puede dejar cambios aun cuando falle una prueba o decidas detenerlo.

## Repetir las pruebas

Desde la raíz de Filum, con los [requisitos de compilación](development.md#abrir-pizarras) y Chromium disponible, ejecuta

```sh
npm ci
npm run build
cargo build --release --locked
FILUM_BIN=./target/release/filum npm run test:agentes
```

Si ya tienes Chrome puedes pasar su ruta en `FILUM_CHROMIUM`. Para incluir la parte de aislamiento en Linux hacen falta Bubblewrap, prlimit y espacios de nombres de usuario funcionales. Revisa los casos omitidos si usas otro sistema.

La [matriz](../tests/matriz-agentes.test.mjs) combina cinco adaptadores, tres modos y dos proyectos. Son 30 casos, cada uno con un parche erróneo y una recuperación. Una prueba de control debe seguir pasando. La batería comprueba los archivos reales, la primera entrega, los estados de cada criterio y la repetición de solicitudes. Los proveedores de esta serie son dobles locales con respuestas fijas. Por eso reproducirla no necesita claves ni acredita la calidad de los modelos. El [relevo de sala](../tests/relevo.test.mjs) usa IDs nuevos y comprueba la distinción entre acciones homónimas al transportar el acuerdo.

Para repetir manualmente el caso de un perfil real, abre un proyecto temporal con `aviso.cjs` que contenga

```js
const mensaje = () => 'Adiós';
module.exports = mensaje;
```

Mapea el proyecto. Espera a que la pizarra muestre **Mapa disponible**. Añade `prueba.cjs` al lado del módulo.

```js
require('node:test')('despedida', () =>
  require('node:assert/strict').equal(require('./aviso.cjs')(), 'Hasta pronto')
);
```

Ejecuta `node --test --test-reporter=tap prueba.cjs` y comprueba que falla. Desde la acción pide «Al cerrar quiero que diga “Hasta pronto” en lugar de “Adiós”. Conserva la función mensaje y compruébalo con la prueba Node del proyecto». Revisa que el procedimiento sea el indicado y que sólo cambie el módulo. Si el agente cambió la prueba, omitió el caso o generó otro comando, registra ese primer resultado y detente para revisarlo. Al terminar repite la prueba, contrasta el diff y vuelve a abrir el documento con otro cliente.

Los ensayos con un agente real consumen la cuota o el saldo de su proveedor. El contador de una CLI mide procesos lanzados. Una CLI puede hacer varias peticiones. Las cifras de esta página describen ejemplos pequeños. Para estimar tasas de éxito, ahorro de tokens o facilidad de uso hacen falta mediciones independientes.

## El chat de tu proyecto

Abre la misma copia de Git en Filum y en tu cliente. Pulsa **MCP local → Conectar mi agente**. La [guía de conversaciones](conversaciones.md) explica la conexión automática, cómo elegir un dibujo por chat y qué controles se probaron en Codex, Claude Code, Gemini CLI y Cursor. Un clon en otra ruta necesita su propia autorización local.

Para separar las conversaciones puedes [preparar una carpeta dedicada de Codex Desktop](chat-de-filum.md). El panel muestra los mensajes, controles y bloqueos recibidos y si se leyó el contexto en el turno actual. Una invitación MCP convencional tiene sus propios permisos.

## Si el chat recibe «repara esto»

1. Selecciona el fallo. El chat consulta `contexto` con alcance `cambio` y la `peticion`. Revisa contigo el resultado esperado y usa la plantilla de `guia_chat` para presentar la propuesta en ese paso. Si ves **Archivo local**, vincula el proyecto correcto antes de ejecutar. La carpeta que ve el chat puede ser otra.
2. El estado `en_entrega` significa que la pizarra aún debe recibir la propuesta. El cliente comprueba el ID y la revisión en el contexto siguiente. Con acceso de dibujo puede leer `revisar_contrato` y solicitar que se abra la revisión en pantalla. Tú decides si la apruebas. Puedes dejarla en borrador.
3. Para un «dale» que pide ejecutar, el chat devuelve `retomar` del acuse a `contexto` con alcance `cambio`. Sólo para una revisión vigente y a petición tuya, el cliente de trabajo consulta el destino y obtiene el `encargo` del intento. El botón y MCP comparten la guía, el sello y los procedimientos de ese intento. El primer parche se entrega con `entregar_parche`. Consulta el recibo para saber qué se comprobó. Si sólo se simuló un servicio, su respuesta real sigue pendiente.

Filum puede rechazar una entrega sin aprobación. Si un chat usa su propio editor, terminal o control de pantalla, actúa fuera de ese mecanismo. Para mantener el control usa un cliente con esas herramientas deshabilitadas o el botón de Filum en modo Controlado. No atribuyas a Filum un cambio local sin intento y recibo.

### Si integras otro agente

El procedimiento de conversación, la selección, los permisos, la aprobación y el recibo son comunes a los clientes MCP. Los dos controles automáticos del proyecto de Codex dependen de que el cliente los admita. Para dar garantías equivalentes desde otro programa, implementa estas comprobaciones en el programa que llama a las herramientas.

1. Abre una sesión exclusiva para la pizarra. Expón sólo las operaciones que el cliente ha autorizado y que el servidor enumera en `capacidades.herramientas`. Mantén fuera de la conversación el editor, la pantalla, la terminal y otros servidores.
2. Antes de atender cada mensaje recupera `contexto` con alcance `orientacion`. Al fallar la conexión detén el turno. Usa el archivo, la sesión y los identificadores devueltos para distinguir dos pasos homónimos. Confirma los movimientos con una segunda lectura.
3. Al proponer o retomar sigue `guia_chat`. Una referencia identifica la propuesta en su sesión. Cada cliente necesita su propio permiso y el acuerdo necesita la aprobación de la persona. Si cambia el origen, revisa la selección junto a ella.
4. Ante un envío sin respuesta consulta el intento antes de reintentar. Distingue una propuesta, un archivo modificado y un criterio comprobado.

Para probar tu cliente, intenta señalar una de dos salidas con el mismo nombre, cortar la conexión y pedir «dale» antes y después de aprobar. Comprueba qué se resaltó, qué archivo cambió y el recibo. Hay ejemplos de [navegación entre homónimos](../tests/relevo.test.mjs) y [continuación de una revisión concreta](../tests/canal-chat.test.mjs).

## Qué recibe el chat

El enlace MCP convencional entrega el cuerpo de [filum-usar](../.agents/skills/filum-usar/SKILL.md) en `initialize.instructions`. El conector de proyecto entrega instrucciones breves para reconocer cuándo debe intervenir Filum. `capacidades` indica el siguiente paso según la conexión y `contexto` devuelve la orientación de ese turno en `guia_chat`. En Cursor los nombres de herramientas llevan el prefijo `filum_`. Instalar la skill local es opcional y no conecta la pizarra por sí solo.

| La persona pide | El agente empieza con | Dónde se detiene |
|---|---|---|
| «¿Qué veo?» | Orientación, selección y nombre visible | Al identificar el documento y el paso |
| «Muéstrame por qué se rechazó» | Búsqueda por acción, cita y rama | Cuando confirma los IDs resaltados o explica la ambigüedad |
| «Mapea este proyecto» | Inventario y guía de filum-mapear en el lote | Al terminar las revisiones o identificar lo que falta |
| «Dibuja la alternativa» | Diseño de la misma acción en memoria | Cuando la persona puede comparar y volver a Actual |
| «Repáralo» | Contexto de cambio, origen y revisión propuesta | Mientras falte proyecto o aprobación |
| «Ejecuta la revisión» | Destino, sello y encargo con filum-ejecutar | Al entregar un parche o una pregunta que exige decisión |
| «¿Quedó?» | Recibo y versión probada | Al distinguir lo observado de lo pendiente |

El cliente puede ignorar instrucciones o disponer de otras herramientas. La conexión proporciona la guía. El servidor comprueba las operaciones que recibe. Para observar una ejecución real comprueba el ID de intento, la revisión y el recibo.

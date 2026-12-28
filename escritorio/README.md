<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Filum en el escritorio

## Si recibiste una copia de prueba

Extrae todo el ZIP en una carpeta nueva. Conserva la versión anterior hasta comprobar que esta abre tu pizarra. Cierra la ventana anterior y sal de Filum antes de abrir la nueva. El proceso de escritorio puede reutilizar la instancia que ya está abierta.

| Sistema | Qué abrir | Qué necesitas |
|---|---|---|
| Windows x64 | Filum.exe. Si quieres usar el navegador, abre Alternativa-navegador.cmd y elige la carpeta del proyecto. | Mantén los archivos auxiliares junto al ejecutable. La ventana utiliza [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). El ZIP de prueba carece de firma de editor. |
| Linux x64 | Filum o el [instalador de usuario](instalar.sh) desde un clon. | GTK 3, WebKitGTK 4.1 y las bibliotecas compatibles con la distribución en que se compiló. |
| macOS | Filum.app, compilada en el equipo. | Un Mac con las [dependencias de Tauri](https://v2.tauri.app/start/prerequisites/). La firma local de prueba sólo sirve para el desarrollo. |

### De la primera pregunta a un cambio

1. Abre **Ejemplos → Reservar.filum**. Selecciona «¿Quedan lugares?» y sigue las flechas. Puedes leer y editar esta pizarra sin conectar ninguna cuenta.
2. Para trabajar con código, abre una copia del proyecto con Git y Node disponibles. Si ya abriste un archivo que guardaste en otra carpeta, usa **MCP local → Vincular repositorio**. Revisa el proyecto y la rama.
3. Para trabajar desde tu carpeta habitual, abre la misma copia Git en Filum y en tu cliente. En **MCP local → Conectar mi agente**, revisa la conexión y el acceso. En Codex Desktop revisa los dos controles de Filum en **Ajustes → Hooks**. Abre un chat nuevo en el proyecto, selecciona un paso y pregunta «¿qué tengo seleccionado?». Comprueba el archivo y el paso antes de continuar. También puedes crear un [chat de Codex aparte](../docs/chat-de-filum.md).
4. Pide «Muéstrame el flujo de esta acción». Para añadir detalle, pide «Amplía este paso en la misma pizarra». Si aparece una segunda ventana o el chat intenta manejar la pantalla, revisa la conexión y el nombre de la pizarra antes de seguir.
5. Para modificar una acción real, pide «Prepara un cambio para este fallo» o pulsa **Proponer cambio**. Comprueba el comportamiento que se va a conservar, los comandos de prueba y el destino. En modo controlado decide en Filum cuándo aprobar y ejecutar. Mira el recibo en **Historial**, repite la situación original y guarda el documento.

En [la guía de conversaciones](../docs/conversaciones.md) se explican los cuatro clientes, el acceso convencional y cómo cambiar de pizarra. **Skills** contiene [filum-usar](../.agents/skills/filum-usar/SKILL.md) y [filum-mapear](../.agents/skills/filum-mapear/SKILL.md) con su referencia de lotes. Su instalación es opcional.

### Cambiar de versión

Guarda una copia de tus dibujos fuera de la instalación. En cada copia conectada, retira las integraciones de la versión anterior y cierra Filum antes de cambiar la carpeta. Conserva los ejecutables junto a **Soporte**. Para volver atrás, desconecta el proyecto, cierra la versión nueva y abre el respaldo con la anterior. Un archivo guardado con funciones nuevas puede requerir el lector actualizado. El ZIP incluye `SHA256SUMS` con las huellas internas. Contrasta también la huella del ZIP por un canal de confianza.

## Compilar en el equipo de destino

Instala Git, Rust estable, Node con npm y los [requisitos del sistema para Tauri 2](https://v2.tauri.app/start/prerequisites/). El empaquetador usa sólo la biblioteca estándar de Python 3.9 o superior. Desde la raíz del proyecto ejecuta

~~~sh
npm ci
npm run build
cargo build --manifest-path escritorio/Cargo.toml --bins --release --locked
python3 -B escritorio/test_empaquetar.py
~~~

Elige la orden que corresponda. En Windows puedes reemplazar el comando de Python por **py -3**. Si Cargo escribe en otra carpeta, indica la ruta de release con la opción **--binarios**. En Windows se requiere el cargador WebView2 junto a los binarios si la aplicación lo carga dinámicamente.

~~~sh
python3 escritorio/empaquetar.py --sistema windows --salida ../Filum-Windows.zip
python3 escritorio/empaquetar.py --sistema linux --salida ../Filum-Linux.zip
python3 escritorio/empaquetar.py --sistema macos --salida ../Filum-macOS.zip
~~~

El archivo se genera con un conjunto explícito de recursos. Se comparan la plataforma de los dos binarios y las copias embebidas de la interfaz principal y las guías. Si falla la validación, se conserva el ZIP de salida anterior. Dentro de la carpeta extraída, compara los archivos con SHA256SUMS. En Linux puedes usar **sha256sum -c SHA256SUMS**. Este manifiesto comprueba integridad. Para identificar al remitente confirma también la huella del ZIP por un canal de confianza.

La carpeta de avisos incluye el [texto de licencia de Excalidraw 0.18.1](https://github.com/excalidraw/excalidraw/blob/v0.18.1/LICENSE) guardado en [paquete/Excalidraw.txt](paquete/Excalidraw.txt). Al actualizar la dependencia, comprueba ese archivo y los avisos que genera la compilación. Esta receta prepara una copia de prueba privada. La revisión de distribución pública y firma de los instaladores es independiente.

## Qué demuestra la prueba de esta entrega

- **Linux**. La ventana Tauri se abre en una pantalla virtual con GTK y WebKitGTK. Se comprueba la conexión a MCP. Las bibliotecas del equipo pueden diferir de las de otras distribuciones.
- **Windows x64**. En una máquina virtual con Windows 11 y WebView2 abrimos y guardamos dibujos desde la aplicación, comprobamos los controles a distintas escalas y recuperamos una edición ante un conflicto en disco. Dos clientes de prueba de MCP accedieron a proyectos distintos con archivos del mismo nombre. El [protocolo de Windows](../metodo/evaluacion/windows/README.md) separa estas comprobaciones del uso de un chat real y de la visibilidad del cursor en un equipo físico.
- **macOS**. Se comprueban los tipos para Intel y Apple Silicon y la estructura del paquete con muestras sintéticas. La creación de Filum.app, la firma local y la apertura de la pizarra desde Finder requieren un Mac. Para distribución pública hay que preparar y probar una [entrega de macOS](https://v2.tauri.app/distribute/macos-application-bundle/).

Al repetir con una persona, anota la versión del cliente, el nombre de la pizarra, la aprobación observada, el recibo y si se resolvió el fallo original. Separa una entrega del servidor, una prueba con datos simulados y la comprobación de la función real.

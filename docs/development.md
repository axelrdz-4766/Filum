# Build and test Filum

[Español](#en-español) · [Architecture](architecture.md) · [Desktop packaging](../escritorio/README.md)

## Run the local web app

Install Git, Node.js with npm and stable Rust. We used Node.js 24 for beta testing. From the repository root, run

```sh
npm ci
npm run build
cargo build --release --locked
./target/release/filum
```

Open the local URL printed in the terminal. The server uses your current folder by default. Pass a project path to work in a different folder. On Windows the binary is `target\release\filum.exe`.

## Check a build

Install Chromium or point `FILUM_CHROMIUM` at an existing installation. In a POSIX shell, run

```sh
npx playwright install chromium
FILUM_BIN=./target/release/filum npm run test:beta
```

The short suite uses temporary projects and simulated agent responses. It runs without previous commits or an agent account. For Rust unit tests use `cargo test --locked --lib`. Some historical development experiments require the original Git history.

[Agent coverage](agents.md) · [Walk through an example](practice.md) · [Our development method](../metodo/README.md)

## En español

## Abrir Pizarras

**Si descargaste la beta**, extrae todo el ZIP y consulta `LEEME.txt` antes de abrir Filum. Para investigar tu proyecto, abre su carpeta o vincúlala desde **MCP local**. Consulta la [guía de escritorio para Windows, Linux y macOS](../escritorio/README.md) para compilar, empaquetar y distinguir las pruebas de cada plataforma.

### Escritorio en Linux x86_64

Necesitas Git, Python 3, Node con npm, Rust estable y las [dependencias de GTK y WebKitGTK](https://v2.tauri.app/start/prerequisites/#linux). Desde el clon de Filum, ejecuta el instalador de escritorio.

```sh
./escritorio/instalar.sh
```

Abre **Filum** desde el menú de aplicaciones. El selector de archivos usa el portal de tu escritorio.

### Navegador local

Desde la raíz del proyecto, con Git, Node con npm y Rust estable, puedes compilar el servidor y probarlo en tu navegador. En esta beta usamos Node 24 para las pruebas.

```sh
npm ci
npm run build
cargo build --release --locked
./target/release/filum
```

Abre la dirección que imprime la terminal. Sin argumentos, Filum trabaja en la carpeta actual. Para crear una práctica separada o abrir otro proyecto, usa uno de estos comandos en lugar del último.

```sh
./target/release/filum --practica "$HOME"
./target/release/filum /ruta/a/tu/proyecto
./target/release/filum /ruta/a/tu/proyecto/pedido.filum
```

## Trabajar con tu proyecto

- **Entender.** Abre una carpeta y pulsa **Mapear repo**. Con el perfil configurado, la pizarra reconstruye acciones y decisiones. La portada llega primero. Puedes consultar las fuentes conforme avanza el análisis y volver a abrir el mapa guardado sin regenerarlo. [Cómo funciona el mapa](pizarras.md#encontrar-dónde-cambiar-el-código).
- **Diseñar.** Elige un paso o una flecha. Explora una alternativa con tus manos o pide al chat conectado por MCP que la dibuje. El agente puede consultar tu selección y las últimas visitas. [Conectar un chat](pizarras.md#conectar-un-chat-y-dibujar).
- **Comprobar.** Cada revisión aprobada conserva su propia evidencia. Si el agente modifica la propia prueba o esta omite los casos que debía ejecutar, Filum puede dejar la verificación pendiente. [Alcance y límites](../metodo/verificacion-local.md).

**Desde el chat de tu proyecto.** Abre la misma carpeta Git en Filum y en tu editor. En **MCP local → Conectar mi agente**, elige el cliente y revisa el acceso. En Codex Desktop revisa los dos controles en **Ajustes → Hooks** y abre un chat nuevo en esa carpeta. Selecciona una acción y pregunta «¿qué tengo seleccionado?». Comprueba el archivo y el paso que reconoce. Si tienes varias pizarras, compara el código y elige una para ese chat.

La [guía de conversaciones](conversaciones.md) explica la conexión automática, individual y permanente para Codex, Claude Code, Gemini CLI y Cursor, con el alcance comprobado en cada uno. Para un dibujo libre o un cliente convencional, usa una invitación de **MCP local**. También se conserva el [chat dedicado de Codex](chat-de-filum.md). Los controles dependen del cliente. Si la tarjeta muestra **Editor externo disponible**, verifica dónde hace los cambios.

**Para tu agente.** La conexión de proyecto incluye instrucciones y una guía en `capacidades`. El enlace MCP convencional entrega [filum-usar](../.agents/skills/filum-usar/SKILL.md) al iniciar. Puedes recuperar el archivo con `filum --filum-usar`. Instalar la skill es opcional. Una petición de reparación genera un borrador. En modo Controlado revisa y aprueba en la pizarra antes de ejecutar.

**Guardar** escribe el dibujo, los acuerdos y un resumen de resultados. El código sigue en el repositorio. Los parches y registros detallados se conservan en la copia donde se ejecutaron. Revisa las notas, las citas y los resultados antes de compartir un archivo. En la raíz del propio repositorio de Filum, Git ignora por defecto las pizarras personales y las notas `.local.md`.

## Antes de compartir un cambio

La sala del cine está llena y la taquilla confirma reservas. Corregiste el aviso y la prueba pasó. **¿Qué mensaje se llevaría otra persona al descargar el último commit?**

En el resultado de la acción, pulsa **Revisar entrega**. Compara tu carpeta, lo preparado en Git y un commit local. **Ver diferencia** te lleva a la primera línea distinta cuando Filum puede recuperar ambos textos. La vista conserva la prueba original y explica qué falta comprobar.

[Probar el ejemplo de la taquilla sin una cuenta](../metodo/evaluacion/entrega/README.md) · [Qué se puede verificar](../metodo/verificacion-local.md)

## Qué hemos medido

En un [piloto de 24 sesiones](../metodo/evaluacion/sistemas/README.md), un agente respondió preguntas sobre un programa pequeño. Con acceso al código acertó 10 de 12 según la rúbrica original. Al exigirle consultar además el mapa acertó 10 de 12. En los diez pares correctos la mediana pasó de 13,47 a 16,54 segundos. **En estas tareas exigir la consulta costó tiempo y no aumentó los aciertos.** El informe incluye una segunda lectura de una cita ambigua. Aún queda por medir cuándo ayuda a las personas.

Puedes volver a ejecutar el programa de referencia y recalificar las respuestas registradas con Node, sin hacer llamadas a un modelo.

```sh
node metodo/evaluacion/sistemas/reproducir.mjs
```

## Comprobar la beta

Una vez compilado el servidor, instala Chromium o indica la ruta a tu Chrome mediante `FILUM_CHROMIUM`. La prueba breve crea proyectos temporales, simula las respuestas de Codex y comprueba el comportamiento de la pizarra. Funciona sin historial de Git y sin credenciales de Codex.

```sh
npx playwright install chromium
FILUM_BIN=./target/release/filum npm run test:beta
```

La [batería de conexiones](conexiones.md#repetir-las-pruebas) se ejecuta con `FILUM_BIN=./target/release/filum npm run test:agentes`. Usa respuestas simuladas y pruebas locales.

Con un clon completo puedes ejecutar además `FILUM_BIN=./target/release/filum npm run test:taller` y `cargo test --locked`. [Pruebas con Codex real y límites](pizarras.md#comprobar-la-beta) · [Cómo nació Filum](pizarras.md#por-qué-existe) · [Fuentes y decisiones](../metodo/fuentes.md).

<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Filum

**Piensa en sistemas. Construye con IA.**

[English](README.md) · [Descargar la beta](https://github.com/axelrdz-4766/Filum/releases) · [Ver la demo · 75 s](docs/launch/demo-es.mp4) · [Tutorial](https://filum-web.pages.dev/es/tutorial/) · [Guía](https://filum-web.pages.dev/es/guide/) · [Conectar un agente](docs/conexiones.md)

Filum es una pizarra local para diseñar software con un agente de IA. Dibuja una idea o abre un proyecto y sigue lo que ocurre al pulsar un botón. Selecciona el paso que quieres cambiar. Tu agente puede ver esa selección, consultar el código y proponerte un cambio.

[![El lápiz dibuja una reserva. Si quedan lugares, confirma la compra. Si se agotan, avisa a la persona.](docs/launch/Filum-drawing.gif)](docs/launch/demo-es.mp4)

## ¿Cuál de las dos salas quieres cambiar?

Dos salas tienen una salida llamada **Sold out**. Cuando se agotan las entradas, la sala Sur muestra ese mensaje. La sala Norte muestra `ERR_07`. Pídele a tu agente que te muestre la salida de Norte. Sigue la flecha y abre la fuente antes de decidir qué cambiar.

> Avisa que ya no quedan lugares en Norte. Conserva el mensaje de Sur y las reservas que sí se pueden hacer.

En la [demostración guiada](docs/launch/#dos-salas-un-error-confuso), el agente cambió una línea de `North.js`. Antes pasaban tres de cuatro pruebas. Después pasaron las cuatro. [Repite el ejercicio](examples/cinema/#en-español) con Git y Node.js 22 o posterior.

## Probar Filum

Descarga el ZIP de tu sistema. Extráelo completo y conserva la carpeta **Soporte** junto a la aplicación.

| Sistema | Cómo abrir Filum |
| --- | --- |
| Windows x64 | Abre `Filum.exe`. Esta beta requiere WebView2 y el ejecutable está sin firmar. |
| Linux x64 | Ejecuta `./Filum`. Necesitas GTK 3 y WebKitGTK 4.1. |
| macOS | [Compila desde el código fuente](escritorio/README.md#compilar-en-el-equipo-de-destino). Falta verificar el recorrido completo en macOS. |

**Explora sin cuenta.** Elige **Probar un ejemplo**. Sigue el pedido al que le falta la dirección. Elige **No** y descubre dónde puede corregirlo la persona. Puedes recorrer el dibujo sin conectar un agente.

**Abre tu proyecto.** Elige una carpeta Git de confianza. Configura un perfil en **Configuración → Agentes** y pulsa **Mapear repo**. Para mapear necesitas Node.js. Abre una decisión y comprueba su fuente. El mapa puede estar incompleto o desactualizado.

## Trabajar con tu agente

| Qué quieres hacer | Cómo conectarte |
| --- | --- |
| Pedirle a tu chat que te muestre un paso | Usa **MCP local**. Filum ofrece configuración por proyecto para Codex Desktop, Cursor, Gemini CLI y Claude Code. |
| Iniciar una tarea desde la pizarra | Elige Codex CLI, Gemini CLI, Claude Code, Ollama o una API compatible en Configuración. |

Ambas conexiones son independientes. [Consulta las pruebas de cada cliente](docs/conexiones.md). Todavía falta probar el recorrido completo de Claude Code con una cuenta autenticada.

Filum se ejecuta en tu equipo. Tu agente puede enviar datos del proyecto a su proveedor y consumir créditos. Revisa la carpeta, el acceso y las pruebas antes de aprobar.

## Cómo se comprueba un cambio

La [guía del agente](.agents/skills/filum-usar/SKILL.md) explica el procedimiento. El motor en Rust comprueba el trabajo que pasa por Filum.

- **Selecciona.** La pizarra y el agente comparten el identificador del paso aunque se repita el nombre.
- **Revisa.** En modo Controlado apruebas una revisión concreta. Si cambia el borrador, vuelve a revisarlo antes de ejecutarlo.
- **Comprueba.** Contrasta el parche con las pruebas que pasaron, fallaron o siguen pendientes. Repite la acción original.

Un editor puede tener permiso para escribir fuera de Filum. El archivo `.filum` conserva el dibujo, las decisiones, las referencias y un resumen de resultados. Revisa su contenido antes de compartirlo.

[Practicar un cambio](metodo/practica/README.md) · [Guía de pizarras](docs/pizarras.md) · [Compilar y probar](docs/development.md#en-español) · [Notas de la beta](docs/launch/release.md#en-español)

## Participa en la beta

[Reportar un fallo](https://github.com/axelrdz-4766/Filum/issues/new/choose) · [Compartir tu experiencia](CONTRIBUTING.md)

Si usas Claude Code, cuéntanos si tu chat reconoce el paso seleccionado en tu pizarra. Retira los datos privados antes de compartir.

## Licencia

El código está disponible bajo la [Filum Sustainable Use License 1.0](LICENSE). [Avisos de terceros](docs/notices.md)

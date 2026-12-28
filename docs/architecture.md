# How Filum works

[Home](../README.md) · [Build and test](development.md) · [Agent setup](agents.md)

To follow a user action, start with the board, find the HTTP route in [src/main.rs](../src/main.rs), then open the Rust module that owns the result.

| User action | Where to start | What crosses the boundary |
| --- | --- | --- |
| Draw or reopen a board | [Web interface](../web/) · [Documents](../src/documentos.rs) | The browser shows the drawing. The local service validates and saves the portable document. |
| Find a step in a project | [Inventory](../src/inventario.rs) · [Map](../src/mapa.rs) · [Board navigation](../web/mapa.ts) | Git and the [embedded Node adapter](../src/inventario/node/) identify files and possible relationships. An agent describes the behavior. Check the linked source before relying on a map. |
| Show a step in a chat | [MCP service](../src/codex.rs) · [Client settings](../src/codex/proyecto/clientes.rs) | The chat connects to a board with a defined scope. The service shares the selected ID and the context the client can access. |
| Run a task from the board | [Agent profiles](../src/agentes/perfiles.rs) · [Contracts](../src/contratos.rs) · [Execution](../src/ejecuciones.rs) | The configured provider receives the task. Filum records the revision, patch and checks for work done through the service. |
| Launch the desktop app | [Desktop](../escritorio/) · [Package builder](../escritorio/empaquetar.py) | The desktop package includes the local server, UI, examples and notices. |

## Why some modules mention Codex

The local MCP implementation lives in `src/codex` for historical reasons. [Project settings](../src/codex/proyecto/clientes.rs) support several clients. The [dedicated chat templates](../src/codex/plantillas/) configure an optional Codex workspace. Agent profiles for tasks started from the board live separately in `src/agentes`.

## Where changes are checked

[Tests](../tests/) cover the service and browser. The [practice project](../metodo/practica/) and [cinema example](../examples/cinema/) let you try a change in a temporary folder. [Development method](../metodo/) describes how we record acceptance criteria and evidence. The [agent guides](../.agents/skills/) explain how to use Filum. The service enforces its own checks on requests it receives. Independent editors can still modify files outside Filum.

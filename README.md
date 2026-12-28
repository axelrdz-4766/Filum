<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Filum

**Think in systems. Build with AI.**

[Español](README.es.md) · [Download the beta](https://github.com/axelrdz-4766/Filum/releases) · [Watch the demo · 75 s](docs/launch/demo-en.mp4) · [Tutorial](https://filum-web.pages.dev/tutorial/) · [Guide](https://filum-web.pages.dev/guide/) · [Connect an agent](docs/agents.md)

Filum is a local whiteboard for designing software with an AI agent. Draw a new idea or open a project and follow what happens when someone clicks a button. Select the exact step you want to change. Your agent can see that selection, inspect the code behind it and propose a change.

[![A pencil draws a booking decision. If seats remain, confirm the booking. Otherwise show Sold out.](docs/launch/Filum-drawing.gif)](docs/launch/demo-en.mp4)

## Which “Sold out” should change?

Two rooms share the same label. When the last seat is gone, South shows **Sold out** and North shows `ERR_07`. Ask your agent to find the outcome in North. Check the highlighted path and its source before you decide what to change.

> Tell people there are no seats left in North. Keep South and successful bookings as they are.

In our [guided demo](docs/launch/), the agent changed one line in `North.js`. Three of four tests passed before the patch. All four passed afterward. [Run the same example](examples/cinema/) with Git and Node.js 22 or later.

## Try it on your computer

Download the ZIP for your system. Extract the entire archive and keep the **Soporte** folder beside the app.

| System | Start Filum |
| --- | --- |
| Windows x64 | Open `Filum.exe`. This beta requires WebView2 and is unsigned. |
| Linux x64 | Run `./Filum`. You need GTK 3 and WebKitGTK 4.1. |
| macOS | [Build from source](escritorio/README.md#compilar-en-el-equipo-de-destino). We have not verified the complete workflow on macOS. |

**Explore without an account.** Choose **Try an example**. Follow the order with a missing address. Pick **No** and see where the customer gets a second chance. The drawing works without an agent.

**Bring your own project.** Open a trusted Git folder. Choose a profile in **Settings → Agents** and select **Map repository**. Mapping needs Node.js. Open a decision and check its source. A map can be incomplete or out of date.

## Work with your agent

| What you want to do | How to connect |
| --- | --- |
| Ask a chat to show a step on the board | Connect through the Model Context Protocol (MCP). Filum has project settings for Codex Desktop, Cursor, Gemini CLI and Claude Code. |
| Start a task from the board | Choose Codex CLI, Gemini CLI, Claude Code, Ollama or a compatible API in Settings. |

These connections are independent. [Check what we tested with each client](docs/agents.md). Claude Code still needs an end-to-end trial with a signed-in account.

Filum runs locally. Your agent may send project data to its provider and incur charges. Check the selected folder, access level and test commands before approval.

## How Filum checks a change

The [agent guide](.agents/skills/filum-usar/en.md) explains the workflow. The Rust engine checks the work that goes through Filum.

- **Select.** The board and agent share an ID, even when two steps have the same label.
- **Review.** In Controlled mode, approval applies to a specific revision. Review a new draft before it runs.
- **Verify.** Compare the patch with the checks that passed, failed or still need to run. Try the original action yourself.

An editor may have independent write access outside Filum. A `.filum` document keeps the drawing, decisions, source references and a summary of results. Review it before sharing.

[Practice a change](docs/practice.md) · [Build and test](docs/development.md) · [Architecture](docs/architecture.md) · [Release notes](docs/launch/release.md)

## Beta feedback

[Report a bug](https://github.com/axelrdz-4766/Filum/issues/new/choose) · [Discuss your experience](https://github.com/axelrdz-4766/Filum/discussions)

If you use Claude Code, we would especially like to hear whether your chat can identify the step selected on your board. Please remove private data before sharing.

## License

Filum is source available under the [Filum Sustainable Use License 1.0](LICENSE). [Third-party notices](docs/notices.md)

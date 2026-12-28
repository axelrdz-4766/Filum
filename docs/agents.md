<!-- SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0 -->
# Connect a chat or use the buttons

[Español](conexiones.md) · [Language in Filum](idiomas.md#english) · [Try a local practice project](practice.md)

You can explore a saved board without connecting a model. For a live example, open a disposable Git project in Filum and select one step. Ask your chat **“What have I selected?”** Compare the file, action and step it names with the highlighted item. This catches a wrong connection before the agent changes anything.

## Connect your usual chat

1. Open the **same working copy** in Filum and your editor. A second clone needs its own connection even if the commit and branch match.
2. Open **Local MCP → Connect my agent**. Choose **Project client**, check the folder, activation and permissions, then choose **Enable for this project**. This adds a local connector and controls to that client's profile. If you only need a tour, choose **View flows**.
3. Check the connector in the client, then start a fresh chat. If several boards are available, match the conversation code in the intended window. Use **Switch board** to choose again.
4. Ask for the selected step. Next try **“Show me where this can fail.”** Verify the highlighted outcome and its source. Stop if the chat opens a browser or targets another file. Check the active board and reconnect first.

| Client | What to check |
|---|---|
| Codex Desktop | Select the project and review the two `filum_proyecto` controls under **Settings → Hooks**. |
| Cursor | Open a single project folder and check the MCP server and hooks in settings. Cursor tools use the `filum_` prefix. |
| Gemini CLI | Reopen the CLI in the project and check `/mcp` and `/hooks`. |
| Claude Code | Restart in the project and review `/mcp` and `/hooks`. A signed-in end-to-end run is still unverified. |

**Access duration** defaults to **While Filum is open**. Closing the last board for this project ends access. Choose **30 minutes** for a fixed deadline starting when you enable access, or **Until I disconnect it** to keep the permission on this device across restarts. You can revoke it at any time. **Read after closing** requires one of the latter two durations.

**Automatic for this project** connects chats in this copy while Filum is open. **Individual for each conversation** lets you pair chats separately. **Read after closing** allows a read of the last saved board after you close Filum. A saved board may differ from the last edit. To remove the project connection, choose **Disconnect project**.

Other MCP clients can use the connection shown under **Local MCP**. Keep invitation URLs private. A separate Codex chat folder, if you choose to create one, contains connection instructions. Keep your code in its original folder.

## Use the buttons

In **Settings → Agents**, choose and check a profile. The button profile is independent of the connected chat. Mapping needs Git and Node.js. Check the project and who receives its source before pressing **Map repository**. A provider may charge for model use.

Start in **Settings → Permissions → Controlled**. In a test project, try **“When the room is full, explain it in plain language. Leave all other rooms alone.”**

| Your choice | Result |
|---|---|
| Approve r1 | Approves this specific revision. Test commands still require permission. |
| Approve with tests for chat | Authorizes the reviewed checks for chat. Ask the agent to proceed when ready. |
| Approve and run | Starts the button workflow immediately. |

A draft, an approved revision and a tested change are different states. Check the branch, changed files and result for each criterion in the receipt. Repeat the original action. Save the board if you want the history to travel with it.

**Assisted YOLO** works in an isolated copy before incorporation. **Direct YOLO** works in your folder and can leave changes after a failure. Filum checks requests sent through its engine. An external editor may have separate permissions. Choose your client's tools and sandbox accordingly.

## What has been tested

These are earlier development observations on specific tasks. The bilingual checks exercise the interface and tool protocol separately.

| Connection | Observed in development | Limit |
|---|---|---|
| Codex CLI 0.177.3 and Gemini CLI 0.74.1 | Button workflows from map to receipt and refresh. A chat distinguished two similar outcomes. | Client settings and permissions affect the result. |
| Compatible API through Venice | DeepSeek and Gemini completed the button exercise. | A hosted model and its namesake CLI are separate integrations. |
| Ollama 0.35.1 | Qwen3 4B produced a map. The review caught an incorrect test argument. | Experimental. A complete map does not prove a correct patch. |
| Cursor and VS Code | A test extension exchanged MCP messages and selected the intended edge. | A scripted exchange does not establish model behavior. |
| Claude Code | Simulated adapter and signed-out path. | Still needs a real account test. |

The [Spanish test matrix](conexiones.md) records versions, failed attempts and the procedure. The [client notes](conversaciones.md) cover configuration and reconnection in more depth.

## Implement a client

Read `capacidades` and `contexto` on the selected session. Preserve field names, tool names, IDs and literal text in both languages. Follow `idioma` and `instruccion_idioma` for new prose. Use `mostrar_flujo` to navigate and read back the selection. For a fix, request `contexto` with `alcance="cambio"` and `peticion`. Follow `guia_chat` to submit a proposal and keep its `retomar` reference. Confirm the revision in the board before waiting for approval.

On a request to continue, use the reference in the same session. Check the approved revision and permissions. If delivery is interrupted, query the attempt before retrying. Verify the receipt before reporting a test result. See [board operations](../.agents/skills/filum-usar/en.md), [mapping](../.agents/skills/filum-mapear/en.md) and [execution](../.agents/skills/filum-ejecutar/en.md).

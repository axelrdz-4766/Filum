---
name: filum-especificar
description: Draft or review a versioned agreement for a design decision in Filum. Record approval only for an identifiable revision the person has explicitly approved.
---

# Draft a change

Start at the block the person selected. Name it as it appears on the board. If this is a proposed design, compare it with the observed action. A new box expresses intent. In a simulation, follow the selected exit and check earlier visits to this step. Limit your account to the visible part of the path. Confirm actual behavior against sources or an observed run.

## In a Filum session

Use Filum's MCP in the same document and session. Keep the board open, leave the working tree alone and avoid browser interaction. Read `contexto(alcance="cambio")` for the origin, design and `impacto_sugerido`. Check citations and consumers with `localizar_cambio` and available sources. For “fix this”, locate the failure, the expected result and a path to preserve. Make it clear if only a simulation is available.

On a large map, start with `contexto(alcance="orientacion")`. Pass its `documento_id` and `version` to `buscar_en_mapa(compacto=true)` and try the visible label first. Check alternatives if the results are just mentions. Look up `detalle_mapa` by `accion_id` and `elemento_id`, including for an arrow. Page with `desde` as needed. Refresh context if its version changes.

1. Write the phase, stage, changed rule and prior behavior to keep. Describe each criterion in one sentence, from a concrete input to an observable result. For example, “If the address contains only spaces, ask for the address again.” Filum assigns the numbers. Ask only about choices that change the outcome.
2. Associate a check with each criterion. Would the check catch a defect in this one behavior? If a reliable check is missing, explain the gap and leave the procedure empty. Put file paths, symbols and commands in technical scope or procedures. For each relative `ruta`, write one `contenido.impacto` row with `uso` and `razon`. Use `modificar` for edits you can justify, `comprobar` for consumers and checks, `revisar` for uncertain dependencies. Explain multiple roles together.
3. When a check directly reads generated files outside the inventory, identify the concrete paths from the test. In `proponer_contrato`, `contenido.entradas` groups them by criterion, for example `{"K2":["dist/result.txt"]}`. In a board-generated draft, use the same row as the procedure. Exclude secrets, environment variables and unrelated files. Recheck the inputs after any change to the procedure.
4. Send the entire revision with `proponer_contrato`. Keep the contract ID for corrections. When changing branches, include every proposed exit from the first origin in `salidas` with its label and outcome. A `destino_id` reuses a box. Omit `salidas` for a wording change. Read `control` after each call. An `en_entrega` acknowledgement requires a fresh context check for the revision ID.
5. Use `revisar_contrato` to inspect the exact text, missing information and SHA-256. Request interactive approval only at the person's request. Clients without forms can take the person to the board. A draft or permission to work leaves approval pending. Before starting work, verify the current revision, destination and assignment with `filum-ejecutar`. Saving and final acceptance are separate decisions.

When reopening, verify the filename and session. Recover missing origins by contract ID in `indice_contratos`. Request a replacement selection before using `reubicar: true`. Saved citations remain visible without Git. Check `repositorio_disponible` before comparing against a working tree.

## In the Git kit

Read the [record format](../../../metodo/registro.md), the project index and the affected actions. Use the [contract template](../../../metodo/plantillas/contrato.md). Keep previous approvals when writing a new draft. Run `python3 metodo/comprobar.py`. Present the effect, file link, ID, revision and full SHA-256. Resolve conflicting requirements in their action. Only record an explicit human decision on a recognizable revision. Verify the exact digest again, then update the seal and current pointer together. Ask for a new decision if the draft changed. Hand off the ID, revision, status and file.

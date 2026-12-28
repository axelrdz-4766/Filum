# Deliver a batch

Keep JSON keys, phase names, enums and IDs exactly as specified. Write new user-facing text in the board language. Keep observed control labels, CLI flags, names of existing actions and literal code in their original form.

Shape `{acciones:{id:{id,nombre,entrada,resultado,decisiones:[text],fuentes:[{ruta,simbolo,linea:integer,rol}],subacciones:[id],conexiones:[{desde,hasta,etiqueta}],certeza:"observado"|"inferido",motivo}},raices:[id],cobertura:{path:explanation},pendientes:[text],resueltas:[text],entradas:{exact_key:action_id},agrupaciones:{id:reason}}`. Every new card needs `decisiones` and `subacciones` as lists, even when empty.

A single-root `fuentes` example follows. Replace all example values with observed facts.

```json
{"acciones":{"abrir":{"id":"abrir","nombre":"Open the window","entrada":"Click Open","resultado":"The window appears","decisiones":[],"subacciones":[],"fuentes":[{"ruta":"view.js","simbolo":"openWindow","linea":2,"rol":"responsable"}],"certeza":"observado"}},"raices":["abrir"],"responsabilidades":[{"id":"vista","nombre":"Windows","proposito":"Control what is visible","acciones":["abrir"]}],"cobertura":{"view.js":"Handles the Open button"}}
```

In `fuentes` read the files in the batch, return actions, coverage and questions. Leave `entradas` empty. In `entradas` use **only** the literal keys from `entradas_pendientes`, including file, HTTP verb and path. Each value is an action ID. In `decisiones` identify the questions you resolved and the sources backing your answers.

In `portada` use the keys of `agrupaciones_pendientes` as IDs and the values as HTTP routes. Split independent intentions or gestures into navigable subactions with an outcome each. Keep the previous card's ID as parent, link children and reassign entries. For different triggers with the same outcome, explain the grouping in `agrupaciones:{id:reason}`. Follow each trigger until the effect, distinguish similar branches and cite end-to-end tests of the gesture including size or concurrency variants. When source coverage is complete, resolve supported questions using their exact text in `resueltas`. Link every pending entry to an action. Include every referenced interior and real line numbers. Explain every path in the batch and reuse existing identities.

Use documento_id, version and lote_id from the latest `mapear_repo` call. In Codex, transmit `contenido` as JSON text. Keep an identical payload when repeating an uncertain delivery. A validation error allows a corrected payload with the same batch ID because the server has not incorporated it.

## Navigable map fields

Include a brief `proposito` and preserve coverage. For paths worth following, supply `flujo` with `inicio`, `pasos` and `relaciones`. Each step has `id`, `nombre` and `tipo` (`accion`, `decision` or `resultado`). Use `regla` for details. Set `accion` to the canonical ID of a linked action.

Each relationship needs `id`, `desde`, `hasta`, `tipo` (`secuencia`, `uso` or `pertenencia`), `etiqueta` and `fuentes`. Cite a relative path, symbol, line and role for each observed claim. For a decision specify outgoing sequence edges with distinct labels such as “Available” and “Sold out”. Include errors as well as success. A descriptive property may stay on the card. Keep rules separate from execution order.

At batch level, `responsabilidades` groups action IDs. Each group has `id`, `nombre`, `proposito` and `acciones`. Give every root a responsibility. Interiors are reachable through their actions. Batch-level `relaciones` contains source-backed links between canonical action IDs. The overview may group links while preserving their sources. Check reachability, decision labels and observable effects. Track unknowns in `pendientes`.

For `sintesis` inspect `sintesis_pendiente` and `fichas_sintesis`. Link the overview and fix reported stale references using existing IDs. Wait for individual depth batches before adding detailed paths. Resolve only questions supported by evidence. On updates inspect changed digests. If a previous global link is demonstrably obsolete, send its ID in `retirar_relaciones`. Retain IDs and sources for links that still hold.

## Decision and reading check

Suppose booking returns “Waiting” at exactly zero units, otherwise subtracts one and confirms. The question “Are there zero units?” has “Zero” leading to “Keep the booking pending” and a separate alternative leading to deduction and confirmation. Never replace an equality check with a range. Cite the comparison and the return that produces the notice. Verify the path when one unit remains. Open each cited line to check it shows the condition or effect. A declaration is insufficient unless the declaration itself determines the behavior.

For UI actions include other observed literal labels for the same control in `controles`. Put the canonical target in the linking step's `accion`. In updates, read `actualizacion.cambios` for added, changed and removed files. `en_diff_git` describes Git's view. Check content in the actual checkout, including local edits and new files.

Optional card fields are `resumen:{entrada:string,resultado:string}` and `ejemplo:string`. A short summary suffices for a simple action with evidence for both endpoints. A worked example describes one run. Preserve conditions, rules, errors and source citations.

### Example of an unchanged outcome

A step called “Did the content change?” can keep the exact equality test in `regla` and lead to the result “Keep the current view”. A batch source could be `{"ruta":"view.ts","linea":18,"rol":"responsable","simbolo":"refreshView"}`. Filum computes the digest.

- `flujo.lectura` lists step IDs along the primary directed path. Provide `actor` and `fuentes` for each step.
- `flujo.desenlaces` contains entries such as `{"clase":"sin_cambio","condicion":"The response matches the current view","paso":"keep","fuentes":[{"ruta":"view.ts","linea":18,"rol":"responsable","simbolo":"refreshView"}]}`. Cite both condition and effect when they are on separate lines. Other allowed classes are `efecto` and `error`.
- Check whether the document must still be open, what counts as equivalent, and how a consumer handles an error. Give each observed alternative a path. Use a brief card for simple actions.

### Depth batch

Return only `{"acciones":{"ID":{"profundidad":{...}}},"cobertura":{}}` using `accion_pendiente` for ID. Omitted fields of `ficha_pendiente` are preserved. You may update decisions, flow, sources, trigger, outcome and summary. Keep every previous note. Record a new condition once, as the rule of the decision step with its exits.

For a linear response use `{"tipo":"lineal","actor":"Browser"}`. For documentation use `tipo:"documental"`. Copy purely descriptive notes verbatim into `propiedades`. For a path, include the full `flujo` alongside `profundidad` in the same action. An example `profundidad` value is `{"tipo":"recorrido","actor":"Person","condiciones":{"Did the branch change?":"compare"},"limites":[{"desde":"compare","salida":"Branch unknown","pregunta":"Who receives the rejection?"}]}`.

Map each existing decision text to its own decision ID in `condiciones`. Each decision needs a rule and at least two distinct named exits. Every step needs an actor and a source. Every sequence and outcome needs evidence. Known outcomes name a result step. For an unknown exit add `limites` and omit the corresponding outcome. List only independent event starts in `disparadores`. The `lectura` path follows directed edges from `inicio`.

An external test comparing a constant response creates a test branch, not a branch in the program. A linear action that always returns the same value can remain a linear card. Copy a previous question verbatim in `limites[].pregunta` when it belongs to an exit. In `decisiones` put answered questions in `resueltas`. For a question outside the inventory, send empty `acciones` and `cobertura` with `preguntas_abiertas` entries of shape `{pregunta,accion_id,fuentes}`. Copy the question and cite the last observed step. The final map stays partial.

For a newly discovered decision with no previous notes the board can use the step rule. You can omit `decisiones`, `condiciones` and `propiedades` for that case. An algorithm boundary belongs in `limites`. A missing label, name or documentary source is a general open question with a source.

## Words on the board

In depth batches `textos` may provide individual names for keys `accion`, `paso:<id>` and `relacion:<id>` within this card. Filum computes the digest from the source card. Never edit `lenguaje` directly. Omit entries that are already clear. Preserve the full technical rule.

```json
{"textos":{"paso:compare":{"nombre":"Are there zero seats?","explicacion":"Exactly zero keeps the request pending.","alias":["waiting list"]}}}
```

Prefer one or two lines. Use at most 120 characters for `nombre`, 1,000 for `explicacion` and 16 aliases of at most 120 characters each. Recheck the description whenever a condition changes.

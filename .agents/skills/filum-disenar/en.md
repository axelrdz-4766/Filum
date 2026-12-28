---
name: filum-disenar
description: Follow a software action with the person using Filum. Design a flow, check the affected callers and resolve product decisions before drafting an agreement.
---

# Design an action

Start with the person's question. Keep the names and steps of a freehand design. In assisted mode, ask about the one choice that changes the outcome. When the person only asks for an explanation, you can finish in chat. For the Git kit, record a new design using the [action record](../../../metodo/plantillas/accion.md).

## Ground the discussion

On an inherited project, confirm the working copy and branch. Identify the control or event that starts the behavior. Follow the effect to a result the person can observe. Check the callers that depend on it. In a new design, establish the trigger, decisions and outcomes. A short Markdown path works for a first sketch.

Keep observations of code, results of running the software and hypotheses distinct. Link to relative paths. Leave an undocumented rationale empty. Mark a proposed explanation as a hypothesis. Save open questions with the action.

## Read a path in the board

- Start with `contexto(alcance="orientacion")`. Use `buscar_en_mapa` with `documento_id`, `version` and `compacto=true`. Try the visible label first. Resolve competing matches using the effect, the source and the caller. Open `detalle_mapa` with `accion_id` and `elemento_id`, including for arrows. Read more with `desde`. Refresh the context if the version changes.
- For a walkthrough, start at the selected question. Describe the exit taken and how it differs from the other available exits. Track visits by ID. A simulation shows the choices tried on the board. Verify the program before reporting a runtime result. If earlier visits are missing, state what you can see.
- In `recorrido.ciclo` check what changes between visits. If `puede_volver` is true but `vuelve_sin_otra_eleccion` is false, identify the intermediate choice that permits a return. An exit can lead into a different loop. With `sin_salida_en_este_nivel`, explain the limits of the drawing and check the source before claiming the program cannot exit.
- Compare a saved reference from its original visit. Identify the first different exit, who acted and what changed. Two different paths can end in the same box. Same-name boxes can produce different outcomes. Keep the former path as a clue to what needs to stay the same.

## Propose the smallest useful alternative

Check `capa` and `bloqueado`. To explain today's behavior, use `mostrar_flujo` on the observed path. For an alternative use `proponer` on the same board and mapped action. Keep step IDs for corrections. Re-read the version before another operation. A comparison is read-only. If editing is blocked, explain the unresolved difference.

Use [architecture questions](references/architecture.en.md) only where the decision matters. Explain alternatives through their effect on the person. Leave the choice with them. Before proposing an agreement, compare `origen` and `diseno` in the change context. Preserve the behavior that other callers need. Only cite an implementation when you have the source. Designing an alternative grants no permission to change code.

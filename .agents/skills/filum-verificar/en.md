---
name: filum-verificar
description: Verify an approved Filum revision against the exact candidate, inspect an existing receipt or explain what a different working copy would receive.
---

# Verify a change and recover evidence

Distinguish a question about an existing result from a request to run checks. For the Git kit read the [project record](../../../metodo/registro.md), run `python3 metodo/comprobar.py` and identify the revision and code behind each result. To compare an explicit commit, pass its full SHA with `--commit`.

For a new check, recover the approved revision, its seal, criteria and diff first. Exercise the ordinary entry point and the relevant callers. When practical, show that the case fails on the old behavior. For structural or performance claims use an observation that measures that property.

## Challenge an apparent success

Verify that the intended case actually ran and the patch kept the measuring procedure intact. A zero exit code alone proves little. For writes read the destination again and compare data that should survive. For a recoverable error reproduce it in a temporary copy and retry with the same control. Distinguish simulated responses from real collisions. Count skipped cases, empty filters and changes to the verifier as pending until there is independent evidence.

For example, after a failed save check the visible and accessible names on the retry control. Confirm that a changed branch blocks the write and that returning to the original branch allows the same edit to be saved. In Filum, after building, run `node --test tests/recuperar-guardado.test.mjs`. Keep the first failure and the command that produced it.

Record procedure, command output, verifier version when relevant and result per criterion against the exact tested commit or working tree. Preserve failures and missing coverage as well as passes. Human acceptance requires a separate decision.

## Follow the evidence on a board

1. Read `contexto(alcance="cambio")` for the selected step. Supply `intento` to retrieve a specific receipt. If the agreement moved, use `alcance="historial"` with `contrato_id` and page with `desde=historial.siguiente`. Random IDs do not give chronological order.
2. Call `revisar_entrega` with `documento_id`, `sesion` and `intento`. Use a full local SHA if asked about that commit. Compare the current revision with the tested one. Check later attempts, unexpected edits and the product consequence.
3. For a short review, `contrastar_evidencia` separates `resultado_original`, `material_local.estado`, `exportacion.estado` and `primera_diferencia`. `vigente` only reports whether the working copy and inputs match. Check `avisos` even then. For each `criterio` distinguish the original verdict from coverage of the named destination. Check files and generated inputs. A changed copy needs a new check. A missing export leaves the original result intact. If a local or exported report changed, explain what cannot be certified.
4. To show a difference choose a path from `destinos[destino].archivos`. Repeat `revisar_entrega` with `archivo` containing the current `destino`, `ruta`, `huella` and `referencia`. Cite the first differing line and version without exposing sensitive content. Refresh the destination if stale. If the original is missing explain the limit.

On a large map, start with `contexto(alcance="orientacion")`. Use `buscar_en_mapa` with the current document and version, then `detalle_mapa` with the action and element IDs. Follow the specific outcome back to the check. Explain what remains to be tried and where to resume. A local result alone cannot establish a push, deployment or unrecorded human acceptance.

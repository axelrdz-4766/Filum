import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";

test("Una cita abre la línea del checkout e identifica los cambios posteriores", async (t) => {
  const repo = await proyecto(t);
  const texto = "export function validar() {\n  return true;\n}\n";
  const ruta = "dibujo.ts";
  await writeFile(join(repo, ruta), texto);
  await writeFile(join(repo, ".env"), "PRIVADO=ejemplo");
  const { url } = await abrir(t, repo);
  const huella = createHash("sha256").update(texto).digest("hex");
  const leer = (ruta, linea = 2) =>
    fetch(
      url + "/api/mapa/fuente?" + new URLSearchParams({ ruta, linea, huella }),
    );
  const original = await (await leer(ruta)).json();
  assert.equal(original.vigente, true);
  assert.equal(original.lineas[2 - original.primera], "  return true;");
  await writeFile(join(repo, ruta), texto.replace("true", "false"));
  const modificado = await (await leer(ruta)).json();
  assert.equal(modificado.vigente, false);
  assert.equal(modificado.lineas[2 - modificado.primera], "  return false;");
  for (const [ruta, linea] of [
    [".env", 1],
    ["../archivo.ts", 1],
    ["dibujo.ts", 999],
  ]) {
    assert.equal((await leer(ruta, linea)).status, 400);
  }
});

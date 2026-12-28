import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, carpetaTemporal, proyecto, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

test("Un archivo suelto vincula un clon y compara la fuente sellada sin cambiar de rama", async (t) => {
  const r = await proyecto(t),
    c = await carpetaTemporal(t, "filum-historia-");
  const ruta = "accion.ts",
    original = "export const flujo = 1;\n",
    huella = createHash("sha256").update(original).digest("hex");
  await writeFile(join(r, ruta), original);
  git(r, "add", ".");
  git(r, "commit", "-qm", "fuente");
  const commit = git(r, "rev-parse", "HEAD");
  const clon = join(c, "segunda copia");
  execFileSync("git", ["clone", "-q", r, clon]);
  git(clon, "switch", "-qc", "otra");
  const archivo = join(c, "mapa.filum"),
    documento = JSON.stringify({
      id: "prueba",
      formato: 5,
      pasos: [],
      conexiones: [],
    });
  await writeFile(archivo, documento);
  const { url, pagina } = await abrir(t, archivo, "/");
  await pagina.getByText("Pizarra MCP · mapa.filum", { exact: true }).waitFor();
  const mcp = await cliente(url);
  const ctx = JSON.parse(await mcp("contexto", { alcance: "cambio" }));
  const req = { sesion: ctx.sesion, ruta, huella, commit, linea: 1 };
  const vinculo = await fetch(url + "/api/fuentes/vincular", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sesion: ctx.sesion, carpeta: clon }),
  });
  assert.equal(vinculo.status, 200);
  const ver = async (q = req) => JSON.parse(await mcp("comparar_fuente", q));
  assert.equal((await ver()).estado, "coincide");
  await writeFile(join(clon, ruta), "export const flujo = 2;\n");
  const f = await ver();
  assert.equal(f.estado, "historica");
  assert.equal(f.historica.lineas[0], "export const flujo = 1;");
  assert.equal(f.actual.lineas[0], "export const flujo = 2;");
  assert.equal(
    (await ver({ ...req, huella: "0".repeat(64) })).estado,
    "original_no_disponible",
  );
  assert.equal(git(clon, "branch", "--show-current"), "otra");
  assert.equal(await readFile(archivo, "utf8"), documento);
});

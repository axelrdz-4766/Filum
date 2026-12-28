// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { abrir, git } from "./ayudas.mjs";

// Las únicas respuestas simuladas son el borrador y el parche de Codex.
// La petición, la comprobación de la fuente y las pruebas usan el taller real.
async function preparar(t, { interferir = false, modificar = true } = {}) {
  const impacto = modificar ? [
    { ruta: "pedidos.mjs", uso: "modificar", razon: "Reconocer una dirección en blanco" },
    { ruta: "pedidos.test.mjs", uso: "comprobar", razon: "Conservar los casos de pedidos" },
  ] : [];
  const padre = await mkdtemp(join(tmpdir(), "filum-practica-"));
  t.after(() => rm(padre, { recursive: true, force: true }));
  await writeFile(
    join(padre, "codex"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const arg = k => process.argv[process.argv.indexOf(k)+1];
const contrato=JSON.parse(fs.readFileSync(arg("--output-schema"))).properties.criterios;
fs.readFileSync(0);
if (!contrato) fs.writeFileSync(__dirname+"/inicio","intento");
if (contrato && ${interferir}) fs.appendFileSync(arg("-C") + "/pedidos.mjs", "// otra persona\\n");
fs.writeFileSync(arg("-o"),JSON.stringify(contrato ? {
  fase:"Pedidos",etapa:"Datos",conservar:"Servir si hay dirección",impacto:${JSON.stringify(impacto)},preguntas:[],
  criterios:[{texto:"Pedir la dirección si solo hay espacios",procedimiento:["node","--test","pedidos.test.mjs"]}]
} : { cambios:[{ ruta:"pedidos.mjs", antes:"return direccion ?",despues:"return direccion?.trim() ?" }], pregunta:null }));
`,
    { mode: 0o700 },
  );
  const path = process.env.PATH;
  let taller;
  try {
    process.env.PATH = padre + ":" + path;
    taller = await abrir(t, ["--practica", padre], "/");
  } finally {
    process.env.PATH = path;
  }
  const { pagina: p, url } = taller;
  p.setDefaultTimeout(7800);
  const repo = (await (await p.request.get(url + "/api/documentos")).json()).repo;
  const boton = (name) => p.getByRole("button", { name, exact: true });
  const fuente = join(repo, "pedidos.mjs");
  const bytes = await readFile(fuente, "utf8");
  await boton("Proponer cambio aquí").click();
  await boton("Usar el borrador del paso").click();
  const respuesta = p.waitForResponse((r) => r.url().endsWith("/api/contratos/preparar"));
  await boton("Preparar cambio").click();
  return { p, boton, repo, fuente, bytes, marca: join(padre, "inicio"), r: await respuesta };
}

test("Una práctica preparada comprueba la fuente que estaba abierta y llega al primer parche", async (t) => {
  const { p, boton, repo, fuente, bytes, r } = await preparar(t);
  assert.equal(r.status(), 200);
  await boton("Revisar para aprobar").click();
  const texto = JSON.parse(await p.locator(".revision-contrato details pre").first().textContent());
  assert.equal(
    texto.origenes[0].fuentes[0].huella,
    createHash("sha256").update(bytes).digest("hex"),
  );
  assert.deepEqual(
    texto.acuerdo.impacto.map(({ ruta, uso }) => [ruta, uso]),
    [["pedidos.mjs", "modificar"], ["pedidos.test.mjs", "comprobar"]],
  );
  const inicio = p.waitForResponse((r) => r.url().endsWith("/api/ejecuciones/iniciar"));
  await boton("Aprobar y ejecutar").click();
  assert.equal((await inicio).status(), 200);
  const resultado = p.locator(".resultado-contrato summary").first();
  await resultado.waitFor({ timeout: 20000 });
  assert.match(await resultado.innerText(), /Criterio superado · 1 de 1/);
  await boton("Guardar").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const d = JSON.parse(await readFile(join(repo, "pedido.filum"), "utf8"));
  assert.equal(d.contratos[0].procedencias["1"].commit, git(repo, "rev-parse", "HEAD"));
  assert.equal(d.ejecuciones.length, 1);
  assert.equal(d.ejecuciones[0].criterios[0].estado, "pasó");
  assert.equal(await readFile(fuente, "utf8"), bytes.replace("direccion ?", "direccion?.trim() ?"));
});

test("Citar la fuente de la práctica sólo para revisarla no autoriza editarla", async (t) => {
  const { p, boton, fuente, bytes, r, marca } = await preparar(t, { modificar: false });
  assert.equal(r.status(), 200);
  await boton("Revisar para aprobar").click();
  const texto = JSON.parse(await p.locator(".revision-contrato details pre").first().textContent());
  assert.deepEqual(
    texto.acuerdo.impacto.map(({ ruta, uso }) => [ruta, uso]),
    [["pedidos.mjs", "revisar"]],
  );
  await boton("Aprobar y ejecutar").click();
  const recibo = p.locator(".resultado-contrato").first();
  await recibo.locator(":scope > summary").click();
  assert.match(await recibo.innerText(), /fuera del alcance aprobado/);
  assert.equal(await readFile(marca, "utf8"), "intento");
  assert.equal(await readFile(fuente, "utf8"), bytes);
});

test("Si cambia la fuente mientras se prepara, queda la petición y se descarta ese borrador", async (t) => {
  const { p, boton, fuente, bytes, r, marca } = await preparar(t, { interferir: true });
  assert.equal(r.status(), 409);
  assert.match(await r.text(), /cambió.*prepar/i);
  assert.match(await p.getByLabel("Qué cambia").inputValue(), /si la dirección/);
  assert.equal(await boton("Revisar para aprobar").count(), 0);
  assert.equal(await readFile(fuente, "utf8"), bytes + "// otra persona\n");
  await assert.rejects(readFile(marca), { code: "ENOENT" });
});

test("Una edición después de preparar impide ejecutar y evita volver a aprobar el mismo acuerdo", async (t) => {
  const { p, boton, fuente, bytes, r, marca } = await preparar(t);
  assert.equal(r.status(), 200);
  await boton("Revisar para aprobar").click();
  await writeFile(fuente, bytes + "// a mano\n");
  const inicio = p.waitForResponse((r) => r.url().endsWith("/api/ejecuciones/iniciar"));
  await boton("Aprobar y ejecutar").click();
  assert.equal((await inicio).status(), 409);
  const seccion = p.getByRole("region", { name: "Ejecución del contrato" });
  await seccion.getByRole("button", { name: "Revisé las diferencias · ejecutar" }).waitFor();
  assert.equal(await boton("Aprobar y ejecutar").count(), 0);
  assert.match(await seccion.innerText(), /pedidos\.mjs/);
  assert.doesNotMatch(await seccion.innerText(), /[0-9a-f]{64}/);
  assert.equal(await readFile(fuente, "utf8"), bytes + "// a mano\n");
  // Una comparación que se acaba de mostrar tampoco autoriza una edición posterior.
  await writeFile(fuente, bytes + "// cambió después de revisar\n");
  const segunda = p.waitForResponse((r) => r.url().endsWith("/api/ejecuciones/iniciar"));
  await seccion.getByRole("button", { name: "Revisé las diferencias · ejecutar" }).click();
  const b = await segunda;
  assert.equal(b.status(), 409);
  assert.notEqual(await b.text(), await (await inicio).text());
  assert.equal(await readFile(fuente, "utf8"), bytes + "// cambió después de revisar\n");
  await assert.rejects(readFile(marca), { code: "ENOENT" });
});

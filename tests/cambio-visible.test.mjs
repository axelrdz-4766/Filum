// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, identidad, paso, seleccionado } from "./contratos-ayudas.mjs";

const peticion = "Si falta la dirección, pide los datos antes de preparar el envío. "
  .repeat(4)
  .trim();
const regla = "Una dirección vacía vuelve a la persona que hizo el pedido.";
const prueba = ["node", "--test", "envio.test.mjs"];

async function escenario(t, ancho) {
  const repo = await proyecto(t);
  const archivo = join(repo, "pedido.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      formato: 7,
      id: "doc",
      pasos: [paso, { ...paso, nombre: "Otra acción", id: "otra", y: 300 }],
      conexiones: [],
    }),
  );
  await writeFile(join(repo, "valor.txt"), "enviar");
  await writeFile(
    join(repo, "envio.test.mjs"),
    `import test from "node:test"; import assert from "node:assert/strict"; import {readFileSync} from "node:fs";
 test("No enviar sin datos",()=>assert.equal(readFileSync("valor.txt","utf8"),"pedir"));`,
  );
  const { pagina: p, url } = await abrir(t, archivo, "/", {
    viewport: { width: ancho, height: ancho < 800 ? 670 : 820 },
    hasTouch: ancho < 800,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(12000);
  const call = await cliente(url);
  await p.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(call, "guardar");
  await call("proponer_contrato", {
    ...identidad(ctx),
    operacion: "envio",
    contenido: {
      cambio: peticion,
      conservar: "Una dirección válida sigue hacia el reparto.",
      criterios: [regla],
      fase: "Pedidos",
      etapa: "Entrega",
      procedimientos: { K1: prueba },
    },
  });
  const q = {
    documento_id: "doc",
    sesion: ctx.sesion,
    contrato_id: "envio",
    revision: 1,
    rama: "main",
  };
  const boton = (name) => p.getByRole("button", { name, exact: true });
  return { p, url, q, call, boton, archivo, repo };
}
async function aLaVista(loc) {
  await loc.waitFor();
  const v = await loc.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return (
      r.left >= 0 &&
      r.right <= innerWidth &&
      e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    );
  });
  assert.ok(v, "El centro del control debe estar a la vista y libre");
}
test("C-060 · En una pantalla estrecha se distingue el acuerdo de autorizar un comando", async (t) => {
  const { p, boton, repo } = await escenario(t, 320);
  const intentos = [];
  p.on("request", (q) => {
    if (q.url().includes("ejecuciones/iniciar")) intentos.push(q.url());
  });
  const abrir = boton("Revisar para aprobar");
  await aLaVista(abrir);
  await abrir.tap();
  const region = p.getByRole("region", { name: "Revisar r1" });
  await aLaVista(region.getByText("1 comprobación local"));
  await aLaVista(region.getByText("main", { exact: true }));
  assert.ok((await region.innerText()).includes(JSON.stringify(prueba)));
  assert.equal(
    await p
      .getByRole("article")
      .evaluate((n) => n.innerText.split("Si falta la dirección").length - 1),
    4,
  );
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => document.activeElement?.textContent === "Revisar para aprobar");
  await p.getByText("Administrar contrato").tap();
  await boton("Rechazar borrador").tap();
  assert.equal(await abrir.count(), 0);
  assert.deepEqual(intentos, []);
  assert.equal(await readFile(join(repo, "valor.txt"), "utf8"), "enviar");
});
test("C-060 · El recibo supera al aviso atrasado y los procedimientos nuevos no sustituyen al comprobado", async (t) => {
  const { p, url, q, call, boton, archivo } = await escenario(t, 1250);
  await boton("Revisar para aprobar").click();
  await boton("Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const respuesta = await fetch(url + "/api/ejecuciones/procedimientos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...q, procedimientos: { K1: prueba } }),
  });
  assert.equal(respuesta.status, 200);
  const inicio = JSON.parse(await call("iniciar_ejecucion", q));
  const aviso = p.locator("#actividadEjecucion button");
  await aviso.filter({ hasText: /Esperando el primer parche/ }).waitFor();
  // Mantener congelada la respuesta anterior de la vista global. El panel recibe el cierre real.
  await p.route("**/api/ejecuciones/actividad", (route) =>
    route.fulfill({ json: { intentos: [inicio.intento], recibos: [] } }),
  );
  await call("entregar_parche", {
    ...q,
    intento: inicio.intento.id,
    cambios: [{ ruta: "valor.txt", antes: "enviar", despues: "pedir" }],
  });
  await aLaVista(p.locator(".ficha-contrato .recuento-resultado").filter({ hasText: "1 de 1" }));
  await aviso.filter({ hasText: "Criterios comprobados" }).waitFor();
  await p.getByText("Procedimientos de prueba", { exact: true }).click();
  const campo = p.getByRole("region", { name: "Ejecución del contrato" }).getByRole("textbox");
  assert.equal(await campo.inputValue(), prueba.join("\n"));
  await campo.fill("node\n--test\n--test-reporter=tap\nenvio.test.mjs");
  assert.ok(await boton("Volver a ejecutar").isDisabled());
  await boton("Guardar procedimientos locales").click();
  await p.getByText(/Guardadas para el próximo intento/).waitFor();
  await p.locator("[data-paso=otra]").click();
  await aviso.click();
  const historial = p.getByRole("dialog", { name: "Historial de cambios" });
  await historial.locator(".recuento-resultado").filter({ hasText: "1 de 1" }).waitFor();
  await boton("Cerrar historial").click();
  await p.locator("[data-paso=guardar]").click();
  await p.getByText("Procedimientos de prueba", { exact: true }).click();
  assert.ok((await campo.inputValue()).includes("--test-reporter=tap"));
  const v = JSON.parse(await call("consultar_ejecucion", q));
  assert.deepEqual(v.procedimientos.K1, prueba);
  assert.deepEqual(v.procedimientos_siguientes.K1, [
    "node",
    "--test",
    "--test-reporter=tap",
    "envio.test.mjs",
  ]);
  await guardar(p);
  const d = JSON.parse(await readFile(archivo, "utf8"));
  assert.equal(d.ejecuciones.length, 1);
  assert.deepEqual(d.ejecuciones[0].criterios[0].procedimiento, prueba);
  assert.notEqual(d.ejecuciones[0].aceptacion_humana, "aceptada");
});

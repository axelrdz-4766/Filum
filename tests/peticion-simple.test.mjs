// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { abrir, carpetaTemporal, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado } from "./contratos-ayudas.mjs";

test("C-096 · una frase en una pizarra suelta, vincular, revisar y autorizar antes del intento por MCP", async (t) => {
  const repo = await proyecto(t);
  const carpeta = await carpetaTemporal(t, "filum propuesta ");
  const archivo = join(carpeta, "idea.filum");
  const original = JSON.stringify({
    id: "idea",
    formato: 2,
    pasos: [paso],
    conexiones: [],
  });
  await writeFile(archivo, original);
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(7000);
  const call = await cliente(url);
  let invocaciones = 0;
  p.on("request", (r) => {
    if (/contratos\/preparar|ejecuciones\/iniciar/.test(r.url()))
      invocaciones++;
  });
  const boton = (name) => p.getByRole("button", { name, exact: true });
  await p.locator("[data-paso=guardar]").click();
  await boton("Proponer cambio").click();
  const form = p.locator(".form-contrato");
  assert.equal(await form.getByRole("textbox").count(), 1);
  assert.ok(await boton("Preparar cambio").isHidden());
  await form.getByLabel("Qué cambia").fill("Avisar dónde se guardó");
  await boton("Crear borrador").click();
  await p.getByText(/Filum espera tu aprobación/).waitFor();
  const actual = await seleccionado(call, "guardar");
  assert.equal(actual.repositorio_disponible, false);
  await p.locator(".espera-aprobacion summary").click();
  await p.getByLabel("Carpeta del proyecto").fill(repo);
  await boton("Usar esta carpeta").click();
  await p.locator(".espera-aprobacion summary").waitFor({ state: "hidden" });
  const vinculado = await seleccionado(call, "guardar");
  assert.equal(vinculado.rama_destino, "main");
  assert.equal(vinculado.sesion, actual.sesion);
  for (const [herramienta, parametros] of [
    ["contexto", {}],
    ["contexto", { alcance: "orientacion" }],
    ["buscar_en_mapa", {
      documento_id: vinculado.documento_id, version: vinculado.version, consulta: "guardar"
    }],
  ]) {
    assert.equal(JSON.parse(await call(herramienta, parametros)).repositorio_disponible, true, herramienta);
  }
  await boton("Revisar para aprobar").click();
  await p.getByText("Añade un criterio observable.").waitFor();
  await boton("Completar borrador").click();
  await p.getByLabel("Cómo lo comprobaremos").fill("Muestra idea.filum");
  await boton("Actualizar borrador").click();
  await boton("Revisar para aprobar").click();
  await p.getByText("Ejecutar en main", {exact:true}).waitFor();
  await boton("Aprobar y ejecutar").waitFor();
  await boton("Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const aprobado = await seleccionado(call, "guardar");
  const intento = JSON.parse(await call("iniciar_ejecucion", {
    sesion: aprobado.sesion, documento_id: aprobado.documento_id,
    contrato_id: aprobado.contratos[0].id, revision: 1, rama:"main"
  }));
  assert.equal(intento.destino.rama, "main");
  const actividad = await p.request.post(url + "/api/ejecuciones/actividad", {
    data: {sesion: aprobado.sesion, documento_id: aprobado.documento_id}
  });
  assert.equal((await actividad.json()).intentos[0].id, intento.intento.id);
  assert.equal(invocaciones, 0);
  assert.equal(await readFile(archivo, "utf8"), original);
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";

const boton = (p, name) => p.getByRole("button", { name, exact: true });
const solicitar = (p) => p.evaluate(() => window.filumEscritorio.solicitarCierre());
const cerradas = (p) => p.evaluate(() => window.cierres);

async function pizarra(t, libre = false) {
  const archivo = join(await proyecto(t), "Mi prueba.filum");
  const original = JSON.stringify({
    id: "reserva", formato: 7, conexiones: [],
    pasos: [{ id: "a", nombre: "Original", tipo: "accion", x: 120, y: 170 }],
  });
  await writeFile(archivo, original);
  const { pagina: p } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(5500);
  // Únicamente se sustituye el puente nativo. El guardado del archivo es real.
  await p.addInitScript((libre) => {
    window.filumEscritorio = { libre };
    window.cierres = 0;
    window.__TAURI__ = { core: { async invoke(cmd) {
      if (cmd === "cerrar_pizarra") { window.cierres++; return; }
      if (cmd === "exportar_libre") { window.exportaciones = 1; return false; }
      throw new Error(cmd);
    } } };
  }, libre);
  await p.reload();
  await p.locator('[data-paso="a"]').click();
  const campo = p.getByLabel("Nombre del paso");
  await campo.fill("Mi edición");
  await p.getByText("Cambios por guardar.", { exact: true }).waitFor();
  return { p, campo, archivo, original, dialogo: p.getByRole("dialog", { name: /cerrar/i }) };
}

test("Cerrar dos veces exige decidir una vez, Escape conserva la edición y descartar no escribe", async t => {
  const { p, campo, archivo, original, dialogo } = await pizarra(t);
  await solicitar(p);
  await solicitar(p);
  await dialogo.waitFor();
  assert.equal(await dialogo.count(), 1);
  assert.equal(await cerradas(p), 0);
  assert.ok(await boton(dialogo, "Seguir editando").evaluate(e => e === document.activeElement));
  await p.keyboard.press("Escape");
  await dialogo.waitFor({state:"hidden"});
  assert.equal(await campo.inputValue(), "Mi edición");
  await solicitar(p);
  await boton(dialogo, "Seguir editando").click();
  assert.equal(await cerradas(p), 0);
  await solicitar(p);
  await boton(dialogo, "Descartar y cerrar").click();
  await p.waitForFunction(() => window.cierres === 1);
  assert.equal(await readFile(archivo,"utf8"), original);
});

test("Guardar y cerrar escribe el documento antes de pedir el cierre de esta ventana", async t => {
  const { p, archivo, dialogo } = await pizarra(t);
  await solicitar(p);
  await boton(dialogo,"Guardar y cerrar").click();
  await p.waitForFunction(() => window.cierres === 1);
  assert.equal(JSON.parse(await readFile(archivo,"utf8")).pasos[0].nombre, "Mi edición");
});

test("Si otra persona escribió, el cierre conserva las dos versiones", async t => {
  const { p, campo, archivo, original, dialogo } = await pizarra(t);
  const otra = original.replace("Original","Cambio externo");
  await writeFile(archivo,otra);
  await solicitar(p);
  await boton(dialogo,"Guardar y cerrar").click();
  await boton(p,"Guardar una copia").waitFor();
  assert.equal(await cerradas(p),0);
  assert.equal(await readFile(archivo,"utf8"),otra);
  assert.equal(await campo.inputValue(),"Mi edición");
});

test("Cancelar la exportación de una sesión libre deja el dibujo abierto", async t => {
  const { p, campo, archivo, original, dialogo } = await pizarra(t,true);
  await solicitar(p);
  await boton(dialogo,"Guardar y cerrar").click();
  await p.getByText(/Guardado cancelado/).waitFor();
  assert.equal(await p.evaluate(()=>window.exportaciones),1);
  assert.equal(await cerradas(p),0);
  assert.equal(await readFile(archivo,"utf8"),original);
  assert.equal(await campo.inputValue(),"Mi edición");
});

test("Una edición posterior a la petición de guardado impide el cierre", async t => {
  const { p, campo, archivo, dialogo } = await pizarra(t);
  let soltar;
  const espera = new Promise(resolver => { soltar = resolver; });
  await p.route("**/api/documentos/guardar", async ruta => {
    await espera;
    await ruta.continue();
  });
  await solicitar(p);
  const inicial = p.waitForRequest("**/api/documentos/guardar");
  await boton(dialogo,"Guardar y cerrar").click();
  await inicial;
  try {
    await campo.fill("Mi siguiente edición");
    await solicitar(p);
    assert.equal(await cerradas(p),0);
  } finally { soltar(); }
  await p.locator('#save:not([disabled])').waitFor();
  await solicitar(p);
  await dialogo.waitFor();
  assert.equal(await cerradas(p),0);
  assert.equal(JSON.parse(await readFile(archivo,"utf8")).pasos[0].nombre,"Mi edición");
  assert.equal(await campo.inputValue(),"Mi siguiente edición");
});

test("Una negativa del escritorio recupera el teclado y permite reintentar", async t => {
  const { p, campo, archivo, original, dialogo } = await pizarra(t);
  await p.evaluate(() => {
    const anterior = window.__TAURI__.core.invoke;
    window.__TAURI__.core.invoke = async cmd => {
      window.__TAURI__.core.invoke = anterior;
      throw new Error(cmd);
    };
  });
  await solicitar(p);
  await boton(dialogo,"Descartar y cerrar").click();
  await p.getByText(/No se pudo cerrar la pizarra/).waitFor();
  await campo.fill("Otro intento");
  assert.equal(await readFile(archivo,"utf8"),original);
  await solicitar(p);
  await boton(dialogo,"Guardar y cerrar").click();
  await p.waitForFunction(() => window.cierres === 1);
  assert.equal(JSON.parse(await readFile(archivo,"utf8")).pasos[0].nombre,"Otro intento");
});

test("Un documento ya guardado se cierra sin volver a preguntar", async t => {
  const { p, dialogo } = await pizarra(t);
  await boton(p,"Guardar").click();
  await p.getByText("Documento guardado.",{exact:true}).waitFor();
  await solicitar(p);
  await p.waitForFunction(() => window.cierres === 1);
  assert.equal(await dialogo.count(), 0);
});

test("Un corte antes de escribir conserva el texto y permite volver a guardar al cerrar", async t => {
  const { p, campo, archivo, original, dialogo } = await pizarra(t);
  await p.route("**/api/documentos/guardar", ruta => ruta.abort("connectionreset"), { times: 1 });
  await solicitar(p);
  await boton(dialogo, "Guardar y cerrar").click();
  await boton(p, "Reintentar guardado").waitFor();
  assert.match(await p.locator("#explicacionGuardado").textContent(), /No se pudo confirmar el guardado/);
  assert.equal(await cerradas(p), 0);
  assert.equal(await campo.inputValue(), "Mi edición");
  assert.equal(await readFile(archivo, "utf8"), original);
  await solicitar(p);
  await boton(dialogo, "Guardar y cerrar").click();
  await p.waitForFunction(() => window.cierres === 1);
  assert.equal(JSON.parse(await readFile(archivo, "utf8")).pasos[0].nombre, "Mi edición");
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as esperar } from "node:timers/promises";
import { build } from "esbuild";
import { abrir, abrirDetallesPaso } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { conMapa, guardar, seleccionado, paso } from "./contratos-ayudas.mjs";

const id = "consultar-dibujo-compartido",
  nodo = "vigencia-sesion",
  nombre = "¿Hay una sesión compartida vigente?";
const btn = (p, name) => p.getByRole("button", { name, exact: true });
async function listo(p) {
  await p
    .locator("[data-disposicion=elk] [data-paso=vigencia-sesion]")
    .waitFor();
}
async function ver(call, capa) {
  for (let i = 0; i < 60; i++) {
    const v = JSON.parse(await call("contexto", { alcance: "orientacion" }));
    if (v.capa === capa) return v;
    await esperar(75);
  }
  assert.fail("No llegó " + capa);
}
async function reabrir(t, archivo) {
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(8000);
  await p
    .getByText("Pizarra MCP · filum-prueba.filum", { exact: true })
    .waitFor();
  const call = await cliente(url);
  const { documento_id, version } = await ver(call, "actual");
  await call("mostrar_flujo", {
    documento_id,
    version,
    consulta: id,
    accion_id: id,
    paso_id: nodo,
  });
  await listo(p);
  return { p, call };
}
test("C-053 · el MCP dibuja en la propuesta y deshacer sobrevive al cierre", async (t) => {
  const { p, call, archivo, mostrar, cerrar } = await conMapa(t);
  const inicial = JSON.parse(await readFile(archivo));
  const q = await mostrar(id, nodo, nombre);
  await listo(p);
  await btn(p, "Diseñar aquí").click();
  const { documento_id, version } = await ver(call, "propuesta");
  const nueva = {
    ...paso,
    id: "renovar",
    nombre: "Renovar sesión",
    x: 485,
    y: 420,
  };
  await call("proponer", {
    documento_id,
    version,
    resumen: "Permitir renovar",
    pasos: [nueva],
    conexiones: [
      { id: "opcion", desde: nodo, hasta: nueva.id, etiqueta: "Renovar" },
    ],
    eliminar: ["abrir-archivo"],
  });
  await p.locator("[data-paso=renovar]").waitFor();
  await p.getByLabel("Nombre del paso", { exact: true }).fill("¿Sigue activa?");
  await btn(p, "Comparar").click();
  await p.locator('[data-paso=renovar][data-diferencia="añadido"]').waitFor();
  await p
    .locator('[data-paso=abrir-archivo][data-diferencia="retirado"]')
    .waitFor();
  await p
    .locator('[data-paso=vigencia-sesion][data-diferencia="editado"]')
    .waitFor();
  const ctx = await ver(call, "comparar");
  assert.equal(ctx.bloqueado, true);
  await assert.rejects(
    call("proponer", {
      documento_id,
      version: ctx.version,
      resumen: "Borrar",
      eliminar: [nodo],
    }),
    /Abre la propuesta/,
  );
  const actual = await seleccionado(call, nodo);
  assert.deepEqual(actual.origen, q.origen);
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({
      path: process.env.FILUM_CAPTURAS + "/comparacion.png",
    });
  await btn(p, "Actual").click();
  await btn(p, nombre).waitFor();
  assert.equal(await p.locator("[data-paso=renovar]").count(), 0);
  await guardar(p);
  const guardado = JSON.parse(await readFile(archivo));
  assert.equal(guardado.formato, 7);
  assert.equal(guardado.niveles, undefined);
  assert.ok(
    guardado.disenos[id].despues.pasos.length <
      inicial.mapa.acciones[id].flujo.pasos.length,
  );
  assert.deepEqual(guardado.pasos, inicial.pasos);
  assert.equal(
    guardado.mapa.acciones[id].flujo.pasos.find((p) => p.id === nodo).nombre,
    nombre,
  );
  await cerrar();
  const otra = await reabrir(t, archivo);
  await btn(otra.p, "Propuesta").click();
  await btn(otra.p, "¿Sigue activa?").waitFor();
  await btn(otra.p, "Deshacer último cambio de Codex").click();
  await otra.p.locator("[data-paso=abrir-archivo]").waitFor();
  assert.equal(await otra.p.locator("[data-paso=renovar]").count(), 0);
  await btn(otra.p, "¿Sigue activa?").waitFor();
  otra.p.once("dialog", (d) => d.accept());
  await btn(otra.p, "Descartar diseño").click();
  await btn(otra.p, nombre).waitFor();
  await guardar(otra.p);
  assert.ok(!JSON.parse(await readFile(archivo)).disenos?.[id]);
});

test("C-053 · actualizar el nombre no arrasa un motivo de la persona", async (t) => {
  const { p, archivo, mostrar, cerrar } = await conMapa(t);
  await mostrar(id, nodo, nombre);
  await listo(p);
  await btn(p, "Diseñar aquí").click();
  await p.getByLabel("Nombre del paso", { exact: true }).fill("Mi propuesta");
  await abrirDetallesPaso(p);
  await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).fill("Ayudar a retomar");
  await guardar(p);
  await cerrar();
  const d = JSON.parse(await readFile(archivo));
  d.mapa.acciones[id].flujo.pasos.find((p) => p.id === nodo).nombre =
    "Nombre nuevo";
  await writeFile(archivo, JSON.stringify(d));
  const { p: segunda } = await reabrir(t, archivo);
  await btn(segunda, "Propuesta").click();
  await segunda
    .getByText("nombre · Hoy Nombre nuevo → Propuesta Mi propuesta")
    .waitFor();
  await btn(segunda, "Conservar lo actual").click();
  await btn(segunda, "Nombre nuevo").waitFor();
  await abrirDetallesPaso(segunda);
  assert.equal(
    await segunda.getByRole("textbox", { name: "Por qué se hace así", exact: true }).inputValue(),
    "Ayudar a retomar",
  );
  await guardar(segunda);
  assert.equal(
    JSON.parse(await readFile(archivo)).disenos[id].despues.pasos[0].motivo,
    "Ayudar a retomar",
  );
});

test("C-053 · una flecha hacia un paso retirado obliga a resolverlo sin extremos inválidos", async () => {
  const { outputFiles } = await build({
    entryPoints: ["web/diseno-local.ts"],
    bundle: true,
    format: "esm",
    write: false,
  });
  const { recortar, combinar } = await import(
    "data:text/javascript;base64," +
      Buffer.from(outputFiles[0].text).toString("base64")
  );
  const destino = { ...paso, id: "fin", nombre: "Fin" };
  const base = { pasos: [paso, destino], conexiones: [] };
  const propuesta = {
    ...base,
    conexiones: [{ id: "e", desde: paso.id, hasta: "fin", etiqueta: "Salir" }],
  };
  const delta = recortar(base, propuesta);
  const hoy = { pasos: [paso], conexiones: [] };
  assert.equal(combinar(hoy, delta).conflictos[0].campo, "extremo");
  assert.deepEqual(combinar(hoy, delta, "actual").grafo, hoy);
  assert.deepEqual(combinar(hoy, delta, "propuesta").grafo, propuesta);
});

test("C-054 · proponer parte del dibujo nuevo y conserva el origen observado", async (t) => {
  const { p, call, mostrar } = await conMapa(t);
  const inicial = await mostrar(id, nodo, nombre);
  await listo(p);
  await btn(p, "Diseñar aquí").click();
  await p
    .getByLabel("Nombre del paso", { exact: true })
    .fill("¿Sigue disponible?");
  await btn(p, "Proponer cambio").click();
  assert.match(
    await p.getByLabel("Qué cambia").inputValue(),
    /Sigue disponible/,
  );
  const ctx = await ver(call, "propuesta");
  const cambio = JSON.parse(await call("contexto", { alcance: "cambio" }));
  assert.deepEqual(cambio.origen, inicial.origen);
  assert.equal(
    cambio.diseno.despues.pasos.find((p) => p.id === nodo).nombre,
    "¿Sigue disponible?",
  );
  assert.ok(cambio.impacto_sugerido.some((r) => r.ruta === "src/codex.rs"));
  await btn(p, "Crear borrador").click();
  await btn(p, "Revisar para aprobar").waitFor();
  const rev = (await seleccionado(call, nodo)).contratos.at(-1).revisiones[0];
  assert.deepEqual(rev.origenes[0], inicial.origen);
  assert.match(rev.contenido.cambio, /Sigue disponible/);
  assert.equal(ctx.documento_id, cambio.documento_id);
});

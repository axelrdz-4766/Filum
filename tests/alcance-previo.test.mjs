// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, identidad, paso, seleccionado } from "./contratos-ayudas.mjs";

test("C-156 · el dibujo queda como origen y no se sella como ruta de ejecución", async t => {
  const repo = await proyecto(t), archivo = join(repo, "Inventario.filum");
  await writeFile(archivo, JSON.stringify({ id: "almacen", formato: 7, pasos: [paso], conexiones: [] }));
  const { pagina: p, url } = await abrir(t, archivo, "/");
  const call = await cliente(url);
  await p.locator("[data-paso=guardar]").click();
  const inicial = await seleccionado(call, paso.id);
  const contenido = {
    cambio: "Apartar dos piezas rotas", criterios: ["Quedan ocho disponibles."],
    fase: "Inventario", etapa: "Recibir",
    impacto: [{ruta:"Inventario.filum", uso:"revisar", razon:"Origen"}],
  };
  const contrato_id = "recepcion";
  const acuse = JSON.parse(await call("proponer_contrato", {
    ...identidad(inicial), operacion: contrato_id, contenido,
  }));
  await p.getByRole("button", {name:"Revisar para aprobar"}).click();
  const ctx = await seleccionado(call, paso.id);
  const referencia = {...identidad(ctx), contrato_id, revision:1};
  const lectura = JSON.parse(await call("revisar_contrato", referencia));
  assert.match(lectura.faltan.join(" "), /Inventario\.filum/);
  assert.match(acuse.impedimento, /Inventario\.filum/);
  await p.locator(".falta-acuerdo").getByText(/Inventario\.filum/).waitFor();
  assert.equal(await p.getByRole("button", {name:"Aprobar y ejecutar"}).count(), 0);
  const bloqueo = await fetch(url + "/api/contratos/aprobar", {
    method: "POST", headers: {"Content-Type":"application/json"},
    body: JSON.stringify({...referencia, sha256:lectura.sha256}),
  });
  assert.equal(bloqueo.status, 400);
  assert.match(await bloqueo.text(), /Inventario\.filum/);
  await p.getByRole("button", {name:"Cerrar revisión"}).click();
  await guardar(p);
  const guardado = JSON.parse(await readFile(archivo));
  const r = guardado.contratos[0].revisiones[0];
  assert.ok(!r.sello);
  assert.deepEqual(r.contenido.criterios,contenido.criterios);
  assert.equal(guardado.ejecuciones?.length ?? 0,0);
  const anterior = join(repo, "Historico.filum");
  r.sello = lectura.sha256;
  await writeFile(anterior, JSON.stringify(guardado));
  const copia = await abrir(t, anterior, "/");
  const consultar = await cliente(copia.url);
  await copia.pagina.locator("[data-paso=guardar]").click();
  const previa = await seleccionado(consultar,paso.id);
  await assert.rejects(consultar("iniciar_ejecucion", {
    documento_id:previa.documento_id, sesion:previa.sesion, contrato_id, revision:1, rama:"main",
  }), /Inventario\.filum/);
  await call("proponer_contrato", {
    ...identidad(await seleccionado(call,paso.id)), contrato_id, operacion:"corregida",
    contenido:{...contenido, impacto:[{ruta:"almacen.js",uso:"crear",razon:"Separar el daño"}]},
  });
  await p.getByText("Crear 1", {exact:false}).first().waitFor();
  await p.getByRole("button", {name:"Revisar para aprobar"}).click();
  await p.getByRole("button", {name:"Aprobar r1",exact:true}).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
});

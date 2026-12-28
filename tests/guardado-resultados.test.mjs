// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { taller, saludo } from "./entrega-ayudas.mjs";
import { abrir } from "./ayudas.mjs";

async function ver(p,texto) {
  await p.locator(".ficha-contrato").getByText(texto,{exact:true}).first().waitFor({timeout:8000});
}
test("C-167 · el acuerdo guardado no anticipa el resultado y dos intentos se recuperan enlazados", async t=>{
  const s=await taller(t), p=s.p;
  const {intento}=JSON.parse(await s.call("iniciar_ejecucion",s.q));
  await s.guardar();
  const previo=JSON.parse(await readFile(s.archivo));
  assert.equal(previo.contratos[0].revisiones[0].sello,intento.sello);
  assert.ok(!previo.ejecuciones?.length);
  await ver(p,"Acuerdo guardado");
  await s.call("entregar_parche",{...s.q,intento:intento.id,cambios:[{...saludo,despues:"mal"}]});
  await ver(p,"Resultado pendiente de guardar");
  await ver(p,"Diseño guardado");
  await ver(p,"Acuerdo guardado");
  const {recibo}=await s.ejecutar([{...saludo,antes:"mal"}],intento.id);
  assert.equal(recibo.captura.anterior,intento.id);
  await s.guardar();
  await ver(p,"Resultado guardado");
  const original=await readFile(s.archivo);
  await s.cerrar();
  const {pagina:b}=await abrir(t,s.archivo,"/");
  await b.locator("[data-paso=guardar]").click();
  for (const nombre of ["Diseño guardado","Acuerdo guardado","Resultado guardado"]) await ver(b,nombre);
  const panel=b.locator(".intento-contrato");
  await panel.locator(".resultado-contrato > summary").first().click();
  await panel.getByRole("button",{name:"Ver intento anterior · "+intento.id.slice(0,8)}).click();
  const abierto=panel.locator(".otros-recibos .resultado-contrato[open]");
  assert.match(await abierto.innerText(),/falló/i);
  assert.equal(await abierto.locator(":scope > summary").evaluate(e=>e===document.activeElement),true);
  assert.deepEqual(await readFile(s.archivo),original);
  await abierto.getByLabel("Mi aceptación").selectOption("rechazada");
  await abierto.getByText("Resultado pendiente de guardar").waitFor();
  await panel.locator(".resultado-contrato").first().getByText("Resultado guardado").waitFor();
  await b.locator("#save").click();
  await abierto.getByText("Resultado guardado").waitFor();
  const copia=JSON.parse(await readFile(s.archivo));
  assert.equal(copia.ejecuciones.find(r=>r.intento===intento.id).aceptacion_humana,"rechazada");
  assert.equal(copia.ejecuciones.find(r=>r.intento===recibo.intento).aceptacion_humana??"pendiente","pendiente");
});

test("C-167 · una respuesta tardía de Guardar sólo reconoce la foto enviada",async t=>{
  const s=await taller(t),p=s.p;
  let confirmar, escrito;
  const espera=new Promise(r=>{confirmar=r;});
  const enDisco=new Promise(r=>{escrito=r;});
  await p.route("**/api/documentos/guardar", async ruta=>{
    const response=await ruta.fetch();
    escrito();
    await espera;
    await ruta.fulfill({response});
  },{times:1});
  try {
    await p.locator("#save").click();
    await enDisco;
    await s.ejecutar();
    await p.locator(".resultado-contrato").first().waitFor();
  } finally { confirmar(); }
  await ver(p,"Acuerdo guardado");
  await ver(p,"Resultado pendiente de guardar");
  assert.ok(!JSON.parse(await readFile(s.archivo)).ejecuciones?.length);
  await s.guardar();
  await ver(p,"Resultado guardado");
  await p.getByLabel("Nombre del paso").fill("Otro título");
  await ver(p,"Diseño pendiente de guardar");
  await ver(p,"Resultado guardado");
});

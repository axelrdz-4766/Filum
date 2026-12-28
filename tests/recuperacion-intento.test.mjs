// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as pausa } from "node:timers/promises";
import { abrir } from "./ayudas.mjs";
import { taller, saludo } from "./entrega-ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";
import { ejemplo } from "./autonomia-ayudas.mjs";

const carpeta = (s,id)=>join(s.repo, ".git", "filum-ejecuciones",id);
const guardarJSON = (ruta, valor)=>writeFile(ruta, JSON.stringify(valor));
const leerJSON = async ruta=>JSON.parse(await readFile(ruta,"utf8"));
async function reabrir(t,s,actividad=false) {
  const r = await abrir(t,s.archivo,"/");
  const p = r.pagina, call=await cliente(r.url);
  p.setDefaultTimeout(9000);
  if (actividad) await p.locator("#actividadEjecucion").getByRole("button", {
    name: "Ver actividad · Ejecución interrumpida · Resultado pendiente de guardar",
    exact: true,
  }).waitFor();
  await p.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(call,"guardar");
  const q = {...s.q,sesion:ctx.sesion};
  const consultar = async (op="consultar_ejecucion")=>JSON.parse(await call(op,q));
  return {...r,p,consultar};
}

test("C-166 · caída real antes de responder, recuperar sin reiniciar ni heredar autonomía", async t=>{
  let soltar;
  const espera = new Promise(resolve=>{soltar=resolve;});
  const s = await ejemplo(t,{antesDeResponder:()=>espera});
  await s.guardar();
  await s.activar("directo");
  const {intento} = await s.arrancar("directo");
  try {
    for(let n=0;n<100&&!s.peticiones.length;n++) await pausa(50);
    assert.equal(s.peticiones.length,1);
    assert.equal((await s.post("estado",s.q)).intento.estado,"codex");
    await s.cerrar();
  } finally { soltar(); }
  const {consultar,p,url} = await reabrir(t,s,true);
  const r = await consultar();
  assert.equal(r.intento.estado,"interrumpido");
  assert.equal(r.intento.id,intento.id);
  assert.equal(r.intento.recuperacion.respuesta,false);
  assert.equal(r.intento.recuperacion.entrega,"ausente");
  assert.equal(r.recibo.criterios[0].estado,"pendiente");
  assert.equal((await (await fetch(url+"/api/agentes")).json()).modo,"controlado");
  await p.getByRole("button",{name:"Recuperar ejecución",exact:true}).click();
  await p.getByText(/Estado recuperado/).first().waitFor();
  assert.equal((await consultar("iniciar_ejecucion")).intento.id,intento.id);
  assert.equal(s.peticiones.length,1);
  assert.match(await readFile(join(s.repo,"saludo.js"),"utf8"),/anterior/);
});

test("C-166 · el recibo ya publicado vence al estado anterior a su escritura", async t=>{
  const s=await taller(t);
  await s.guardar();
  const {recibo}=await s.ejecutar();
  assert.equal(recibo.estado,"comprobado");
  await s.cerrar();
  const dir=carpeta(s,recibo.intento), ruta=join(dir,"intento.json");
  const bytes=await readFile(join(dir,"recibo.json"),"utf8");
  await guardarJSON(ruta,{...await leerJSON(ruta),estado:"verificando"});
  await writeFile(join(s.repo,"saludo.js"),"edición posterior");
  const {consultar}=await reabrir(t,s);
  const final=await consultar();
  assert.equal(final.intento.estado,"comprobado");
  assert.equal(await readFile(join(dir,"recibo.json"),"utf8"),bytes);
  assert.deepEqual((await consultar("iniciar_ejecucion")).recibo,recibo);
  assert.equal(await readFile(join(s.repo,"saludo.js"),"utf8"),"edición posterior");
});

for (const etapa of ["respuesta","sin confirmar","parche_recibido","aplicado","verificando"]) {
  test("C-166 · reabrir tras el último registro durable · "+etapa,async t=>{
    const s=await taller(t);
    await s.guardar();
    const {intento}=JSON.parse(await s.call("iniciar_ejecucion",s.q));
    await s.cerrar();
    const dir=carpeta(s,intento.id), ruta=join(dir,"intento.json");
    const i=await leerJSON(ruta);
    const envio=JSON.stringify({cambios:[saludo]});
    const h=createHash("sha256").update(envio).digest("hex");
    const aplicada=["aplicado","verificando"].includes(etapa);
    if(etapa==="respuesta") {
      i.estado="codex";
      await guardarJSON(join(dir,"respuesta-recibida.json"),h);
    } else {
      await writeFile(join(dir,"primer-envio.json"),envio);
      if(etapa!=="sin confirmar") { i.estado=etapa; i.primer_envio=h; }
    }
    if(aplicada) i.archivos_aplicados=1;
    await guardarJSON(ruta,i);
    const destino=join(s.repo,"saludo.js");
    await writeFile(destino,"edición humana");
    const {consultar}=await reabrir(t,s);
    const a=await consultar();
    assert.equal(a.intento.estado,"interrumpido");
    const {recuperacion:r}=a.intento;
    assert.equal(r.entrega,etapa==="respuesta"?"ausente":etapa==="sin confirmar"?"incierta":"registrada");
    assert.equal(r.respuesta,etapa==="respuesta");
    assert.equal(r.archivos,aplicada?1:0);
    assert.equal(a.recibo.criterios[0].estado,"pendiente");
    assert.deepEqual((await consultar()).recibo,a.recibo);
    assert.equal((await consultar("iniciar_ejecucion")).intento.id,i.id);
    assert.equal(await readFile(destino,"utf8"),"edición humana");
  });
}

test("C-166 · cerrar realmente tras aplicar y antes del resultado deja el criterio pendiente",async t=>{
  const s=await ejemplo(t,{pruebaJS:`
    const fs=require("node:fs");
    fs.appendFileSync("../en-prueba","x");
    setTimeout(()=>{},1450);
  `});
  await s.guardar();
  const {intento}=await s.arrancar("controlado");
  const marca=join(s.repo,"..","en-prueba");
  for(let n=0;n<150;n++) {
    if(await readFile(marca,"utf8").catch(()=>"")) break;
    await pausa(40);
  }
  assert.equal(await readFile(marca,"utf8"),"x");
  assert.match(await readFile(join(s.repo,"saludo.js"),"utf8"),/hola/);
  await s.cerrar();
  const {consultar}=await reabrir(t,s);
  const r=await consultar();
  assert.equal(r.intento.id,intento.id);
  assert.equal(r.intento.recuperacion.archivos,1);
  assert.equal(r.intento.recuperacion.entrega,"registrada");
  assert.ok(r.intento.recuperacion.respuesta);
  assert.equal(r.recibo.criterios[0].estado,"pendiente");
  assert.equal((await consultar("iniciar_ejecucion")).intento.id,intento.id);
  assert.equal(await readFile(marca,"utf8"),"x");
});

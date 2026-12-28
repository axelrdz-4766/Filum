// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { writeFile,readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { guardar, paso, seleccionado, identidad } from "./contratos-ayudas.mjs";

const a={...paso,borrador:"mi idea",motivo:"reabrir"};
const inicial={
  formato:2,id:"libreta",pasos:[a,{...a,id:"dos",x:480}],
  conexiones:[{id:"entra",desde:"guardar",hasta:"dos",etiqueta:"Guardar de nuevo"}],
};
const boton=(p,name)=>p.getByRole("button",{name,exact:true});
const nodo=(p,id)=>p.locator('[data-paso="'+id+'"]');
async function contexto(call,condicion) {
  for(let n=0;n<68;n++) {
    const v=JSON.parse(await call("contexto"));
    if(v.estado!=="entrega en curso" && condicion(v))return v;
    await esperar(90);
  }
  assert.fail("No se recuperó el nivel esperado");
}
async function crear(t) {
  const repo=await proyecto(t), archivo=join(repo,"dibujo.filum");
  await writeFile(archivo,JSON.stringify(inicial));
  const s=await abrir(t,archivo,"/");
  await s.pagina.getByText("Pizarra MCP · dibujo.filum",{exact:true}).waitFor();
  s.pagina.setDefaultTimeout(6000);
  return {...s,p:s.pagina,call:await cliente(s.url),archivo};
}
function propuesta(v,datos){
  return {documento_id:v.documento.id,version:v.version,resumen:"Separar la comprobación",...datos};
}

test("C-169 · dibujo manual, tres interiores compartidos, reabrir y deshacer sin tocar el padre",async t=>{
  const {p,archivo,call,cerrar}=await crear(t);
  await nodo(p,"guardar").click();
  const raiz=await contexto(call,v=>v.seleccion==="guardar");
  await boton(p,"Crear subflujo").click();
  await boton(p,"Acción").click();
  await p.getByLabel("Lienzo de dibujo").click({position:{x:190,y:238}});
  await p.getByLabel("Nombre del paso").fill("Comprobar el archivo");
  const uno=await contexto(call,v=>v.documento.pasos[0]?.nombre==="Comprobar el archivo");
  await assert.rejects(call("proponer",propuesta(raiz,{subflujo_de:"dos"})));
  assert.equal(uno.sesion,raiz.sesion);
  const primero=uno.accion.subflujo.id;
  assert.equal(uno.origen.nivel,"manual:"+primero);
  await call("proponer",propuesta(uno,{subflujo_de:uno.seleccion}));
  const dos=await contexto(call,v=>v.accion?.subflujo?.padre===primero);
  assert.deepEqual(dos.documento.pasos,[]);
  assert.equal(dos.documento.subflujos,undefined);
  await call("proponer",propuesta(dos,{pasos:[a]}));
  await nodo(p,"guardar").click();
  const interior=await seleccionado(call,"guardar");
  assert.equal(interior.origen.nivel,"manual:"+dos.accion.subflujo.id);
  await call("proponer_contrato",{...identidad(interior),operacion:"interior",contenido:{
    cambio:"Comprobar que se puede abrir",conservar:"El archivo",criterios:["El archivo abre."],
    fase:"Guardar",etapa:"Verificación",preguntas:[]
  }});
  await p.getByText("Comprobar que se puede abrir",{exact:true}).first().waitFor();
  const ahora=await contexto(call,v=>v.documento.contratos?.length===1);
  await call("proponer",propuesta(ahora,{subflujo_de:"guardar"}));
  const tres=await contexto(call,v=>v.accion?.subflujo?.padre===dos.accion.subflujo.id);
  await call("proponer",propuesta(tres,{pasos:[{...a,nombre:"Finalizar"}]}));
  await nodo(p,"guardar").waitFor();
  await guardar(p);
  const guardado=JSON.parse(await readFile(archivo));
  assert.equal(guardado.subflujos.length,3);
  assert.equal(guardado.formato,10);
  assert.equal(guardado.contratos[0].revisiones[0].origenes[0].nivel,interior.origen.nivel);
  assert.deepEqual(guardado.pasos,inicial.pasos);
  assert.deepEqual(guardado.conexiones,inicial.conexiones);
  await cerrar();
  const b=await abrir(t,archivo,"/"),q=b.pagina;
  q.setDefaultTimeout(6000);
  await nodo(q,"dos").click();
  await boton(q,"Crear subflujo").waitFor();
  await nodo(q,"guardar").dblclick();
  await boton(q,"Comprobar el archivo").click();
  await boton(q,"Abrir subflujo").click();
  await nodo(q,"guardar").click();
  await boton(q,"Abrir subflujo").click();
  await boton(q,"Finalizar").waitFor();
  await q.getByRole("button",{name:/Deshacer último cambio de/}).click();
  await boton(q,"Deshacer creación del subflujo").click();
  await nodo(q,"guardar").waitFor();
  await guardar(q);
  const fin=JSON.parse(await readFile(archivo));
  assert.deepEqual(fin.subflujos,guardado.subflujos.slice(0,2));
  assert.deepEqual(fin.contratos,guardado.contratos);
  assert.deepEqual(fin.pasos,inicial.pasos);
  assert.deepEqual(fin.conexiones,inicial.conexiones);
});

test("C-169 · MCP navega sin duplicar y evita dejar interiores sin dueño",async t=>{
  const {p,archivo,call}=await crear(t);
  const raiz=await contexto(call,v=>v.documento.id==="libreta");
  await assert.rejects(call("proponer",propuesta(raiz,{subflujo_de:"entra"})));
  await assert.rejects(call("proponer",propuesta(raiz,{subflujo_de:"guardar",pasos:[a]})));
  await call("proponer",propuesta(raiz,{subflujo_de:"dos"}));
  const hijo=await contexto(call,v=>v.accion?.subflujo?.paso==="dos");
  await call("proponer",propuesta(hijo,{volver_al_padre:true}));
  const padre=await contexto(call,v=>v.seleccion==="dos"&&v.documento.pasos.length===2);
  await assert.rejects(call("proponer",propuesta(padre,{eliminar:["dos"]})));
  await p.keyboard.press("Backspace");
  await nodo(p,"dos").waitFor();
  const siguiente=await contexto(call,v=>v.documento.pasos.length===2);
  await call("proponer",propuesta(siguiente,{subflujo_de:"dos"}));
  await contexto(call,v=>v.accion?.subflujo?.id===hijo.accion.subflujo.id);
  await guardar(p);
  const d=JSON.parse(await readFile(archivo));
  assert.equal(d.subflujos.length,1);
  assert.deepEqual(d.conexiones,inicial.conexiones);
});

test("C-169 · Deshacer en la raíz mantiene una acción usada como origen de otro dibujo",async t=>{
  const {p,archivo,call}=await crear(t);
  const raiz=await contexto(call,v=>v.documento.id==="libreta");
  await call("proponer",propuesta(raiz,{pasos:[{...a,id:"padre",y:370},{...a,id:"solo",x:490,y:370}]}));
  await nodo(p,"padre").click();
  await boton(p,"Crear subflujo").click();
  await boton(p,"Decisión").click();
  await p.getByLabel("Lienzo de dibujo").click({position:{x:155,y:250}});
  await p.getByLabel("Nombre del paso").fill("¿Tiene dueño?");
  await boton(p,"Volver al nivel anterior").click();
  await p.getByRole("button",{name:/Deshacer último cambio de/}).click();
  await guardar(p);
  const d=JSON.parse(await readFile(archivo));
  assert.deepEqual(d.pasos.map(a=>a.id),["guardar","dos","padre"]);
  assert.equal(d.subflujos[0].dibujo.pasos[0].nombre,"¿Tiene dueño?");
  assert.deepEqual(d.conexiones,inicial.conexiones);
  await nodo(p,"padre").click();
  await boton(p,"Abrir subflujo").click();
  p.once("dialog",d=>d.dismiss());
  await boton(p,"Deshacer creación del subflujo").click();
  await boton(p,"¿Tiene dueño?").waitFor();
});

test("C-169 · dos pasos con el mismo ID recuperan borradores distintos según el nivel",async t=>{
  const {p,call}=await crear(t);
  await nodo(p,"guardar").click();
  await boton(p,"Crear subflujo").click();
  const hijo=await contexto(call,v=>!!v.accion?.subflujo);
  await call("proponer",propuesta(hijo,{pasos:[{...a,borrador:"Idea interior",fuente:"inexistente.js"}]}));
  await nodo(p,"guardar").click();
  await boton(p,"Proponer cambio").click();
  await boton(p,"Usar el borrador del paso").click();
  assert.equal(await p.getByLabel("Qué cambia").inputValue(),"Idea interior");
  await contexto(call,v=>v.seleccion==="guardar" && v.origen?.nivel.startsWith("manual:"));
  await assert.rejects(call("contexto",{alcance:"cambio",peticion:"Reparar el error"}),/No encuentro la referencia/);
  await boton(p,"Cancelar").click();
  await boton(p,"Volver al nivel anterior").click();
  await boton(p,"Proponer cambio").click();
  await boton(p,"Usar el borrador del paso").click();
  assert.equal(await p.getByLabel("Qué cambia").inputValue(),"mi idea");
});

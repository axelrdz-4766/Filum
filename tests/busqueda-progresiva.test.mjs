import test from "node:test";
import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {abrir,proyecto} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";

const fuente={ruta:"main.ts",simbolo:"convertir",linea:1,rol:"responsable",huella:"a".repeat(64)};
const paso=(id,nombre,tipo)=>({id,nombre,tipo,fuentes:[fuente],actor:"Conversor"});
const flecha=(id,etiqueta,hasta)=>({id,desde:"comprobar",hasta,etiqueta,tipo:"secuencia",fuentes:[fuente]});
export const muestra={id:"test",formato:4,pasos:[],conexiones:[],mapa:{
  version:"version-de-fuentes",raices:["leer"],acciones:{leer:{id:"leer",nombre:"Convertir",
  subacciones:[],fuentes:[fuente],flujo:{inicio:"comprobar",
    pasos:[{...paso("comprobar","¿Qué tipo de contenido es?","decision"),regla:"node.type === Comment"},
    paso("ignorar","Omitir contenido","resultado"),paso("convertir","Procesar texto","resultado")],
    relaciones:[flecha("oculto","Comentario HTML","ignorar"),flecha("texto","Contenido visible","convertir")]}}}}};
test("El MCP encuentra una condición de flecha sin mover la vista y sólo ilumina al solicitarlo",async t=>{
  const repo=await proyecto(t), archivo=join(repo,"test.filum");
  await writeFile(archivo,JSON.stringify(muestra));
  const {pagina:p,url}=await abrir(t,archivo,"/");
  await p.getByText(/Pizarra MCP/).waitFor();
  const m=await cliente(url);
  const call=async(op,q)=>JSON.parse(await m(op,q));
  const contexto=()=>call("contexto",{alcance:"orientacion"});
  const v=await contexto();
  assert.equal(v.documento_id,"test");assert.ok(!v.documento?.pasos);
  const ids={documento_id:v.documento_id, version:v.version};
  const r=await call("buscar_en_mapa",{...ids,consulta:"comentarios",compacto:true});
  assert.equal(r.resultados[0].relacion_id,"oculto");
  assert.equal(r.resultados[0].consecuencia,"Omitir contenido");
  assert.equal(r.resultados[0].fuentes[0].huella,fuente.huella);
  assert.equal(r.resultados[0].desde,"comprobar");
  assert.equal(r.resultados[0].hasta,"ignorar");
  const detalle=await call("detalle_mapa",{...ids,accion_id:"leer",elemento_id:"oculto"});
  assert.equal(detalle.detalle.fuentes[0].simbolo,"convertir");
  assert.equal((await contexto()).version,v.version);
  const publicaciones=[];
  p.on("request",req=>{if(req.url().endsWith("/api/sesion"))publicaciones.push(req.postDataJSON().vista);});
  await call("mostrar_flujo",{...ids,consulta:"Comentario HTML"});
  await p.locator('[data-conexion="mapa:relacion:oculto"].resaltado').waitFor();
  await p.waitForTimeout(240);
  assert.deepEqual((await contexto()).resaltado.relaciones,["oculto"]);
  await assert.rejects(call("detalle_mapa",{...ids,accion_id:"leer",elemento_id:"oculto"}));
  assert.ok(publicaciones.some(v=>v.indice_version && !v.indice));
  const buscador=p.getByRole("searchbox");
  await buscador.fill("Contenido visible");
  await buscador.press("Enter");
  await p.locator('[data-conexion="mapa:relacion:texto"].resaltado').waitFor();
});

test("Páginas y tramos entre acciones requieren el enlace real y la misma versión",async t=>{
  const repo=await proyecto(t), archivo=join(repo,"ruta.filum");
  const doc=structuredClone(muestra);
  const f=doc.mapa.acciones.leer;
  f.flujo.pasos[2].accion="emitir";
  doc.mapa.acciones.emitir={id:"emitir",nombre:"Exportar",fuentes:[fuente],flujo:{
    inicio:"inicio",pasos:[paso("inicio","Leer texto","accion"),paso("fin","Mostrar salida","resultado")],
    relaciones:[{...flecha("listo","Conversión preparada","fin"),desde:"inicio"}]}};
  for(let i=0;i<7;i++) doc.mapa.acciones["a"+i]={id:"a"+i,nombre:"Opción común",fuentes:[fuente]};
  await writeFile(archivo,JSON.stringify(doc));
  const {pagina:p,url}=await abrir(t,archivo,"/");
  await p.getByText(/Pizarra MCP/).waitFor();
  const m=await cliente(url), ctx=async()=>JSON.parse(await m("contexto",{alcance:"orientacion"}));
  const {documento_id}=await ctx();
  let {version}=await ctx();
  const q={documento_id,version,consulta:"Opción común",compacto:true};
  const uno=JSON.parse(await m("buscar_en_mapa",q));
  assert.equal(uno.resultados.length,5);
  assert.equal(uno.destino,null);
  const dos=JSON.parse(await m("buscar_en_mapa",{...q,desde:uno.siguiente}));
  assert.equal(dos.resultados.length,2);
  assert.equal(dos.siguiente,null);
  const ruta=relacion=>m("mostrar_flujo",{documento_id,version,consulta:"Exportar",
    tramos:[{accion_id:"leer",relaciones:[relacion]},{accion_id:"emitir",relaciones:["listo"]}]});
  await assert.rejects(ruta("oculto"));
  await assert.rejects(m("mostrar_flujo",{documento_id,version,consulta:"Exportar",
    tramos:[{accion_id:"leer",relaciones:["texto"]},{accion_id:"emitir",relaciones:[]}]}),
    /Cada tramo necesita una relación/);
  assert.equal((await ctx()).version,version);
  const salto={documento_id,version,consulta:"Procesar texto",accion_id:"leer",paso_id:"convertir"};
  const ficha=JSON.parse(await m("buscar_en_mapa",{...salto,compacto:true})).resultados[0];
  assert.equal(ficha.abre_accion,"emitir");
  assert.equal(ficha.entradas[0],"texto");
  const detalle=JSON.parse(await m("detalle_mapa",{documento_id,version,accion_id:"leer",elemento_id:"convertir"}));
  assert.equal(detalle.detalle.abre_accion,"emitir");
  await assert.rejects(m("mostrar_flujo",{...salto,relaciones:["oculto"]}));
  assert.equal((await ctx()).version,version);
  const local=JSON.parse(await m("mostrar_flujo",{...salto,relaciones:["texto"]}));
  assert.equal(local.accion_id,"leer");
  assert.equal(local.paso_id,"convertir");
  assert.equal(local.origen_id,undefined);
  await p.locator('[data-conexion="mapa:relacion:texto"].resaltado').waitFor();
  await p.waitForTimeout(300);
  const compartida=await ctx();
  assert.equal(compartida.nivel.id,"leer");
  assert.deepEqual(compartida.resaltado.relaciones,["texto"]);
  version=compartida.version;
  await ruta("texto");
  await p.locator('[data-conexion="mapa:relacion:listo"].resaltado').waitFor();
  await p.waitForTimeout(200);
  assert.equal((await ctx()).resaltado.tramos.length,2);
});

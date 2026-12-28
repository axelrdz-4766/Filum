import assert from "node:assert/strict";
import test from "node:test";
import {proyecto,abrir} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";

test("El índice de una sesión sirve búsquedas sucesivas y se invalida por versión",async t=>{
  const repo=await proyecto(t);
  const {url}=await abrir(t,repo,"/");
  const post=(op,p)=>fetch(url+"/api/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(p)});
  const id="d",sesion="s",indice_version="i1";
  const vista={sesion,version:"v1",nombre:"d.filum",rama:"main",documento:{id,formato:7,pasos:[],conexiones:[]},indice_version};
  const indice=Array.from({length:1000},(_,i)=>({id:"a"+i,nombre:"Acción "+i,
    alias:["Producto "+i],pasos:[{id:"p"+i,nombre:"Calcular total "+i,regla:"cantidad * precio"}]}));
  assert.equal((await post("sesion",{activar:true,vista:{...vista,indice}})).status,200);
  const buscar=()=>post("mapa/buscar",{consulta:"Acción 999",sesion,indice_version});
  const tiempos=[];
  const m=await cliente(url);
  for(let i=0;i<25;i++){
    const ini=performance.now();
    const r=await (await buscar()).json();
    tiempos.push(performance.now()-ini);
    assert.equal(r.destino.accion_id,"a999");
  }
  t.diagnostic("1000 acciones, 25 consultas locales, p95 "+tiempos.sort((a,b)=>a-b)[23].toFixed(1)+" ms");
  assert.equal((await post("sesion",{activar:false,vista:{...vista,version:"v2"}})).status,200);
  const q={consulta:"Producto 999",documento_id:id,version:"v2",compacto:true};
  assert.equal(JSON.parse(await m("buscar_en_mapa",q)).destino.accion_id,"a999");
  assert.equal((await post("sesion",{activar:false,vista:{...vista,indice_version:"i2"}})).status,409);
  assert.equal((await post("sesion",{activar:false,vista:{...vista,indice_version:"i2",indice:indice.slice(0,1)}})).status,200);
  assert.equal((await buscar()).status,409);
});

test("Sesiones · una selección puede recuperar su ficha anterior sólo sobre el mismo índice",async t=>{
  const {url}=await abrir(t,await proyecto(t),"/");
  const enviar=async vista=>fetch(url+"/api/sesion",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({activar:!!vista.indice,reutilizar_ficha:!vista.indice,vista})});
  const vista={sesion:"s",nombre:"uno.filum",rama:"main",version:"a",indice_version:"primera",
    documento:{id:"d",formato:7,pasos:[],conexiones:[]},accion:{id:"elegir"}};
  const ficha={id:"elegir",nombre:"Elegir un dibujo",fuentes:[]};
  assert.equal((await enviar({...vista,ficha,indice:[ficha]})).status,200);
  assert.equal((await enviar({...vista,version:"b",accion:{id:"editar"}})).status,409);
  assert.equal((await enviar({...vista,version:"b",indice_version:"otra"})).status,409);
  assert.equal((await enviar({...vista,version:"b"})).status,200);
  assert.equal((await enviar({...vista,version:"c"})).status,200);
});

test("Selección humana · un segundo paso comparte sólo la referencia y conserva el detalle técnico",async t=>{
  const {conMapa,seleccionado}=await import("./contratos-ayudas.mjs");
  const {p,call,mostrar}=await conMapa(t);
  const accion="consultar-dibujo-compartido";
  await mostrar(accion,"vigencia-sesion","¿Hay una sesión compartida vigente?");
  const pasos=[];
  p.on("request",r=>{if(r.url().endsWith("/api/sesion"))pasos.push(r.postDataJSON())});
  await p.locator('[data-paso="comprobar-rama"]').press("Enter");
  const q=await seleccionado(call,"comprobar-rama");
  const ref=pasos.find(p=>p.vista.version===q.version);
  assert.ok(ref.reutilizar_ficha && !ref.vista.ficha && !ref.vista.indice);
  const detalle=JSON.parse(await call("detalle_mapa",{documento_id:q.documento_id,version:q.version,elemento_id:"comprobar-rama"}));
  assert.equal(detalle.ficha.id,accion);
  assert.equal(detalle.detalle.id,"comprobar-rama");
});

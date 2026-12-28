// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import {strict as assert} from "node:assert";
import {writeFile,readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {proyecto,abrir} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";

test("El primer interior está reservado mientras el usuario abre el último",async t=>{
  const repo=await proyecto(t);
  await writeFile(join(repo,"dato.ts"),"export const dato=1;\n");
  const bin=await mkdtemp(join(tmpdir(),"filum-cola-"));
  t.after(()=>rm(bin,{recursive:true,force:true}));
  const archivo=join(repo,"uno.filum");
  const base=JSON.stringify({id:"test",formato:4,pasos:[],conexiones:[]});
  await writeFile(archivo,base);
  await writeFile(join(bin,"codex"),`#!/usr/bin/env node
const fs=require("node:fs");
const dir=__dirname;
const q=fs.readFileSync(0,"utf8").split("\\n").filter(l=>l.startsWith("{")).map(l=>{try{return JSON.parse(l)}catch{}}).find(j=>j?.lote_id);
const id=q.accion_pendiente;
const ids=["a","b","c","d"];
const ficha=i=>({id:i,nombre:"Leer valor "+i,entrada:"Archivo",resultado:"Valor",decisiones:[],subacciones:[],fuentes:[{ruta:"dato.ts",simbolo:"dato",linea:1,rol:"responsable"}],certeza:"observado"});
const respuesta=id ? {acciones:{[id]:{profundidad:{tipo:"lineal",actor:"Lector"}}},cobertura:{}} :
  {acciones:Object.fromEntries(ids.map(i=>[i,ficha(i)])),raices:ids,cobertura:{"dato.ts":"Define el valor"},responsabilidades:[{id:"g",nombre:"Lecturas",proposito:"Mostrar valores",acciones:ids}]};
fs.appendFileSync(dir+"/orden",JSON.stringify({id,lote:q.lote_id})+"\\n");
let intentos=0;
function enviar(){
 if(id==="a"&&!fs.existsSync(dir+"/continuar")&&intentos++<300)return setTimeout(enviar,100);
 fs.writeFileSync(process.argv[process.argv.indexOf("-o")+1],JSON.stringify(respuesta));
}
enviar();
`,{mode:0o700});
  const anterior=process.env.PATH;
  process.env.PATH=bin+":"+anterior;
  const {pagina:p,url}=await abrir(t,archivo,"/").finally(()=>process.env.PATH=anterior);
  const call=await cliente(url);
  await p.locator("#mapear").click();
  await p.locator("[data-responsabilidad]").click();
  await p.getByRole("button",{name:"Explorar responsabilidad"}).click();
  await p.locator('[data-paso="d"]').click();
  const solicitud=p.waitForResponse(r=>r.url().endsWith("/prioridad"));
  await p.getByRole("button",{name:"Abrir ficha",exact:true}).click();
  const r=await solicitud;
  assert.equal(r.status(),200);
  const turno=await r.json();
  assert.equal(turno.en_revision,"a");
  assert.equal(turno.solicitada,"d");
  const carga=r.request().postDataJSON();
  const consultar=(datos,sesion)=>fetch(url+"/api/mapa/prioridad",{method:"POST",headers:{"X-Filum-Sesion":sesion,"Content-Type":"application/json"},body:JSON.stringify({...carga,...datos})});
  for (const invalida of [{rama:"otra"},{archivo:"otro.filum"},{documento_id:"otro"},{accion_id:"b"},{version_fuentes:"otra"}])
    assert.ok(!(await consultar(invalida,r.request().headers()["x-filum-sesion"])).ok);
  assert.ok(!(await consultar({},"otra")).ok);
  const estado=JSON.parse(await call("mapear_repo"));
  assert.equal(estado.cola.solicitada,"d");
  await writeFile(join(bin,"continuar"),"");
  await p.waitForFunction(()=>!document.querySelector("#mapear").disabled);
  assert.deepEqual((await readFile(join(bin,"orden"),"utf8")).trim().split("\n").map(r=>JSON.parse(r).id),[null,"a","d","b","c"]);
  assert.equal(await readFile(archivo,"utf8"),base);
});

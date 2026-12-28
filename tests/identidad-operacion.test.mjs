// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {readFile,writeFile} from "node:fs/promises";
import {abrir,proyecto,carpetaTemporal} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";
import {paso,identidad,seleccionado,guardar} from "./contratos-ayudas.mjs";

async function abrirCaso(t,archivo,entorno={}){
 const {pagina:p,url}=await abrir(t,archivo,"/",{},entorno),call=await cliente(url);
 p.setDefaultTimeout(9000);
 await p.locator("[data-paso=guardar]").click();
 const v=await seleccionado(call,"guardar");
 return {p,url,call,q:{...identidad(v),operacion:"aviso",contenido:{cambio:"Confirmar al guardar",criterios:["Una vez"]}}};
}

test("C-162 · un acuse perdido se recupera sin confundir cambios de contenido ni de origen",async t=>{
 const repo=await proyecto(t),archivo=join(repo,"notas.filum");
 await writeFile(archivo,JSON.stringify({id:"notas",formato:7,pasos:[paso,{...paso,id:"otro",x:420}],conexiones:[]}));
 const {p,call,q}=await abrirCaso(t,archivo);
 const pausa=Promise.withResolvers();
 await p.route("**/api/propuesta?*",async ruta=>{await pausa.promise;await ruta.continue()});
 t.after(()=>pausa.resolve());
 // Se pierde aquí la respuesta. El documento todavía no ha leído la entrega.
 await call("proponer_contrato",q);
 const igual={...q,contenido:{criterios:["Una vez"],cambio:q.contenido.cambio,preguntas:[]}};
 assert.equal(JSON.parse(await call("proponer_contrato",igual)).estado,"en_entrega");
 await assert.rejects(call("proponer_contrato",{...q,contenido:{...q.contenido,cambio:"Otra cosa"}}),/operación.*distint/);
 pausa.resolve();
 await p.getByRole("heading",{name:q.contenido.cambio}).waitFor();
 assert.equal(JSON.parse(await call("proponer_contrato",igual)).estado,"incorporado");
 await assert.rejects(call("proponer_contrato",{...q,contenido:{...q.contenido,solo_comprobar:true}}),/operación.*distint/);
 await p.locator("[data-paso=otro]").click();
 const otro=await seleccionado(call,"otro");
 await assert.rejects(call("proponer_contrato",{...q,...identidad(otro)}),/operación.*distint/);
 await guardar(p);
 const documento=JSON.parse(await readFile(archivo));
 assert.equal(documento.contratos.length,1);
 assert.equal(documento.contratos[0].revisiones.length,1);
 const copia=await abrirCaso(t,archivo);
 const vuelta=JSON.parse(await copia.call("proponer_contrato",copia.q));
 assert.equal(vuelta.estado,"incorporado");
 assert.equal(vuelta.revision,1);
 await assert.rejects(copia.call("proponer_contrato",{...copia.q,vincular:true}),/operación.*distint/);
 delete documento.contratos[0].huellas_operaciones;
 const antiguo=join(repo,"previa.filum");
 await writeFile(antiguo,JSON.stringify(documento));
 const legado=await abrirCaso(t,antiguo);
 await assert.rejects(legado.call("proponer_contrato",legado.q),/sin huella/);
});

test("C-162 · una preparación simultánea no vuelve a consultar al perfil",async t=>{
 const repo=await proyecto(t),archivo=join(repo,"notas.filum"),bin=await carpetaTemporal(t,"perfil-");
 await writeFile(archivo,JSON.stringify({id:"notas",formato:7,pasos:[paso],conexiones:[]}));
 await writeFile(join(bin,"codex"),`#!/usr/bin/env node
 const fs=require("node:fs"),arg=k=>process.argv[process.argv.indexOf(k)+1];
 fs.readFileSync(0);
 fs.appendFileSync(__dirname+"/uso","1");
 setTimeout(()=>fs.writeFileSync(arg("-o"),JSON.stringify({fase:"Aviso",etapa:"Confirmación",conservar:"Lugar elegido",preguntas:[],criterios:[{texto:"Una vez",procedimiento:[],entradas:[],salida_id:""}],impacto:[]})),850);`,{mode:0o700});
 const {p,url,q}=await abrirCaso(t,archivo,{PATH:bin+":"+process.env.PATH});
 const pedir=data=>p.request.post(url+"/api/contratos/preparar",{data});
 const a=pedir(q);
 for(let i=0;i<100 && !await readFile(join(bin,"uso"),"utf8").catch(()=>"");i++)
   await p.waitForTimeout(25);
 assert.equal(await readFile(join(bin,"uso"),"utf8"),"1");
 const otra=await pedir({...q,contenido:{...q.contenido,cambio:"No mostrar nada"}});
 assert.equal(otra.status(),409);
 const b=await pedir(q);
 assert.equal((await b.json()).estado,"en_preparacion");
 assert.ok((await a).ok());
 await p.getByRole("heading",{name:q.contenido.cambio}).waitFor();
 assert.equal((await (await pedir(q)).json()).estado,"incorporado");
 assert.equal(await readFile(join(bin,"uso"),"utf8"),"1");
});

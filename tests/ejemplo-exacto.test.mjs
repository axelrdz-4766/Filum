// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as espera} from "node:timers/promises";
import {abrir,carpetaTemporal,proyecto} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";
import {identidad,paso,seleccionado} from "./contratos-ayudas.mjs";

const ruta="recepcion.cjs", accion="Recibir 10 ventanas, apartar 2 dañadas y conservar el formulario si son 11";
const ahora="09:25";
function criterio(danadas) {
 const datos={total:10,danadas,persona:"Ana",hora:ahora};
 const salida=danadas>10 ? {error:true,formulario:datos} :
 {registros:[{recibidas:10,apartadas:2,disponibles:8,persona:"Ana",hora:ahora}]};
 const ejemplo={entrada:JSON.stringify(datos),unidad:"ventanas",resultado:JSON.stringify(salida)};
 return {texto:danadas>10?"Conservar la entrada inválida":"Ocho disponibles en un solo registro",
   procedimiento:["filum:ejemplo",ruta],entradas:[],salida_id:"",
   escenario:{solicitado:ejemplo,probado:ejemplo,evidencia:"Respuesta del programa",caso:"Recepción de "+danadas+" dañadas"}};
}
const programa=`const datos=JSON.parse(require("node:fs").readFileSync(0,"utf8"));
const {total,danadas,persona,hora}=datos;
const n=0;
console.log(JSON.stringify(danadas>total?{error:true,formulario:datos}:{registros:[{recibidas:total,apartadas:n,disponibles:total-n,persona,hora}]}));`;

test("C-160 · revisión independiente del ejemplo, parche y mutación sólo en piezas",async t=>{
 const padre=await carpetaTemporal(t,"filum-guia-"),repo=await proyecto(t);
 const archivo=join(repo,"idea.filum");
 await writeFile(archivo,JSON.stringify({id:"revision",formato:7,pasos:[paso],conexiones:[]}));
 await writeFile(join(repo,ruta),programa);
 const propuesta={fase:"Compras",etapa:"Registro",conservar:"El resto de materiales",preguntas:[],
    criterios:[criterio(2),criterio(11)],impacto:[{ruta,uso:"modificar",razon:"Registrar la recepción"}]};
 const parche={cambios:[{ruta,antes:"const n=0;",despues:"const n=danadas;"}],pregunta:null};
 // Sólo el perfil está simulado. Rust contrasta el stdout real de cada ejecución.
 await writeFile(join(padre,"codex"),`#!/usr/bin/env node
 const fs=require("node:fs"),arg=k=>process.argv[process.argv.indexOf(k)+1];
 const preparar=JSON.parse(fs.readFileSync(arg("--output-schema"))).properties.criterios;
 const prompt=fs.readFileSync(0,"utf8");
 fs.writeFileSync(__dirname+(preparar?"/preparar":"/ejecutar"),prompt);
 fs.writeFileSync(arg("-o"),JSON.stringify(preparar?${JSON.stringify(propuesta)}:${JSON.stringify(parche)}));`,{mode:0o700});
 const {pagina:p,url}=await abrir(t,archivo,"/",{}, {PATH:padre+":"+process.env.PATH});
 p.setDefaultTimeout(8500);
 const call=await cliente(url),boton=name=>p.getByRole("button",{name,exact:true});
 await p.locator("[data-paso=guardar]").click();
 await boton("Proponer cambio").click();
 await p.getByLabel("Qué cambia").fill(accion);
 await boton("Preparar cambio").click();
 await boton("Revisar para aprobar").click();
 assert.match(await readFile(join(padre,"preparar"),"utf8"),/filum:ejemplo/);
 const v=await seleccionado(call,"guardar");
 const q={sesion:v.sesion,documento_id:v.documento_id,contrato_id:v.contratos[0].id,revision:1,rama:"main"};
 const lectura=JSON.parse(await call("revisar_contrato",{...q,...identidad(v)}));
 const salto=await p.request.post(url+"/api/contratos/aprobar",{data:{...q,...identidad(v),sha256:lectura.sha256}});
 assert.equal(salto.status(),400);
 assert.match(await salto.text(),/ejemplo/);
 await assert.rejects(readFile(join(padre,"ejecutar")));
 assert.equal(await boton("Aprobar y ejecutar").count(),0);
 await boton("Confirmar ejemplos").waitFor();
 const valores=await p.locator(".ejemplo-criterio pre").allTextContents();
 assert.equal(JSON.parse(valores[1]).registros[0].disponibles,8);
 await boton("Confirmar ejemplos").click();
 const inicio=p.waitForResponse("**/api/ejecuciones/iniciar");
 await boton("Aprobar y ejecutar").click();
 assert.equal((await inicio).status(),200);
 let fin;
 for(let i=0;i<100;i++){
   await espera(90);
   try { fin=JSON.parse(await call("consultar_ejecucion",q)); }
   catch(e) {if(/entrega en curso/.test(String(e)))continue; throw e;}
   if(fin.recibo)break;
 }
 assert.ok(fin?.intento,JSON.stringify(fin?.destino));
 assert.equal(fin.intento.sello,lectura.sha256);
 if(!process.env.FILUM_EXIGIR_AISLAMIENTO && fin.recibo?.estado==="pruebas_pendientes"){
   assert.ok(fin.recibo.criterios.every(k=>k.cobertura==="pendiente" && /aisla/i.test(k.detalle)));
   return;
 }
 assert.equal(fin.recibo?.estado,"comprobado",JSON.stringify(fin.recibo?.criterios));
 assert.deepEqual(fin.recibo.criterios.map(k=>k.cobertura),["directa","directa"]);
 const adulterar=await p.request.post(url+"/api/ejecuciones/procedimientos",{data:{...q,procedimientos:{K1:["node","--version"]}}});
 assert.equal(adulterar.status(),400);
 const segundo=JSON.parse(await call("iniciar_ejecucion",{...q,reintentar:fin.intento.id}));
 await call("entregar_parche",{...q,intento:segundo.intento.id,cambios:[{ruta,antes:"const n=danadas;",despues:"const n=0;"}]});
 const {recibo}=JSON.parse(await call("consultar_ejecucion",q));
 assert.deepEqual(recibo.criterios.map(k=>k.estado),["falló","pasó"]);
 assert.equal(recibo.sello,lectura.sha256);
 t.diagnostic("Esperado 8/2 y formulario conservado. Variante 10/0 detectada. Misma expectativa y mismo sello.");
});

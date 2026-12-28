// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {taller,prueba} from "./entrega-ayudas.mjs";
import {abrir} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";
import {seleccionado,identidad} from "./contratos-ayudas.mjs";

const piezas={entrada:"10 ventanas, 2 dañadas",unidad:"pieza",resultado:"8 disponibles, 2 apartadas"};
const peso={...piezas,unidad:"kg"};
const escenario=(probado,caso)=>({solicitado:piezas,probado,caso,evidencia:"Registro de recepción"});
const criterios=["Quedan 8 ventanas disponibles","Se apartan 2 ventanas","El registro conserva la hora","Hay un solo registro"];
const escenarios={K1:escenario(peso,"pesaje"),K2:escenario(piezas,"apartadas"),K3:escenario(null,""),K4:escenario(piezas,"otro caso")};
const contenido={cambio:"Registrar las ventanas recibidas y las dañadas",criterios,escenarios,procedimientos:{K1:prueba,K2:prueba,K4:prueba}};
test("C-159 · un proceso verde de kilos no demuestra la cuenta por piezas ni otra hora",async t=>{
 const {ejecutar,guardar,archivo,p,call,q}=await taller(t,{
   contenido,procedimientos:{K1:prueba,K2:prueba,K4:["node","--test","prueba.cjs"]},
   pruebaJS:`const test=require('node:test'), assert=require('node:assert/strict');test("pesaje",()=>assert.equal(10-2,8));test("apartadas",()=>assert.equal([1,2].length,2))`
 });
 const revision=JSON.parse(await call("revisar_contrato",{...identidad(await seleccionado(call,"guardar")),contrato_id:q.contrato_id,revision:1}));
 assert.deepEqual(revision.cobertura,{K1:"parcial",K2:"directa",K3:"pendiente",K4:"directa"});
 const {recibo:r}=await ejecutar();
 assert.equal(r.criterios[0].estado,"pendiente");
 assert.equal(r.criterios[0].estado_procedimiento,"pasó");
 assert.deepEqual(r.criterios.map(k=>k.cobertura),["parcial","directa","pendiente","pendiente"]);
 assert.equal(r.criterios[1].estado,"pasó");
 await p.locator(".resultado-contrato summary").first().click();
 await p.getByText("Cobertura parcial",{exact:true}).first().waitFor();
 await guardar();
 const original=JSON.parse(await readFile(archivo));
 assert.deepEqual(original.contratos[0].revisiones[0].contenido.escenarios,escenarios);
 const copia=await abrir(t,archivo,"/");
 await copia.pagina.locator("[data-paso=guardar]").click();
 const ctx=await seleccionado(await cliente(copia.url),"guardar");
 assert.equal(ctx.ejecuciones[0].criterios[0].cobertura,"parcial");
 assert.deepEqual(ctx.contratos[0].revisiones[0].contenido.escenarios,escenarios);
});

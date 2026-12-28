// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { taller, prueba } from "./entrega-ayudas.mjs";

const crear = ruta => ({ruta,uso:"crear",razon:"Primera versión"});
test("C-158 · el permiso de crear no sustituye archivos ni se extiende a otras rutas",async t=>{
  const {call,repo,q}=await taller(t,{contenido:{impacto:[crear("cantidad.js")]},procedimientos:null});
  const primero=JSON.parse(await call("iniciar_ejecucion",q));
  const cambio={ruta:"cantidad.js",antes:null,despues:"module.exports=8;"};
  const rechazo=JSON.parse(await call("entregar_parche",{...q,intento:primero.intento.id,cambios:[cambio,{...cambio,ruta:"otro.js"}]}));
  assert.equal(rechazo.estado,"fallo");
  await assert.rejects(access(join(repo,"cantidad.js")));
  const segundo=JSON.parse(await call("iniciar_ejecucion",{...q,reintentar:primero.intento.id}));
  await call("entregar_parche",{...q,intento:segundo.intento.id,cambios:[cambio]});
  assert.equal(await readFile(join(repo,"cantidad.js"),"utf8"),cambio.despues);
  await assert.rejects(call("iniciar_ejecucion",{...q,reintentar:segundo.intento.id}),/cantidad.js/);
});

test("C-158 · verificar una implementación existente no solicita ni admite parche",async t=>{
  const {call,q,repo,post}=await taller(t,{
    procedimientos:null,contenido:{solo_comprobar:true,procedimientos:{K1:prueba},impacto:[
      {ruta:"prueba.cjs",uso:"comprobar",razon:"Ejemplo"},
      {ruta:"saludo.js",uso:"consultar",razon:"Comportamiento"}
    ]},
    pruebaJS:`require("node:test")("consulta",()=>{
      const assert=require("node:assert/strict");
      assert.equal(require("./saludo.js"),"anterior");
      assert.throws(()=>require("fs").writeFileSync("saludo.js","sobrescrito"));
    });`
  });
  await assert.rejects(call("iniciar_ejecucion",q),/autoriza/i);
  await post("procedimientos",{...q,procedimientos:{K1:prueba}});
  const r=JSON.parse(await call("iniciar_ejecucion",q));
  assert.equal(r.encargo,null);
  assert.equal(r.intento.primer_envio,null);
  assert.equal(r.recibo.traza.conexion,"filum");
  t.diagnostic(r.recibo.estado+" · "+r.recibo.criterios[0].detalle);
  if(process.env.FILUM_EXIGIR_AISLAMIENTO || process.platform==="linux" && r.recibo.estado!=="pruebas_pendientes"){
    assert.equal(r.recibo.estado,"comprobado",JSON.stringify(r.recibo.criterios));
  }else{
    assert.match(r.recibo.criterios[0].detalle,/aisla/i);
  }
  await assert.rejects(call("entregar_parche",{...q,intento:r.intento.id,cambios:[{ruta:"saludo.js",antes:"anterior",despues:"cambio"}]}));
  assert.equal((JSON.parse(await call("iniciar_ejecucion",q))).intento.id,r.intento.id);
  assert.match(await readFile(join(repo,"saludo.js"),"utf8"),/anterior/);
});

test("C-158 · una carpeta recién creada recibe exclusivamente el primer archivo acordado",async t=>{
  const {abrir,carpetaTemporal,git}=await import("./ayudas.mjs");
  const {cliente}=await import("./cliente-mcp.mjs");
  const {paso,seleccionado}=await import("./contratos-ayudas.mjs");
  const {writeFile}=await import("node:fs/promises");
  const repo=await carpetaTemporal(t,"primera entrega ");
  git(repo,"init","-q","-b","main");
  const archivo=join(repo,"dibujo.filum");
  await writeFile(archivo,JSON.stringify({id:"base",formato:7,pasos:[paso],conexiones:[]}));
  const {pagina:p,url}=await abrir(t,archivo,"/");
  const call=await cliente(url);
  p.setDefaultTimeout(6500);
  await p.locator("[data-paso=guardar]").click();
  const boton=name=>p.getByRole("button",{name,exact:true});
  await boton("Proponer cambio").click();
  const form=p.locator(".form-contrato");
  await form.getByLabel("Qué cambia").fill("Mostrar las ocho piezas");
  await form.locator(".alcance-editable summary").click();
  await boton("Añadir archivo").click();
  await form.getByLabel("Ruta del proyecto").fill("cantidad.js");
  await form.getByLabel("Para qué").fill("Mostrar las piezas");
  await form.getByText("Detalles del acuerdo",{exact:true}).click();
  await form.getByLabel("Cómo lo comprobaremos").fill("Veo 8 piezas");
  await boton("Crear borrador").click();
  await boton("Revisar para aprobar").click();
  await boton("Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const v=await seleccionado(call,paso.id);
  const q={sesion:v.sesion,documento_id:v.documento_id,contrato_id:v.contratos[0].id,revision:1,rama:"main"};
  const r=JSON.parse(await call("iniciar_ejecucion",q));
  assert.deepEqual(r.encargo.permisos.escritura,["cantidad.js"]);
  await call("entregar_parche",{...q,intento:r.intento.id,cambios:[{ruta:"cantidad.js",antes:null,despues:"module.exports=8;"}]});
  assert.equal(await readFile(join(repo,"cantidad.js"),"utf8"),"module.exports=8;");
  assert.equal(git(repo,"ls-files"),"");
});

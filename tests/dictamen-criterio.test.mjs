// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {taller,saludo,prueba} from "./entrega-ayudas.mjs";
import {ejemplo} from "./autonomia-ayudas.mjs";

test("C-161 · la sintaxis pasa, el comportamiento espera y la aceptación sigue siendo humana",async t=>{
  const {p,ejecutar,guardar,archivo}=await taller(t,{procedimientos:{K1:["node","--check","saludo.js"],K2:prueba},
    contenido:{criterios:["Abre la página de saludo","Dice hola"]}});
  const {recibo:r}=await ejecutar();
  assert.equal(r.estado,"pruebas_pendientes");
  assert.equal(r.criterios[0].estado_procedimiento,"pasó");
  assert.equal(r.criterios[0].estado,"pendiente");
  assert.equal(r.criterios[1].estado,"pasó");
  await p.locator(".resultado-contrato summary").first().click();
  await p.getByText("Procedimiento · pasó",{exact:true}).first().waitFor();
  await p.getByText(/comprobación técnica/).first().waitFor();
  const decision=p.getByLabel("Mi aceptación").first();
  assert.equal(await decision.inputValue(),"pendiente");
  await decision.selectOption("aceptada");
  await guardar();
  const [copia]=JSON.parse(await readFile(archivo)).ejecuciones;
  assert.equal(copia.aceptacion_humana,"aceptada");
  assert.equal(copia.criterios[0].estado,"pendiente");
});

test("C-161 · un selector que encuentra dos elementos no desencadena corrección",async t=>{
  const s=await ejemplo(t,{
    pruebaJS:"throw new Error('AssertionError: strict mode violation: locator resolved to 2 elements. CONTENIDO_PRIVADO');",
    propuesta:()=>({cambios:[saludo],comandos:[{accion:"sintaxis_js",ruta:"saludo.js"}]})
  });
  await s.activar("directo",{correcciones:2});
  await s.arrancar("directo");
  const {recibo:r}=await s.resultado();
  assert.equal(s.peticiones.length,1);
  assert.equal(r.criterios[0].estado_procedimiento,"falló");
  assert.equal(r.criterios[0].estado,"pendiente");
  assert.match(r.criterios[0].detalle,/varios elementos/);
  assert.equal(r.diagnosticos[0].estado,"pasó");
  assert.equal(r.diagnosticos[0].accion,"sintaxis_js");
  assert.doesNotMatch(JSON.stringify(r),/CONTENIDO_PRIVADO/);
  const log=await readFile(join(s.repo,".git/filum-ejecuciones",r.intento,"K1.log"),"utf8");
  assert.match(log,/CONTENIDO_PRIVADO/);
  await s.p.locator(".resultado-contrato summary").first().click();
  await s.p.getByText(/Primer fallo.*K1/).first().waitFor();
  await s.p.getByText("Diagnósticos adicionales",{exact:true}).first().waitFor();
});

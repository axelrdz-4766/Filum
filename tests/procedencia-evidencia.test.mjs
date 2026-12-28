// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { taller } from "./entrega-ayudas.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

async function contrastar(call,url,q) {
  const consultar=async ruta=>{
    const r=await fetch(url+"/api/ejecuciones/"+ruta,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(q)});
    assert.equal(r.status,200);
    return r.json();
  };
  const vista=JSON.parse(await call("revisar_entrega",q));
  for (const otra of [await consultar("revisar"), await consultar("contrastar"), JSON.parse(await call("contrastar_evidencia",q))]) {
    for (const clave of ["resultado_original","evidencia_local","material_local","exportacion","copia_coincide","entradas_coinciden","primera_diferencia","vigente","pruebas_ejecutadas"])
      assert.deepEqual(otra[clave],vista[clave],clave);
  }
  assert.equal(vista.pruebas_ejecutadas,false);
  assert.equal(vista.resultado_original,"comprobado");
  return vista;
}

async function ver(p, texto) {
  await p.getByRole("button",{name:"Revisar entrega",exact:true}).click();
  const dialogo=p.getByRole("dialog",{name:"Revisar entrega"});
  await dialogo.getByText("Versiones y evidencia",{exact:true}).click();
  await dialogo.getByText(texto,{exact:true}).waitFor({timeout:5000});
  await p.keyboard.press("Escape");
}

test("C-168 · el original y un clon con el mismo contenido conservan distinta evidencia",async t=>{
  const s=await taller(t);
  const {req}=await s.ejecutar();
  await s.guardar();
  const comparar=()=>contrastar(s.call,s.url,req);
  const local=await comparar();
  assert.equal(local.material_local.estado,"integra");
  assert.equal(local.exportacion.estado,"ausente");
  assert.equal(local.vigente,true);
  assert.equal(local.primera_diferencia,null);
  await ver(s.p,"Evidencia local · Huellas verificadas");
  git(s.repo,"add","saludo.js","taller.filum");
  git(s.repo,"commit","-qm","Documento con resultado sin exportar");
  const destino=await proyecto(t),clon=join(destino,"usuario");
  git(destino,"clone","--config","core.autocrlf=false","-q",s.repo,clon);
  for (const ruta of ["saludo.js","prueba.cjs"])
    assert.deepEqual(await readFile(join(clon,ruta)),await readFile(join(s.repo,ruta)),ruta);
  const archivo=join(clon,"taller.filum"),original=await readFile(archivo);
  const b=await abrir(t,archivo,"/"),c=await cliente(b.url);
  await b.pagina.locator("[data-paso=guardar]").click();
  const {sesion}=await seleccionado(c,"guardar");
  const copia=await contrastar(c,b.url,{...req,sesion});
  assert.equal(copia.material_local.estado,"ausente");
  assert.equal(copia.exportacion.estado,"ausente");
  assert.equal(copia.vigente,true);
  assert.ok(copia.avisos.includes("solo_recibo"));
  await ver(b.pagina,"Evidencia local · Sin archivos privados en esta copia");
  const saludo=join(clon,"saludo.js");
  const texto=await readFile(saludo,"utf8");
  assert.match(texto,/[^\r]\n/);
  await writeFile(saludo,texto.replaceAll("\n","\r\n"));
  const otra=await contrastar(c,b.url,{...req,sesion});
  assert.equal(otra.primera_diferencia.ruta,"saludo.js");
  assert.equal(otra.copia_coincide,false);
  assert.equal(otra.vigente,false);
  assert.deepEqual(await readFile(archivo),original);
  const {ruta}=await s.post("exportar",req);
  assert.equal((await comparar()).exportacion.estado,"integra");
  await writeFile(join(s.repo,ruta,"K1.log"),"cambio");
  const alterada=await comparar();
  assert.equal(alterada.material_local.estado,"integra");
  assert.equal(alterada.exportacion.estado,"alterada");
  assert.equal(alterada.vigente,true);
  assert.ok(alterada.avisos.includes("revisar_exportacion"));
  await writeFile(join(s.repo,".git/filum-ejecuciones",req.intento,"K1.log"),"otro");
  assert.equal((await comparar()).material_local.estado,"alterada");
});

test("C-168 · distingue archivos nuevos e insumos ignorados sin rehacer las pruebas",async t=>{
  const ruta="dist/numero.txt";
  const s=await taller(t,{contenido:{entradas:{K1:[ruta]}},configurar:async repo=>{
    await mkdir(join(repo,"dist"));
    await writeFile(join(repo,ruta),"2");
    await writeFile(join(repo,".gitignore"),"dist/\n");
  }});
  const {req}=await s.ejecutar();
  const comprobar=()=>contrastar(s.call,s.url,req);
  await writeFile(join(s.repo,"nueva-prueba.js"),"const ejemplo=2;");
  const cambio=await comprobar();
  assert.equal(cambio.primera_diferencia.ruta,"nueva-prueba.js");
  assert.equal(cambio.primera_diferencia.tipo,"archivo");
  assert.equal(cambio.copia_coincide,false);
  assert.equal(cambio.vigente,false);
  await ver(s.p,"Primera diferencia en tu carpeta · nueva-prueba.js");
  await writeFile(join(s.repo,ruta),"3");
  const entrada=await comprobar();
  assert.equal(entrada.primera_diferencia.tipo,"entrada");
  assert.equal(entrada.primera_diferencia.ruta,ruta);
  assert.equal(entrada.entradas_coinciden,false);
});

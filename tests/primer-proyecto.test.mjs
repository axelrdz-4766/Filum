// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import test from "node:test";
import { abrir, carpetaTemporal, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado } from "./contratos-ayudas.mjs";

test("C-157 · diseño libre → nueva base local, sin tocar otra carpeta ni mover el dibujo", async t => {
  const carpeta = await carpetaTemporal(t,"filum base ");
  const archivo = join(carpeta,"Idea.filum");
  const bytes = JSON.stringify({id:"idea",formato:7,pasos:[paso],conexiones:[]});
  await writeFile(archivo,bytes);
  const {pagina:p,url} = await abrir(t,archivo,"/");
  const call = await cliente(url);
  p.setDefaultTimeout(4500);
  await p.locator("[data-paso=guardar]").click();
  const estado = () => seleccionado(call,"guardar");
  const libre = await estado();
  assert.equal(libre.tipo_proyecto,"diseno");
  await p.getByRole("button",{name:"Proponer cambio"}).click();
  const form = p.locator(".form-contrato");
  await form.getByLabel("Qué cambia").fill("Recibir ventanas");
  await form.locator(".vincular-proyecto summary").first().click();
  await form.getByLabel("Crear proyecto").check();
  const otro = await proyecto(t);
  await form.getByLabel("Carpeta de destino").fill(otro);
  await form.getByRole("button",{name:"Crear base aquí"}).click();
  await form.getByRole("alert").waitFor();
  assert.deepEqual(await readdir(otro),[".git"]);
  await form.getByLabel("Carpeta de destino").fill(carpeta);
  await form.getByRole("button",{name:"Crear base aquí"}).click();
  await form.getByText(/Proyecto vacío/).waitFor();
  const repo = (await readdir(carpeta)).find(x=>x.startsWith("filum-"));
  assert.ok(repo);
  const base = join(carpeta,repo);
  assert.deepEqual(await readdir(base),[".git"]);
  assert.equal(git(base,"branch","--show-current"),"main");
  assert.equal(git(base,"remote"),"");
  assert.equal((await estado()).tipo_proyecto,"vacio");
  assert.equal(await form.getByLabel("Qué cambia").inputValue(),"Recibir ventanas");
  assert.equal(await readFile(archivo,"utf8"),bytes);
  await writeFile(join(base,"stock.js"),"export const cantidad = 8;");
  assert.equal((await estado()).tipo_proyecto,"existente");
  assert.equal((await estado()).sesion,libre.sesion);
  const ficha = await p.request.post(url+"/api/mapa/consultar",{
    data:{ficha:{fuentes:[],nombre:"Recibir"},consulta:"",version:""}
  });
  assert.ok(ficha.ok(),await ficha.text());
  assert.deepEqual((await ficha.json()).pendientes,[]);
});

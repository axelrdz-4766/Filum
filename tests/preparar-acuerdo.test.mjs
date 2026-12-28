// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";
import { paso, seleccionado } from "./contratos-ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

test("Preparar descarta una respuesta tardía y permite volver al borrador desde la revisión", async t => {
  const repo = await proyecto(t);
  const archivo = join(repo, "acuerdo.filum");
  const dos = { ...paso, id: "copiar", x: 420 };
  await writeFile(archivo, JSON.stringify({ formato: 1, id: "ensayo", pasos: [paso, dos], conexiones: [] }));
  const respuesta = { fase: "Documentos", etapa: "Guardado", conservar: "Se mantiene la ruta", criterios: [{texto:"Se observa un aviso",procedimiento:[]}], impacto:[], preguntas: [] };
  const guion = `#!/bin/sh
while [ "$1" != "-C" ]; do shift; done
cd "$2" || exit 1
while [ "$1" != "-o" ]; do
  if [ "$1" = "--output-schema" ];then cat "$2" > matriz.json;fi
  shift
done
cat > entrada-observada
while [ ! -f continuar ]; do sleep .05; done
printf '%s' '${JSON.stringify(respuesta)}' > "$2"
`;
  await writeFile(join(repo, "codex"), guion);
  await chmod(join(repo, "codex"), 0o700);
  const path = process.env.PATH;
  let sesion;
  try {
    process.env.PATH = repo + ":" + path;
    sesion = await abrir(t, archivo, "/");
  } finally { process.env.PATH = path; }
  const p = sesion.pagina;
  const call = await cliente(sesion.url);
  await p.locator('[data-paso="guardar"]').click();
  await seleccionado(call, "guardar");
  await p.getByRole("button", { name: "Proponer cambio" }).click();
  await p.getByLabel("Qué cambia").fill("Mostrar un aviso al guardar");
  const primera = p.waitForResponse(r => r.url().endsWith("/api/contratos/preparar"));
  await p.getByRole("button", {name:"Preparar cambio"}).click();
  for (let i=0;i<100;i++) {
    if (await readFile(join(repo,"entrada-observada"),"utf8").catch(()=> "")) break;
    await new Promise(r => setTimeout(r,50));
  }
  assert.match(await readFile(join(repo,"entrada-observada"),"utf8"), /Guardar la nota/);
  await p.locator('[data-paso="copiar"]').click();
  await seleccionado(call,"copiar");
  await writeFile(join(repo,"continuar"),"");
  assert.equal((await primera).status(),409);
  const esquema=JSON.parse(await readFile(join(repo,"matriz.json"),"utf8"));
  assert.equal(esquema.additionalProperties,false);
  assert.deepEqual(esquema.required.sort(),["conservar","criterios","etapa","fase","impacto","preguntas"]);
  const {items}=esquema.properties.criterios;
  const fila=items.$ref?esquema.$defs[items.$ref.split("/").at(-1)]:items;
  assert.deepEqual(fila.required.sort(),["entradas","escenario","procedimiento","salida_id","texto"]);
  assert.equal(fila.properties.salida_id.type, "string");
  assert.equal(fila.additionalProperties,false);
  assert.deepEqual(JSON.parse(await call("contexto",{alcance:"cambio"})).indice_contratos,[]);
  await p.locator('[data-paso="guardar"]').click();
  await seleccionado(call, "guardar");
  if (await p.getByRole("button",{name:"Proponer cambio"}).isVisible()) {
    await p.getByRole("button",{name:"Proponer cambio"}).click();
  }
  await p.getByLabel("Qué cambia").fill("Mostrar un aviso al guardar");
  await p.getByRole("button",{name:"Preparar cambio"}).click();
  const revisar = p.getByRole("button",{name:"Revisar para aprobar"});
  await revisar.click();
  await p.getByRole("button",{name:"Aprobar r1",exact:true}).waitFor();
  await p.getByRole("button",{name:"Cerrar revisión"}).click();
  await p.waitForFunction(()=>document.activeElement?.textContent === "Revisar para aprobar");
});

test("Preparar recibe la salida ensayada al solicitar un cambio aquí, nunca la rama vecina", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "pedido.filum");
  const pasos = [
    "¿Se conoce el domicilio?",
    "Pedir los datos",
    "Entregar pedido",
  ].map((nombre, i) => ({
    ...paso,
    id: "p" + i,
    nombre,
    tipo: i === 0 ? "decision" : "accion",
    x: 100 + i * 270,
  }));
  const conexiones = ["No", "Sí"].map((etiqueta, j) => ({
    id: "c" + j,
    desde: "p0",
    hasta: "p" + (j + 1),
    etiqueta,
  }));
  const bytes = JSON.stringify({ id: "pedido", formato: 7, pasos, conexiones });
  await writeFile(archivo, bytes);
  const salida = {
    fase: "Pedidos",
    etapa: "Recepción",
    conservar: "Entregar si hay domicilio",
    criterios: [{texto:"Se piden los datos",procedimiento:[]},{texto:"Conservar una dirección real",entradas:["dist/reparto.json"],procedimiento:["node","--test","pedidos.test.mjs"]}],
    preguntas: [],
    impacto: [],
  };
  const comando = join(repo, "codex");
  await writeFile(
    comando,
    '#!/bin/sh\nwhile [ "$1" != "-C" ]; do shift; done\ncd "$2" || exit 1\nwhile [ "$1" != "-o" ]; do shift; done\ncat > entrada-guia\nprintf \'%s\' \'' +
      JSON.stringify(salida) +
      '\' > "$2"\n',
    { mode: 0o700 },
  );
  const ruta = process.env.PATH;
  let sesion;
  try {
    process.env.PATH = repo + ":" + ruta;
    sesion = await abrir(t, archivo, "/");
  } finally {
    process.env.PATH = ruta;
  }
  const p = sesion.pagina;
  p.setDefaultTimeout(10000);
  await p.getByRole("button", { name: "Seguir recorrido" }).click();
  await p.getByRole("button", { name: /^No.*Pedir/ }).click();
  await p.getByRole("button", { name: "Proponer cambio aquí" }).click();
  await p
    .getByLabel("Qué cambia")
    .fill("Pedir los datos necesarios para la entrega.");
  await p.getByRole("button", { name: "Preparar cambio" }).click();
  await p.getByRole("button", { name: "Revisar para aprobar" }).waitFor();
  await p.getByRole("button", {name:"Revisar para aprobar"}).click();
  await p.getByText("dist/reparto.json",{exact:true}).waitFor();
  const linea = (await readFile(join(repo, "entrada-guia"), "utf8"))
    .trim()
    .split("\n")
    .at(-1);
  const entrada = JSON.parse(linea);
  assert.deepEqual(
    entrada.recorrido.visitas.map((v) => v.id),
    ["p0", "p1"],
  );
  assert.deepEqual(entrada.recorrido.visitas[1].por, {
    id: "c0",
    etiqueta: "No",
  });
  assert.equal(entrada.origen.elemento, "p1");
  assert.equal(entrada.recorrido.tipo, "simulacion");
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

test("Una respuesta sin la condición correspondiente conserva la petición para corregirla", async t=>{
 const repo=await proyecto(t), archivo=join(repo,"nota.filum");
 await writeFile(archivo,JSON.stringify({id:"nota",formato:7,pasos:[paso],conexiones:[]}));
 const comando=join(repo,"codex");
 await writeFile(comando,`#!/bin/sh
while [ "$#" -gt 0 ] && [ "$1" != "-o" ]; do shift; done
cat >/dev/null
printf '%s' '{"fase":"Ejemplo","etapa":"Lectura","conservar":"El resto","criterios":[{"procedimiento":["node","--test"]}],"preguntas":[],"impacto":[]}' > "$2"
`,{mode:0o700});
 const path=process.env.PATH;
 let sesion;
 try{process.env.PATH=repo+":"+path; sesion=await abrir(t,archivo,"/");} finally{process.env.PATH=path;}
 const p=sesion.pagina, m=await cliente(sesion.url);
 p.setDefaultTimeout(8000);
 await p.locator('[data-paso="guardar"]').click();
 await seleccionado(m,"guardar");
 await p.getByRole("button",{name:"Proponer cambio"}).click();
 const pedido="Avisar después de guardar";
 await p.getByLabel("Qué cambia").fill(pedido);
 await p.getByRole("button",{name:"Preparar cambio"}).click();
 await p.getByText(/Tu petición sigue aquí/).waitFor();
 assert.equal(await p.getByLabel("Qué cambia").inputValue(),pedido);
 assert.deepEqual(JSON.parse(await m("contexto",{alcance:"cambio"})).indice_contratos,[]);
 await p.getByRole("button",{name:"Crear borrador",exact:true}).click();
 await p.getByRole("button",{name:"Revisar para aprobar"}).waitFor();
 assert.equal(JSON.parse(await readFile(archivo)).contratos,undefined);
});

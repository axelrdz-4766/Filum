import test from "node:test";
import {strict as assert} from "node:assert";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {conMapa,guardar} from "./contratos-ayudas.mjs";

test("El texto humano tiene vista previa. Una decisión sigue apuntando a la regla y a la fuente originales",async t=>{
  const bin=await mkdtemp(join(tmpdir(),"filum-lenguaje-"));
  t.after(()=>rm(bin,{recursive:true,force:true}));
  const etiqueta="¿Sigue disponible el dibujo?";
  const respuesta={"paso:vigencia-sesion":{nombre:etiqueta,explicacion:"El servicio comprueba si la sesión sigue activa.",alias:["disponibilidad"]}};
  await writeFile(join(bin,"codex"),`#!/bin/sh
cat >/dev/null
while [ "$1" != "-o" ]; do shift; done
printf '%s' '${JSON.stringify(respuesta)}' > "$2"
`,{mode:0o755});
  const anterior=process.env.PATH;
  process.env.PATH=bin+":"+anterior;
  const {p,archivo,mostrar}=await conMapa(t).finally(()=>process.env.PATH=anterior);
  p.setDefaultTimeout(20000);
  const antes=await readFile(archivo,"utf8"),id="consultar-dibujo-compartido";
  await mostrar(id,"vigencia-sesion","¿Hay una sesión compartida vigente?");
  await p.getByText("Mejorar lenguaje",{exact:true}).first().click();
  const boton=p.getByRole("button",{name:"Esta acción",exact:true});
  const dialogo=p.getByRole("dialog",{name:"Revisar lenguaje"});
  await boton.click();
  await dialogo.getByText(etiqueta).waitFor();
  await dialogo.getByText("Descartar").click();
  assert.equal(await p.getByRole("heading",{name:etiqueta}).count(),0);
  await boton.click();
  await dialogo.getByText("Aplicar al dibujo").click();
  await p.getByRole("heading",{name:etiqueta}).waitFor();
  await p.getByText("Regla exacta",{exact:true}).first().click();
  assert.equal(await readFile(archivo,"utf8"),antes);
  await guardar(p);
  const despues=JSON.parse(await readFile(archivo,"utf8"));
  assert.equal(despues.formato,7);
  const accion=despues.mapa.acciones[id];
  assert.deepEqual(accion.flujo,JSON.parse(antes).mapa.acciones[id].flujo);
  assert.equal(accion.lenguaje.revisar,undefined);
  assert.deepEqual(accion.lenguaje.textos,respuesta);
});

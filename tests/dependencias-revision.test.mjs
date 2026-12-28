// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { identidad, paso, seleccionado } from "./contratos-ayudas.mjs";

const estados = 'export const proveedor = "outside";';
const registro = `import { proveedor } from "./stock.js";
export function saldos(n, corte, pintura) {
  return { libre:n-corte, corte:corte-pintura, [proveedor]:pintura };
}`;
const incorrecto = 'const fuera = saldo.external ?? 0;';
const correcto = 'const fuera = saldo.outside;';
const app = `import { saldos } from "./ledger.js";
const saldo = saldos(12,10,7);
const total = 12;
${incorrecto}
document.querySelector("output").textContent = [total-saldo.corte-fuera,saldo.corte,fuera].join(" ");
window.registro = saldo;`;

async function preparar(t, archivos={}, locale='es-MX') {
  const repo = await proyecto(t), archivo = join(repo,"saldos.filum");
  await writeFile(archivo,JSON.stringify({id:"saldos",formato:7,pasos:[paso],conexiones:[]}));
  for (const [ruta,fuente] of Object.entries({"app.js":app,"ledger.js":registro,"stock.js":estados,...archivos}))
    await writeFile(join(repo,ruta),fuente);
  git(repo,"add","app.js","ledger.js","stock.js");
  git(repo,"commit","-qm","Saldo inicial");
  const { pagina:p, url }=await abrir(t,archivo,"/",{locale}), call=await cliente(url);
  p.setDefaultTimeout(10000);
  await p.locator("[data-paso=guardar]").click();
  const {sesion,documento_id,version}=await seleccionado(call,paso.id);
  const contrato_id="pintura";
  await call("proponer_contrato",{documento_id,sesion,version,operacion:contrato_id,contenido:{
    cambio:"Mostrar también las piezas fuera",conservar:"El registro",criterios:["Quedan 2 libres, 3 en corte y 7 fuera."],
    impacto:[{ruta:"app.js",uso:"modificar",razon:"Presentar el saldo"},{ruta:"ledger.js",uso:"consultar",razon:"Saldos registrados"}]
  }});
  const revisar=async()=>{
    await p.getByRole("button",{name:/Revisar para aprobar|Review for approval/}).click();
    return JSON.parse(await call("revisar_contrato",{...identidad(await seleccionado(call,paso.id)),contrato_id,revision:1}));
  };
  return {repo,p,url,call,revisar,q:{documento_id,sesion,contrato_id,revision:1,rama:"main"}};
}

// El registro y la vista tienen observadores distintos. Servir sólo la muestra sintética.
async function observar(p,repo) {
  const pagina=await p.context().newPage();
  await pagina.route("https://prueba.invalid/**",async r=>{
    const ruta=new URL(r.request().url()).pathname;
    if(ruta==="/")return r.fulfill({contentType:"text/html",body:'<output></output><script type="module" src="/app.js"></script>'});
    if(!["/app.js","/ledger.js","/stock.js"].includes(ruta))return r.abort();
    await r.fulfill({contentType:"text/javascript",body:await readFile(join(repo,ruta))});
  });
  await pagina.goto("https://prueba.invalid/");
  const resultado={datos:await pagina.evaluate(()=>window.registro),vista:await pagina.locator("output").textContent()};
  await pagina.close();
  return resultado;
}

test("C-170 · la pista es reversible y no permite escribir. El parche recupera el saldo que la vista perdía",async t=>{
  const {repo,p,call,revisar,q}=await preparar(t);
  const datos={libre:2,corte:3,outside:7};
  assert.deepEqual(await observar(p,repo),{datos,vista:"9 3 0"});
  const lectura=await revisar();
  assert.deepEqual(lectura.dependencias?.pistas,[{desde:"ledger.js",linea:1,ruta:"stock.js"}]);
  assert.ok(!lectura.texto.includes("stock.js"));
  const agregar=p.getByRole("button",{name:"Añadir lectura de stock.js"});
  await agregar.click();
  await p.getByRole("button",{name:"Cancelar",exact:true}).click();
  assert.equal((await revisar()).sha256,lectura.sha256);
  await agregar.click();
  await p.getByRole("button",{name:"Actualizar borrador"}).click();
  const corregida=await revisar();
  assert.notEqual(corregida.sha256,lectura.sha256);
  assert.equal(corregida.dependencias?.pistas.length ?? 0,0);
  assert.equal(JSON.parse(corregida.texto).acuerdo.impacto.find(i=>i.ruta==="stock.js").uso,"consultar");
  await p.getByRole("button",{name:"Aprobar r1",exact:true}).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const primero=JSON.parse(await call("iniciar_ejecucion",q));
  assert.ok(primero.encargo.fuentes["stock.js"]);
  assert.deepEqual(primero.encargo.permisos.escritura,["app.js"]);
  const err=JSON.parse(await call("entregar_parche",{...q,intento:primero.intento.id,cambios:[
    {ruta:"stock.js",antes:estados,despues:"export const proveedor = 'external';"}
  ]}));
  assert.equal(err.estado,"fallo");
  assert.equal(await readFile(join(repo,"stock.js"),"utf8"),estados);
  const segundo=JSON.parse(await call("iniciar_ejecucion",{...q,reintentar:primero.intento.id}));
  await call("entregar_parche",{...q,intento:segundo.intento.id,cambios:[{ruta:"app.js",antes:incorrecto,despues:correcto}]});
  assert.deepEqual(await observar(p,repo),{datos,vista:"2 3 7"});
});

test("C-170 · importaciones no resueltas no publican rutas privadas ni añaden permisos",async t=>{
  const {p,url,revisar,call,q}=await preparar(t,{
    "ledger.js":registro+'\nimport "./secret.js";\nimport "./fantasma.js";\nimport "./oculto.js";',
    "secret.js":"export const prueba=1;",".gitignore":"oculto.js\n","oculto.js":"export const prueba=2;"
  });
  const lectura=await revisar();
  assert.equal(lectura.dependencias?.parcial,true);
  assert.doesNotMatch(JSON.stringify(lectura),/secret\.js|oculto\.js|fantasma\.js/);
  let mensaje;
  const interactivo=await cliente(url,formulario=>{mensaje=formulario.message;return {action:"decline"}});
  const ctx=await seleccionado(interactivo,paso.id);
  const respuesta=JSON.parse(await interactivo("revisar_contrato",{
    ...identidad(ctx),contrato_id:q.contrato_id,revision:1,solicitar_aprobacion:true
  }));
  assert.equal(respuesta.estado,"borrador_conservado");
  assert.match(mensaje,/stock\.js/);
  assert.doesNotMatch(mensaje,/secret\.js|oculto\.js|fantasma\.js/);
  await p.getByRole("button",{name:"Aprobar r1",exact:true}).click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const {encargo}=JSON.parse(await call("iniciar_ejecucion",q));
  assert.deepEqual(Object.keys(encargo.fuentes).sort(),["app.js","ledger.js"]);
});

test("C-170 · seis pistas distintas como máximo, incertidumbre explícita también en inglés",async t=>{
  const rutas=Array.from({length:8},(_,i)=>"campo"+i+".js");
  const {p,revisar}=await preparar(t,{
    ...Object.fromEntries(rutas.map(r=>[r,"export const estado = true;"])),
    "ledger.js":rutas.concat(rutas).map(r=>'import "./'+r+'";').join("\n")
  },"en-US");
  const {dependencias:d}=await revisar();
  assert.equal(d.parcial,true);
  assert.equal(new Set(d.pistas.map(p=>p.ruta)).size,6);
  assert.equal(d.pistas.length,6);
  assert.match(d.aviso,/analysis is incomplete/);
  await p.getByText("Some context may be missing").waitFor();
  assert.equal(await p.getByRole("button",{name:/Add read access to/}).count(),6);
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, carpetaTemporal, git, proyecto } from "./ayudas.mjs";
import { paso } from "./contratos-ayudas.mjs";

const idioma = async (p) => new Intl.Locale(await p.locator("html").getAttribute("lang")).language;
const boton = (p, name) => p.getByRole("button", { name, exact: true });
async function cambiar(p, a) {
  await p.locator("#configuracion").click();
  const control = p.locator("#idioma");
  await control.selectOption(a);
  await p.waitForFunction(() => !document.querySelector("#idioma").disabled);
  await p.keyboard.press("Escape");
}
for (const [locale, esperado] of [["es-MX", "es"], ["en-GB", "en"], ["ja-JP", "en"]]) {
  test("Primer inicio · " + locale, async (t) => {
    const { pagina:p } = await abrir(t, await proyecto(t), "/", { locale });
    await p.locator("#sesionLibre").waitFor();
    if (process.env.FILUM_CAPTURA) await p.screenshot({animations:"disabled",path:join(process.env.FILUM_CAPTURA,locale + ".png")});
    assert.equal(await idioma(p), esperado);
    await boton(p, esperado === "es" ? "Crear documento" : "Create document").waitFor();
  });
}
test("Un cierre tardío no deja en blanco los ajustes que ya se reabrieron", async t => {
  const {pagina:p} = await abrir(t, await proyecto(t), "/", {
    locale:"en-GB", viewport:{width:390,height:844}, reducedMotion:"reduce",
  });
  await p.locator("#sesionLibre").click();
  await p.locator("#configuracion").click();
  await boton(p,"Permissions").click();
  await p.evaluate(async () => {
    const ajustes = document.querySelector("#ajustes");
    const cierre = new Promise(resolve => ajustes.addEventListener("close",resolve,{once:true}));
    ajustes.close();
    document.querySelector("#configuracion").click();
    await cierre;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.ok(await p.getByRole("combobox",{name:"Language",exact:true}).isVisible());
  assert.equal(await boton(p,"Agents").getAttribute("aria-pressed"),"true");
});

test("Al reabrir se conserva el cambio de idioma en curso y se puede reintentar tras un fallo", {timeout:20000}, async t => {
  const {pagina:p} = await abrir(t, await proyecto(t), "/", {locale:"en-US"});
  p.setDefaultTimeout(5000);
  await p.locator("#sesionLibre").click();
  const ajustes = p.locator("#configuracion");
  const selector = p.locator("#idioma");
  await ajustes.click();
  for (const falla of [true,false]) {
    const retenida = Promise.withResolvers();
    await p.route("**/api/idioma", ruta => retenida.resolve(ruta), {times:1});
    await selector.selectOption("es");
    const ruta = await retenida.promise;
    try {
      await p.keyboard.press("Escape");
      await selector.waitFor({state:"detached"});
      await ajustes.click();
      await selector.waitFor();
      assert.ok(await selector.isDisabled());
    } finally {
      if (falla) await ruta.fulfill({status:500});
      else await ruta.continue();
    }
    await p.waitForFunction(() => !document.querySelector("#idioma").disabled);
    assert.equal(await idioma(p),falla?"en":"es");
    assert.equal(await selector.inputValue(),falla?"auto":"es");
    if (falla) await p.getByText("Could not save the language. Try again.").waitFor();
  }
  assert.equal(await p.getByText("Could not save the language. Try again.").count(),0);
  await boton(p,"Cerrar configuración").click();
});

test("El idioma cruza puertos sin reescribir el documento ni perder una edición", async t => {
  const XDG_CONFIG_HOME = await carpetaTemporal(t, "filum-idioma-");
  const ruta = join(await proyecto(t), "Guardar.filum");
  const orig = JSON.stringify({formato:7,id:"prueba",pasos:[{...paso,nombre:"Guardar"}],conexiones:[]});
  await writeFile(ruta,orig);
  const abrirAqui = () => abrir(t, ruta, "/", {locale:"es-ES"}, {XDG_CONFIG_HOME});
  const {pagina:p, cerrar, url}=await abrirAqui();
  p.setDefaultTimeout(4500);
  await p.locator(".nodo[data-paso=guardar]").click();
  await p.getByLabel("Nombre del paso").fill("Documentos");
  await cambiar(p,"en");
  assert.equal(await idioma(p),"en");
  assert.equal(await readFile(ruta,"utf8"),orig);
  await boton(p,"Save").click();
  await boton(p,"Saved").waitFor();
  const guardado = await readFile(ruta,"utf8");
  assert.equal(JSON.parse(guardado).pasos[0].nombre,"Documentos");
  assert.ok(!("idioma" in JSON.parse(guardado)));
  await cerrar();
  const vista = await abrirAqui();
  const q = vista.pagina;
  q.setDefaultTimeout(4500);
  assert.notEqual(vista.url,url);
  await boton(q,"Save").waitFor();
  assert.equal(await idioma(q),"en");
  const r=await q.request.post(vista.url+"/api/idioma",{data:"fr"});
  assert.ok(!r.ok());
  await cambiar(q,"auto");
  assert.equal(await idioma(q),"es");
  await boton(q,"Guardar").waitFor();
  assert.equal(await readFile(ruta,"utf8"),guardado);
});

test("Vista clásica · La edición sobrevive al cambio de idioma", async t => {
  const { pagina:p } = await abrir(t, await proyecto(t), "/clasico", {locale:"en-US"});
  p.setDefaultTimeout(5000);
  await p.getByLabel("Action name").fill("Guardar");
  await p.locator("#idioma").selectOption("es");
  await boton(p,"Aprobar regla y guardar").waitFor();
  assert.equal(await p.getByLabel("Nombre de la acción").inputValue(),"Guardar");
  assert.equal(await p.locator("#estado").textContent(),"Cambios por guardar");
});

test("Inicio de escritorio · El selector usa el puente de preferencias y conserva el archivo reciente", async t => {
  const { pagina:p } = await abrir(t, await proyecto(t), "/", { locale:"en-US",viewport:{width:680,height:530} });
  p.setDefaultTimeout(5000);
  await p.addInitScript(() => {
    let idioma = "auto";
    window.__TAURI__ = {core:{invoke:async (op, datos) => {
      if(op==="elegir_idioma") idioma=datos.preferencia;
      if(op==="conexion") return {idioma,url:"http://localhost/mcp",recientes:[{nombre:"Guardar.filum",op:"reciente:demo",ubicacion:"/project"}]};
    }}};
  });
  const {pathToFileURL}=await import("node:url");
  await p.goto(pathToFileURL("escritorio/inicio/index.html").href);
  await p.getByText("Open folder").waitFor();
  await p.getByText("Guardar.filum").waitFor();
  if(process.env.FILUM_CAPTURA) await p.screenshot({animations:"disabled",path:join(process.env.FILUM_CAPTURA,"inicio-en.png")});
  await p.locator("#idioma").selectOption("es");
  await p.getByText("Abrir carpeta").waitFor();
  await p.getByText("Guardar.filum").waitFor();
  assert.equal(await idioma(p),"es");
});

test("English editor · switch languages without changing a step, an ID or its outgoing edge", async t => {
  const repo = await proyecto(t);
  const { pagina:p }=await abrir(t,repo,"/",{locale:"en-US"});
  p.setDefaultTimeout(5500);
  await boton(p,"Try an example").click();
  await p.locator('[data-paso="datos"]').waitFor();
  await boton(p,"Save").click();
  await boton(p,"Saved").waitFor();
  const ruta=join(repo,"order.filum"), bytes=await readFile(ruta,"utf8");
  assert.equal(JSON.parse(bytes).pasos.find(x=>x.id==="datos").nombre,"Is it complete?");
  assert.equal(JSON.parse(bytes).conexiones.find(x=>x.hasta==="preparar").etiqueta,"Yes");
  await cambiar(p,"es");
  assert.equal(await p.locator('[data-paso="datos"]').getAttribute("aria-label"),"Is it complete?");
  await boton(p,"Guardado").waitFor();
  assert.equal(await readFile(ruta,"utf8"),bytes);
});

test("Un mapa histórico en español se puede explorar en inglés sin renombrar el paso", async t => {
  const {mapaHistorico}=await import("./mapas-historicos.mjs");
  const archivo=join(await proyecto(t),"board.filum"), original=mapaHistorico();
  await writeFile(archivo,original);
  const {pagina:p}=await abrir(t,archivo,"/",{locale:"en-US"});
  p.setDefaultTimeout(5000);
  const q=p.getByRole("searchbox");
  await q.fill("¿Hay una sesión compartida vigente?");
  await q.press("Enter");
  const paso=p.locator('[data-paso="vigencia-sesion"][aria-pressed=true]');
  await paso.waitFor();
  await p.getByRole("region",{ name:"Flow decision" }).waitFor();
  await boton(p,"Update map").waitFor();
  if(process.env.FILUM_CAPTURA) await p.screenshot({animations:"disabled",path:join(process.env.FILUM_CAPTURA,"decision-en.png")});
  await cambiar(p,"es");
  await boton(p,"Actualizar mapa").waitFor();
  await p.getByRole("region",{ name:"Decisión del flujo" }).waitFor();
  assert.equal(await paso.count(),1);
  assert.deepEqual(await readFile(archivo),original);
});

test("Los rótulos de conexión y permisos cambian sin modificar el acceso concedido",async t=>{
  const repo=await proyecto(t);
  const {pagina:p,url}=await abrir(t,repo,"/",{locale:"en-US"});
  p.setDefaultTimeout(5500);
  await boton(p,"Try an example").click();
  await p.locator('[data-paso="datos"]').waitFor();
  const estado = async () => (await p.request.get(url+"/api/agentes")).json();
  const antes=await estado();
  await p.locator("#configuracion").click();
  await boton(p,"Permissions").click();
  await p.getByText("What the agent receives",{exact:true}).waitFor();
  await p.locator("#idioma").selectOption("es");
  await boton(p,"Permisos").waitFor();
  await p.getByText("Qué recibe el agente",{exact:true}).waitFor();
  await p.locator("#idioma").selectOption("en");
  await boton(p,"Agents").click();
  await boton(p,"+ Add profile").click();
  await p.getByText("Profile name",{exact:true}).waitFor();
  await p.getByRole("option",{ name:"Compatible API",exact:true }).waitFor({state:"attached"});
  if(process.env.FILUM_CAPTURA) await p.screenshot({animations:"disabled",path:join(process.env.FILUM_CAPTURA,"profile-en.png")});
  const conexion = p.getByRole("combobox",{name:"Connection",exact:true});
  for (const tipo of ["codex", "gemini", "claude", "ollama", "api"]) {
    await conexion.selectOption(tipo);
    assert.equal(await conexion.inputValue(), tipo);
  }
  assert.equal(await p.locator('#ajustes [name=llamadas]').count(),1);
  await boton(p,"Cancel").click();
  await p.keyboard.press("Escape");
  await p.locator("#estadoMcp").click();
  await boton(p,"Connect my agent").waitFor();
  const despues=await estado();
  for(const clave of ["modo","activo","perfiles","alcance_modo"]) assert.deepEqual(despues[clave],antes[clave]);
});

test("La aprobación y el sello cruzan idiomas sin traducir lo acordado ni autorizar una ejecución",async t=>{
  const {cliente} = await import("./cliente-mcp.mjs");
  const {seleccionado, identidad} = await import("./contratos-ayudas.mjs");
  const ruta=join(await proyecto(t),"guardar.filum");
  await writeFile(ruta,JSON.stringify({formato:7,id:"prueba",pasos:[paso],conexiones:[]}));
  const {pagina:p,url}=await abrir(t,ruta,"/",{locale:"en"});
  p.setDefaultTimeout(6500);
  await p.locator(".nodo[data-paso=guardar]").click();
  const call=await cliente(url);
  const actual=await seleccionado(call,"guardar");
  const contenido={cambio:"Confirmar con «Guardado»",conservar:"No cambiar el texto guardado.",fase:"Notas",etapa:"Guardar",criterios:["Mostrar «Guardado» una sola vez."]};
  await call("proponer_contrato", {...identidad(actual),operacion:"guardar-nota",contenido});
  const ficha=p.getByRole("article",{name:"Contract · "+contenido.cambio});
  await ficha.getByText("Draft · r1").waitFor();
  const revisar=async () => JSON.parse(await call("revisar_contrato",{
    ...identidad(await seleccionado(call,"guardar")),contrato_id:"guardar-nota",revision:1
  }));
  const borrador=await revisar();
  assert.equal(borrador.control.autoriza_ejecucion,false);
  assert.match(borrador.control.instruccion,/Review for approval/);
  await boton(ficha,"Review for approval").click();
  const aprobar=boton(ficha,"Approve r1");
  await aprobar.waitFor();
  if(process.env.FILUM_CAPTURA) await p.screenshot({animations:"disabled",path:join(process.env.FILUM_CAPTURA,"approval-en.png")});
  await aprobar.click();
  await ficha.getByText("Approved · awaiting implementation · r1").waitFor();
  await boton(p,"Save").click();
  await boton(p,"Saved").waitFor();
  const bytes = await readFile(ruta,"utf8"), doc=JSON.parse(bytes);
  assert.equal(doc.contratos[0].revisiones[0].sello,borrador.sha256);
  assert.ok(!doc.ejecuciones?.length);
  assert.ok(bytes.includes(contenido.criterios[0]));
  await cambiar(p,"es");
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const acuerdo=await revisar();
  assert.equal(acuerdo.aprobada,true);
  assert.equal(acuerdo.sha256,borrador.sha256);
  assert.equal(acuerdo.texto,borrador.texto);
  assert.equal(await readFile(ruta,"utf8"),bytes);
});

test("El MCP y sus 20 herramientas siguen el idioma de la vista sin cambiar la versión del dibujo",async t=>{
  const {cliente}=await import("./cliente-mcp.mjs");
  const {seleccionado}=await import("./contratos-ayudas.mjs");
  const archivo=join(await proyecto(t),"work.filum");
  const original=JSON.stringify({formato:7,id:"prueba",pasos:[paso],conexiones:[]});
  await writeFile(archivo,original);
  const {pagina:p,url}=await abrir(t,archivo,"/",{locale:"en-US"});
  p.setDefaultTimeout(5500);
  await p.locator(".nodo[data-paso=guardar]").click();
  await p.getByText("MCP board · work.filum",{exact:true}).waitFor();
  const call=await cliente(url);
  const leer=async (consulta={})=>JSON.parse(await call("contexto",consulta));
  const inicial=await seleccionado(call,"guardar");
  if (process.env.FILUM_CAPTURA) await writeFile(join(process.env.FILUM_CAPTURA,"mcp-en.json"),JSON.stringify(call.herramientas,null,2));
  assert.equal(inicial.idioma,"en");
  comprobarInicio(call.instrucciones, "human approval");
  const guia=JSON.parse(await call("capacidades"));
  assert.equal(guia.idioma,"en");
  assert.match(guia.guia.trabajar,/approval/);
  for(const alcance of [undefined,"orientacion","historial","cambio"]) {
    const v=await leer({alcance});
    assert.equal(v.idioma,"en");
    assert.match(v.instruccion_idioma,/English/);
    assert.equal(v.version,inicial.version);
  }
  const solicitud=await leer({alcance:"cambio",peticion:"Keep ‘Guardar’ as the label"});
  assert.equal(solicitud.guia_chat.autoriza_ejecucion,false);
  assert.equal(solicitud.guia_chat.argumentos.contenido.cambio,"Keep ‘Guardar’ as the label");
  assert.equal(solicitud.guia_chat.argumentos.contenido.fase,"Board change");
  assert.match(solicitud.guia_chat.instruccion,/ask/);
  assert.equal(solicitud.origen.nombre,"Guardar");
  await cambiar(p,"es");
  let v;
  for (let i=0;i<50;i++) {
    v=await leer({alcance:"orientacion"});
    if (v.idioma==="es") break;
    await new Promise(resolve=>setTimeout(resolve,55));
  }
  assert.equal(v.idioma,"es");
  assert.equal(v.version,inicial.version);
  assert.equal(v.sesion,inicial.sesion);
  assert.equal(v.seleccion,"guardar");
  const es=await cliente(url);
  comprobarInicio(es.instrucciones, "aprobación humana");
  const herramientas = (c) => c.herramientas.slice().sort((a,b)=>a.name.localeCompare(b.name));
  assert.equal(es.herramientas.length,20);
  const descripciones = x => Object.entries(x).flatMap(([k,v]) =>
    k === "description" ? [v] : v && typeof v === "object" ? descripciones(v) : []);
  for(const [i,tool] of herramientas(es).entries()) {
    const en=herramientas(call)[i];
    const ingles=descripciones(en), original=descripciones(tool);
    assert.equal(ingles.length,original.length);
    for (const [i,frase] of original.entries()) assert.notEqual(ingles[i],frase,tool.name+" · "+frase);
    const esquema = x => JSON.parse(JSON.stringify(x,(k,v)=>k==="description"? undefined : v));
    assert.deepEqual(esquema(en),esquema(tool));
  }
  assert.equal(await readFile(archivo,"utf8"),original);
});

test("Un lote por MCP conserva las referencias al cambiar el idioma de la pizarra",async t=>{
  const {cliente}=await import("./cliente-mcp.mjs");
  const repo=await proyecto(t);
  const archivo=join(repo,"example.filum");
  const original=JSON.stringify({formato:7,id:"ejemplo",pasos:[],conexiones:[]});
  await writeFile(archivo,original);
  await writeFile(join(repo,"saludo.ts"),'export const mensaje="Buenos días";\n');
  const {pagina:p,url}=await abrir(t,archivo,"/",{locale:"en-US"});
  await p.getByText("MCP board · example.filum",{exact:true}).waitFor();
  const f=await cliente(url,null,{autorizar:false});
  const {id}=JSON.parse(await f("capacidades"));
  assert.ok((await p.request.post(url+"/api/conexion/clientes",{data:{id,permiso:"trabajar"}})).ok());
  const lote=async compacto=>JSON.parse(await f("mapear_repo",{compacto}));
  const {createHash}=await import("node:crypto");
  const seccion=async (batch,nombre)=>{
    const {paginas,sha256}=batch.secciones[nombre];
    assert.ok(paginas>1);
    let texto="";
    for(let numero=1;numero<=paginas;numero++){
      const respuesta=JSON.parse(await f("mapear_repo",{pagina:{lectura_id:batch.lectura.id,seccion:nombre,numero}}));
      assert.equal(respuesta.numero,numero);
      assert.equal(respuesta.siguiente,numero===paginas?null:numero+1);
      texto+=respuesta.texto;
    }
    assert.equal(createHash("sha256").update(texto).digest("hex"),sha256);
    return texto;
  };
  const primero=await lote(true);
  assert.equal(primero.idioma,"en");
  assert.match(primero.instruccion_idioma,/in English/);
  assert.ok(primero.lectura.fuentes["saludo.ts"]);
  assert.match(primero.consulta,/Follow siguiente/);
  assert.match(primero.lectura.instruccion,/Use leer_fuente_mapa/);
  assert.match(primero.encargo,/Read the sources/);
  const skill=await seccion(primero,"guia");
  const formato=await seccion(primero,"formato");
  assert.match(skill,/## Action algorithm/);
  assert.match(formato,/### Depth batch/);
  const completo=await lote(false);
  assert.equal(completo.skill,skill);
  assert.equal(completo.formato,formato);
  assert.equal(completo.idioma,"en");
  assert.equal(completo.lote_id,primero.lote_id);
  await cambiar(p,"es");
  await p.getByText("Pizarra MCP · example.filum",{exact:true}).waitFor();
  let ultimo;
  for (let intento=0;intento<10;intento++){
    ultimo=await lote(true);
    if(ultimo.idioma==="es")break;
    await new Promise(r=>setTimeout(r,100));
  }
  assert.equal(ultimo.idioma,"es");
  assert.match(ultimo.instruccion_idioma,/en español/);
  assert.match(ultimo.encargo,/Lee las fuentes/);
  assert.notEqual(ultimo.secciones.guia.sha256,primero.secciones.guia.sha256);
  assert.match(await seccion(ultimo,"guia"),/## Algoritmo por acción/);
  assert.match(await seccion(ultimo,"formato"),/### Lote de profundidad/);
  assert.equal(ultimo.lote_id,primero.lote_id);
  assert.equal(ultimo.version,primero.version);
  assert.deepEqual(ultimo.lectura.fuentes,primero.lectura.fuentes);
  assert.equal(await readFile(archivo,"utf8"),original);
});

function comprobarInicio(instrucciones, aprobacion) {
  const inicio = Array.from(instrucciones).slice(0, 512).join("");
  for (const clave of ["MCP", "contexto", "proponer_contrato", "retomar", aprobacion, "Computer Use"])
    assert.ok(inicio.includes(clave), clave);
}

test("Una revisión histórica conserva la referencia original con la etiqueta traducida", async t => {
  const repo = await proyecto(t);
  const head = git(repo, "rev-parse", "HEAD");
  git(repo, "switch", "--detach", "--quiet", head);
  const { pagina:p, url } = await abrir(t, repo, "/clasico", { locale: "en-US" });
  p.setDefaultTimeout(5000);
  assert.equal(await p.locator("#rama").innerText(), "Detached HEAD · " + head);
  await p.locator("#idioma").selectOption("es");
  await boton(p,"Aprobar regla y guardar").waitFor();
  assert.equal(await p.locator("#rama").innerText(), "HEAD separado · " + head);
  const { rama } = await (await fetch(url + "/api/documentos")).json();
  assert.equal(rama, "HEAD separado · " + head);
  assert.equal(git(repo, "rev-parse", "HEAD"), head);
});

test("English practice under a home with an empty .git keeps the selected step and a private repository", async t => {
  const home = await carpetaTemporal(t, "filum-home-");
  const parent = join(home, "My Documents");
  await mkdir(parent);
  await mkdir(join(home, ".git"));
  const { pagina:p, url } = await abrir(t, ["--practica",parent], "/", { locale:"en-GB" });
  p.setDefaultTimeout(5000);
  await p.getByRole("heading", {name:"Is it complete?"}).first().waitFor();
  const {repo} = await (await fetch(url + "/api/documentos")).json();
  assert.equal(git(repo,"remote"), "");
  assert.equal(git(repo,"branch","--show-current"), "main");
  const { cliente } = await import("./cliente-mcp.mjs");
  const leer = await cliente(url);
  const contexto = JSON.parse(await leer("contexto",{alcance:"orientacion"}));
  assert.equal(contexto.idioma,"en");
  assert.equal(contexto.seleccion,"datos");
  await boton(p,"Save").click();
  await boton(p,"Saved").waitFor();
  const file = join(repo,"order.filum");
  const doc = await readFile(file,"utf8");
  assert.equal(JSON.parse(doc).pasos.find(p => p.id === "datos").nombre, "Is it complete?");
  await cambiar(p,"es");
  await boton(p,"Guardado").waitFor();
  assert.equal(await readFile(file,"utf8"),doc);
});

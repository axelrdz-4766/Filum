import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {dirname,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import test from "node:test";
import {abrir,proyecto} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";

test("C-121 · Sin Git se puede leer una pizarra fuera del repositorio", async t=>{
  const carpeta=dirname(await proyecto(t));
  const archivo=join(carpeta,"Reservar.filum");
  const bytes=await readFile("metodo/evaluacion/cine/Reservar.filum");
  await writeFile(archivo,bytes);
  const {pagina:p}=await abrir(t,archivo,"/",{}, {PATH:carpeta});
  await p.locator('[data-paso="cupo"]').click();
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(),"¿Quedan lugares?");
  assert.deepEqual(await readFile(archivo),bytes);
});

test("C-121 · Sin Git explica cómo abrir el proyecto y conserva el dibujo", async t=>{
  const repo=await proyecto(t);
  const archivo=join(repo,"cine.filum");
  const antes=JSON.stringify({id:"cine",formato:2,pasos:[],conexiones:[]});
  await writeFile(archivo,antes);
  const vacio=join(repo,"sin programas");
  await mkdir(vacio);
  const {pagina:p,url}=await abrir(t,repo,"/",{}, {PATH:vacio});
  p.setDefaultTimeout(6500);
  const error=p.getByRole("alert").filter({hasText:/Git/});
  await error.waitFor();
  assert.match(await error.innerText(),/reinicia Filum/);
  assert.equal(await p.getByRole("button",{name:"Crear documento"}).count(),0);
  assert.equal(await p.getByRole("button",{name:"Dibujar sin guardar"}).count(),0);
  await p.getByRole("button",{name:"Reintentar"}).click();
  await error.waitFor();
  const r=await fetch(url+"/api/documentos/guardar",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({rama:"Archivo local",nombre:"cine.filum",base:antes,documento:{...JSON.parse(antes),formato:7}})});
  assert.match(await r.text(),/Git/);
  assert.equal(r.ok,false);
  assert.equal(await readFile(archivo,"utf8"),antes);
});

test("C-121 · Después de una interrupción se puede reintentar en la misma ventana",async t=>{
  const repo=await proyecto(t);
  await writeFile(join(repo,"cine.filum"),JSON.stringify({id:"cine",formato:2,pasos:[],conexiones:[]}));
  const {pagina:p}=await abrir(t,repo,"/");
  p.setDefaultTimeout(6500);
  await p.getByText("Pizarra MCP · cine.filum").waitFor();
  await p.route("**/api/documentos",r=>r.abort(),{times:1});
  await p.reload();
  await p.getByRole("alert").filter({hasText:/carpeta/}).waitFor();
  await p.getByRole("button",{name:"Reintentar"}).press("Enter");
  await p.getByText("Pizarra MCP · cine.filum").waitFor();
  assert.equal(await p.getByRole("button",{name:"Reintentar"}).count(),0);
});

test("Inicio web, recientes por carpeta y última actividad confirmada",async t=>{
  const repo=await proyecto(t);
  for(const id of ["uno","dos"])await writeFile(join(repo,id+".filum"),JSON.stringify({id,formato:2,pasos:[],conexiones:[]}));
  const {url,pagina:p}=await abrir(t,repo,"/");
  await p.getByRole("button",{name:"uno.filum",exact:true}).waitFor();
  if(process.env.FILUM_CAPTURAS)await p.screenshot({path:join(process.env.FILUM_CAPTURAS,"inicio-web.png")});
  await p.getByRole("button",{name:"uno.filum",exact:true}).click();
  await p.getByText(/Pizarra MCP/).waitFor();
  await p.locator("#estadoMcp").click();
  await p.getByText(/Aún no ha recibido/).waitFor();
  await p.keyboard.press("Escape");
  const call=await cliente(url);
  const {codigo}=JSON.parse(await call("capacidades"));
  const contexto=JSON.parse(await call("contexto",{alcance:"orientacion"}));
  assert.equal(contexto.documento_id,"uno");
  await p.locator("#estadoMcp").click();
  const chat=p.locator("#clientesMcp article").filter({hasText:codigo});
  const actividad=chat.getByText("Actividad reciente",{exact:true});
  await actividad.waitFor();
  assert.match(await actividad.getAttribute("title"),/^Última consulta hace \d+ s$/);
  assert.ok(await p.locator("#actividadMcp").isHidden());
  await p.keyboard.press("Escape");
  await p.reload();
  await p.locator("#archivos [data-reciente]").waitFor();
  assert.equal(await p.locator("#archivos button").first().textContent(),"uno.filum");
});

test("El inicio de escritorio distingue los cuatro gestos y permite retomar un reciente",async t=>{
  const {pagina:p}=await abrir(t,await proyecto(t),"/");
  await p.addInitScript(()=>{
    window.peticiones=[];
    window.__TAURI__={core:{invoke:async (op,args)=>{
      if(op==="conexion")return {url:"http://localhost/mcp",recientes:[{op:"reciente:x",nombre:"Reservar.filum",ubicacion:"\\\\?\\C:\\Users\\Prueba\\Documents\\Prueba Filum\\Edición local\\Filum\\Ejemplos"}]};
      window.peticiones.push(args.op);
    }}};
  });
  await p.setViewportSize({width:680,height:530});
  await p.goto(pathToFileURL(resolve("escritorio/inicio/index.html")).href);
  const reciente=p.getByText("Reservar.filum");
  await reciente.waitFor();
  assert.equal(await p.locator("#lista button").getAttribute("title"),"C:\\Users\\Prueba\\Documents\\Prueba Filum\\Edición local\\Filum\\Ejemplos");
  assert.equal(await reciente.evaluate(e=>{
    const texto=document.createRange();
    texto.selectNodeContents(e.firstChild);
    return texto.getClientRects().length;
  }),1);
  if(process.env.FILUM_CAPTURAS)await p.screenshot({path:join(process.env.FILUM_CAPTURAS,"inicio-nativo.png")});
  for(const op of ["nuevo","archivo","carpeta","libre","ejemplo","reciente:x"])await p.locator('[data-op="'+op+'"]').click();
  await p.getByText("Practicar un cambio con código").click();
  await p.getByRole("button",{name:"Elegir carpeta y crear la práctica"}).click();
  assert.deepEqual(await p.evaluate(()=>window.peticiones),["nuevo","archivo","carpeta","libre","ejemplo","reciente:x","practica"]);
});

for(const [idioma,fallo] of [["es","No se pudo iniciar Git para crear la práctica."],["en","Could not start Git to create the practice project."]]){
  test("Inicio de escritorio · el error de la práctica se ve junto al botón ("+idioma+")",async t=>{
    const {pagina:p}=await abrir(t,await proyecto(t),"/");
    await p.setViewportSize({width:680,height:530});
    await p.addInitScript(({idioma,fallo})=>{
      let fallar=true;
      const recientes=Array.from({length:6},(_,i)=>({nombre:i+".filum",ubicacion:"/project",op:"reciente:"+i}));
      window.__TAURI__={core:{invoke:async (op,datos)=>{
        if(op==="conexion")return {idioma,recientes,url:"http://localhost:49103/mcp",ocupado:4371};
        if(datos.op==="practica" && datos.idioma===idioma && fallar){fallar=false;throw fallo;}
      }}};
    },{idioma,fallo});
    await p.goto(pathToFileURL(resolve("escritorio/inicio/index.html")).href);
    await p.getByText("5.filum").waitFor();
    await p.locator(".practica summary").click();
    const iniciar=p.locator("[data-op=practica]");
    await iniciar.click();
    const mensaje=p.getByText(fallo,{exact:true});
    await mensaje.waitFor({timeout:2500});
    const visible=n=>n.evaluate(e=>e.getBoundingClientRect().top>=0 && e.getBoundingClientRect().bottom<=innerHeight);
    assert.ok(await visible(mensaje), "No se debe buscar el error debajo de los recientes");
    assert.ok(await visible(iniciar));
    await p.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await p.getByRole("status").filter({hasText:/49103/}).waitFor({timeout:2500});
    assert.equal(await p.getByRole("alert").textContent(),fallo);
    await iniciar.click();
    await mensaje.waitFor({state:"detached",timeout:2500});
  });
}

test("Inicio de escritorio · al fallar el idioma conserva la opción y permite reintentar aunque el puerto cambie",async t=>{
  const {pagina:p}=await abrir(t,await proyecto(t),"/");
  await p.setViewportSize({width:390,height:530});
  await p.addInitScript(()=>{
    let idioma="en",fallar=true;
    window.__TAURI__={core:{invoke:async (op,datos)=>{
      if(op==="conexion")return {idioma,recientes:[],url:"http://localhost:49103/mcp",ocupado:4371};
      if(op==="elegir_idioma"){
        if(fallar){fallar=false;throw "error";}
        idioma=datos.preferencia;
      }
    }}};
  });
  await p.goto(pathToFileURL(resolve("escritorio/inicio/index.html")).href);
  await p.getByText("Open folder").waitFor();
  const selector=p.getByRole("combobox");
  await selector.selectOption("es");
  await p.waitForFunction(()=>!document.querySelector("#idioma").disabled);
  assert.equal(await selector.inputValue(),"en");
  const aviso=p.getByRole("alert");
  assert.equal(await aviso.textContent({timeout:2000}),"Could not save the language.");
  assert.ok(await aviso.evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight));
  await selector.selectOption("es");
  await p.getByText("Abrir carpeta").waitFor();
  assert.equal(await aviso.isVisible(),false);
  assert.equal(await selector.inputValue(),"es");
});

test("La selección encabeza el panel. Los tres tamaños móviles no editan el archivo",async t=>{
  const {mapaHistorico}=await import("./mapas-historicos.mjs");
  const {readFile}=await import("node:fs/promises");
  const repo=await proyecto(t),archivo=join(repo,"ejemplo.filum"),base=mapaHistorico();
  await writeFile(archivo,base);
  const {pagina:p}=await abrir(t,archivo,"/",{viewport:{width:390,height:850}});
  const campo=p.getByRole("searchbox");
  await campo.fill("¿Hay una sesión compartida vigente?");await campo.press("Enter");
  const seleccionado=p.locator('[data-paso="vigencia-sesion"][aria-pressed=true]');
  await seleccionado.waitFor();
  const panel=p.locator("#detalles-diseno");
  assert.equal(await panel.locator("section").first().getAttribute("aria-label"),"Decisión del flujo");
  const alturas=[];
  for(const name of ["Compacto","Medio","Ampliado"]){
    await p.getByRole("button",{name,exact:true}).click();
    alturas.push((await panel.boundingBox()).height);
    assert.equal(await seleccionado.count(),1);
  }
  assert.ok(alturas[0]<alturas[1] && alturas[1]<alturas[2],alturas.join());
  await p.getByText("Medio",{exact:true}).click();
  const z=await p.locator(".zoom").boundingBox(), s=await p.locator(".papel .scroll").boundingBox();
  assert.ok(z.y>=s.y+s.height-2);
  if(process.env.FILUM_CAPTURAS)await p.screenshot({path:join(process.env.FILUM_CAPTURAS,"panel-390.png")});
  assert.deepEqual(await readFile(archivo),base);
});

test("Explorar una carpeta prepara el dibujo y espera un gesto explícito para mapear",async t=>{
  const repo=await proyecto(t);
  const {pagina:p}=await abrir(t,repo,"/");
  const llamadas=[];
  p.on("request",r=>{if(r.url().endsWith("/api/mapa/iniciar")||r.url().endsWith("/api/documentos/guardar"))llamadas.push(r.url());});
  await p.getByText("Explorar esta carpeta",{exact:true}).click();
  await p.getByText("Pizarra MCP · mapa-del-repo.filum").waitFor();
  assert.ok(await p.locator("#mapear").isEnabled());
  assert.deepEqual(llamadas,[]);
});

test("The English sample opens without Git, keeps both outcomes and leaves the file alone", async t=>{
  const dir=dirname(await proyecto(t));
  const file=join(dir,"Book.filum");
  const source=await readFile("metodo/evaluacion/cine/Book.filum");
  await writeFile(file,source);
  const {pagina:p,url}=await abrir(t,file,"/",{locale:"en-CA"},{PATH:dir});
  await p.locator("#rama").waitFor();
  assert.equal(await p.locator("#rama").innerText(), "Local file");
  await p.locator('[data-paso="cupo"]').click();
  assert.equal(await p.getByLabel("Step name").inputValue(),"Are seats available?");
  const call=await cliente(url);
  const context=JSON.parse(await call("contexto"));
  assert.equal(context.idioma,"en");
  assert.deepEqual(context.documento.conexiones.filter(x=>x.desde==="cupo").map(x=>x.etiqueta).sort(),["No","Yes"]);
  assert.deepEqual(await readFile(file),source);
});

test("Una carpeta .git vacía lejana no impide abrir el ejemplo descargado", async t => {
  const raiz = dirname(await proyecto(t));
  const carpeta = join(raiz, "Filum", "Examples");
  await mkdir(carpeta, { recursive: true });
  const archivo = join(carpeta, "Book.filum");
  const bytes = await readFile("metodo/evaluacion/cine/Book.filum");
  await writeFile(archivo, bytes);
  await mkdir(join(raiz, ".git"));
  const { pagina: p, url } = await abrir(t, archivo, "/", { locale: "en-US" });
  p.setDefaultTimeout(5000);
  await p.locator('[data-paso="cupo"]').waitFor();
  assert.equal(await p.locator("#rama").innerText(), "Local file");
  assert.ok(await p.locator("#mapear").isHidden());
  await p.locator("#configuracion").click();
  await p.locator("#idioma").selectOption("es");
  await p.waitForFunction(() => document.querySelector("#rama").textContent === "Archivo local");
  assert.equal((await (await fetch(url + "/api/documentos")).json()).rama, "Archivo local");
  assert.deepEqual(await readFile(archivo), bytes);
});

test("Una carpeta .git dañada sigue impidiendo el guardado local", async t => {
  const raiz = dirname(await proyecto(t));
  const carpeta = join(raiz, "Ejemplos");
  await mkdir(carpeta);
  const archivo = join(carpeta, "Book.filum");
  const bytes = await readFile("metodo/evaluacion/cine/Book.filum", "utf8");
  await writeFile(archivo, bytes);
  await mkdir(join(raiz, ".git"));
  await writeFile(join(raiz, ".git", "HEAD"), "incomplete");
  const { url } = await abrir(t, archivo, "/", { locale: "en-US" });
  const result = await fetch(url + "/api/documentos/guardar", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({rama:"Archivo local",nombre:"Book.filum",base:bytes,documento:JSON.parse(bytes)}),
  });
  assert.match(await result.text(), /Git/);
  assert.equal(result.ok, false);
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

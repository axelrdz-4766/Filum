// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { setTimeout as esperar } from "node:timers/promises";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

async function abrirCopia(t, origen = "completo") {
  const repo = await proyecto(t);
  const bytes = mapaHistorico(origen, repo);
  const { mapa } = JSON.parse(bytes);
  const archivo = join(repo, "heredado.filum");
  await writeFile(archivo, bytes);
  const vecino = join(repo, "vecino.filum");
  const antes = Buffer.from(JSON.stringify({ formato: 2, id: "vecino", pasos: [], conexiones: [] }));
  await writeFile(vecino, antes);
  async function comprobarArchivos() {
    assert.deepEqual(await readFile(archivo), bytes);
    assert.deepEqual(await readFile(vecino), antes);
  }
  const taller = await abrir(t, archivo, "/");
  await taller.pagina.getByText("Pizarra MCP · heredado.filum", { exact: true }).waitFor();
  return { ...taller, repo, mapa, comprobarArchivos };
}

test("C-023 · la etiqueta, el participante y la fuente coinciden al explorar tres acciones vía MCP", async t => {
  const { pagina, url, mapa, comprobarArchivos } = await abrirCopia(t);
  const call = await cliente(url);
  const contexto = async () => JSON.parse(await call("contexto"));
  const nivel = async (id, paso) => {
    for (let i = 0; i < 60; i++) {
      const vista = await contexto();
      if (vista.nivel?.id === id && (!paso || vista.elemento?.id === paso)) return vista;
      await esperar(75);
    }
    assert.fail("La pizarra no confirmó " + [id, paso].filter(Boolean).join(" / "));
  };
  const mostrar = async (texto, id, paso) => {
    const c = await contexto();
    const respuesta = JSON.parse(await call("mostrar_flujo", {
      documento_id: c.documento.id, version: c.version, consulta: texto,
    }));
    assert.equal(respuesta.estado, "navegacion_solicitada", texto);
    assert.equal(respuesta.accion_id, id);
    return nivel(id, paso);
  };
  const lectura = pagina.getByRole("region", { name: "Quién hace qué" });
  const casos = [
    ["Actualizar mapa", "actualizar", "Mostrar el motivo y habilitar Actualizar mapa", "avisar-fallo", "estadoMapa(d, mensaje, false)", "error"],
    ["Guardar", "guardar-documento", "Confirmar documento guardado", "confirmar", "Documento guardado.", "efecto"],
    ["Recibir un dibujo de Codex", "presentar-intervencion", "Mostrar el trazo", "trazar", "dibujarCambio(idTrazo", "efecto"],
  ];
  for (const [consulta, id, rotulo, paso, instruccion, clase] of casos) {
    const abierta = await mostrar(consulta, id);
    assert.deepEqual(abierta.lectura.map(p => p.id), mapa.acciones[id].flujo.lectura);
    assert.deepEqual(await lectura.locator("ol button strong").allTextContents(), abierta.lectura.map(p => p.actor));
    assert.deepEqual(await lectura.locator("ol button span").allTextContents(), abierta.lectura.map(p => p.nombre));
    const seleccion = await mostrar(rotulo, id, paso);
    const { detalle } = JSON.parse(await call("detalle_mapa", {
      documento_id: seleccion.documento.id, version: seleccion.version, elemento_id: seleccion.elemento.id,
    }));
    assert.equal(detalle.nombre, rotulo);
    assert.ok(detalle.actor);
    assert.ok(detalle.desenlaces.some(d => d.clase === clase && d.paso === paso));
    const ficha = pagina.getByRole("region", { name: "Resultado del flujo" });
    await ficha.getByRole("heading", { name: rotulo, exact: true }).waitFor();
    const f = detalle.fuentes[0];
    assert.ok(f.simbolo);
    await ficha.getByRole("button", { name: f.ruta + ":" + f.linea, exact: true }).click();
    await ficha.locator(".linea-citada").filter({ hasText: instruccion }).waitFor();
    assert.equal(await ficha.getByText("La copia actual difiere de la fuente registrada.").count(), 0);
    t.diagnostic([consulta, detalle.actor, rotulo, f.simbolo, f.ruta + ":" + f.linea].join(" · "));
  }

  await mostrar("Actualizar mapa", "actualizar");
  const avance = await mostrar("Consultar el avance", "avance");
  assert.ok(avance.lectura.some(p => p.fuentes.some(f => f.simbolo === "seguirMapa")));
  const ruta = pagina.getByRole("navigation", { name: "Ruta del mapa" });
  await ruta.getByRole("button", { name: "Actualizar mapa", exact: true }).waitFor();
  const igual = avance.desenlaces.find(d => d.paso === "mismo-mapa");
  assert.equal(igual.clase, "sin_cambio");
  await lectura.getByText(/^Desenlaces/).click();
  await lectura.getByRole("button", { name: "Conservar el dibujo sin pedir que se guarde", exact: true }).click();
  await nivel("avance", "mismo-mapa");
  const resultado = pagina.getByRole("region", { name: "Resultado del flujo" });
  const f = igual.fuentes[0];
  await resultado.getByRole("button", { name: f.ruta + ":" + f.linea, exact: true }).click();
  await resultado.locator(".linea-citada").filter({ hasText: "estable(d.mapa) === estable(nuevo)" }).waitFor();
  let solicitudes=0;
  pagina.on("request",r=>{ if(r.url().endsWith("/api/mapa/iniciar"))solicitudes++; });
  for (const width of [320, 390]) {
    await pagina.setViewportSize({ width, height: 844 });
    for (const name of ["Ver flujo de Actualizar mapa", "Actualizar mapa", "Guardar"]) {
      const caja = await pagina.getByRole("banner").getByRole("button", { name, exact: true }).boundingBox();
      assert.ok(caja && caja.x >= 0 && caja.x + caja.width <= width, name + " a " + width + " px");
    }
    const boton=pagina.getByRole("banner").getByRole("button",{name:"Ver flujo de Actualizar mapa",exact:true});
    await boton.click();
    await nivel("actualizar");
    await pagina.locator("#estadoBeta").filter({hasText:"Flujo de Actualizar mapa"}).waitFor();
    await pagina.waitForFunction(()=>
      document.querySelector('.papel[data-disposicion=elk] [data-trayecto="alternativa"]') &&
      parseInt(document.querySelector(".zoom [title='Restablecer zoom']").textContent,10)>=85);
    if(process.env.FILUM_CAPTURAS)await pagina.screenshot({path:join(process.env.FILUM_CAPTURAS,"flujo-"+width+".png")});
    assert.equal(solicitudes,0);
  }
  await comprobarArchivos();
});

test("C-023 · el fallo de inicio real habilita el botón y una entrega equivalente conserva el guardado", async t => {
  const { pagina, repo, url, comprobarArchivos } = await abrirCopia(t);
  const boton = pagina.getByRole("button", { name: "Actualizar mapa", exact: true });
  const aviso = pagina.locator("#estadoBeta");
  git(repo, "switch", "-qc", "otra-rama");
  const respuesta = pagina.waitForResponse(r => r.url().endsWith("/api/mapa/iniciar"));
  await boton.click();
  assert.equal((await respuesta).status(), 409);
  await aviso.filter({ hasText: /Ahora estás en otra-rama/ }).waitFor();
  assert.ok(await boton.isEnabled());
  assert.equal(await pagina.locator("#estadoMapa").textContent(), await aviso.textContent());
  git(repo, "switch", "-q", "main");

  // El productor entrega la misma revisión al consumidor HTTP real del navegador.
  const lectura = await fetch(url + "/api/documentos/abrir", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ nombre: "heredado.filum", rama: "main" }),
  });
  assert.ok(lectura.ok);
  const { documento } = await lectura.json();
  await pagina.reload();
  await pagina.getByText("Documento abierto.", { exact: true }).waitFor();
  await pagina.route("**/api/mapa/iniciar", r => r.fulfill({
    json: { estado: "listo", revision: "prueba-equivalente", mapa: documento.mapa },
  }));
  await boton.click();
  await pagina.locator("#estadoMapa").getByText("Mapa disponible", { exact: true }).waitFor();
  assert.ok(await boton.isEnabled());
  // El aviso transitorio de guardado se produciría en la misma llamada si cambiase el contenido.
  assert.equal(await aviso.textContent(), "Documento abierto.");
  assert.equal(await pagina.locator(".trazo-codex").count(), 0);
  await comprobarArchivos();
});

test("C-027 · evidencia, inspección y rama confirmada en el navegador", async t => {
  const { pagina, url, comprobarArchivos } = await abrirCopia(t);
  const call = await cliente(url);
  const contexto = () => call("contexto").then(JSON.parse);
  const objetivo = async (herramienta, args) => {
    const v = await contexto();
    return JSON.parse(await call(herramienta, {documento_id:v.documento.id, version:v.version, ...args}));
  };
  const esperarVista = async predicado => {
    for (let i = 0; i < 70; i++) {
      const v = await contexto();
      if (predicado(v)) return v;
      await esperar(70);
    }
    assert.fail("El navegador no confirmó la vista esperada");
  };
  const escrituras = [];
  pagina.on("request", r => {
    if (/\/api\/(documentos\/guardar|mapa\/iniciar)$/.test(r.url())) escrituras.push(r.url());
  });
  const antes = await contexto();
  for (const [consulta, accion] of [["Actualizar el mapa","actualizar"],["GET /api/mapa/estado","avance"],["/api/mapa/estado","avance"]]) {
    const lectura = await objetivo("buscar_en_mapa",{consulta});
    assert.equal(lectura.resultados[0].destino.accion_id, accion);
    assert.ok(lectura.resultados[0].fuentes.length);
    assert.equal(lectura.version_fuentes, antes.version_fuentes);
  }
  assert.deepEqual((await contexto()).nivel, antes.nivel);
  await pagina.emulateMedia({reducedMotion:"reduce"});
  for (const [width,nombre,id] of [[320,"Guardar","guardar-documento"],[390,"Documentos","alternar-documentos"],[1100,"Actualizar mapa","actualizar"]]) {
    await pagina.setViewportSize({width, height:844});
    const modo = pagina.locator("#inspeccionar");
    await modo.press("Enter");
    const inspeccion = pagina.getByRole("button",{name:"Ver flujo de " + nombre,exact:true});
    const rect = await inspeccion.boundingBox();
    assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width);
    await inspeccion.press("Enter");
    await esperarVista(v => v.nivel?.id === id && v.resaltado?.accion_id === id);
    assert.equal(await modo.getAttribute("aria-pressed"), "false");
  }
  await pagina.locator("#inspeccionar").press("Enter");
  await pagina.keyboard.press("Escape");
  assert.equal(await pagina.locator("#inspeccionar").evaluate(e => document.activeElement === e), true);
  const titulo = "Conservar el dibujo sin pedir que se guarde";
  const args = {consulta:"avance",accion_id:"avance",relaciones:["contenido-igual"]};
  const invalida = await contexto();
  await assert.rejects(call("mostrar_flujo",{documento_id:invalida.documento.id, version:"otra",...args}));
  await assert.rejects(objetivo("mostrar_flujo",{...args,relaciones:["contenido-igual","consulta-fallida"]}));
  const lectura = await objetivo("buscar_en_mapa",{consulta:"avance",accion_id:"avance"});
  assert.ok(lectura.resultados[0].desenlaces.some(d => d.clase === "sin_cambio"));
  await objetivo("mostrar_flujo",args);
  const rama = await esperarVista(v => v.elemento?.id === "mismo-mapa");
  assert.deepEqual(rama.resaltado, {accion_id:"avance", pasos:["comparar-contenido","mismo-mapa"],relaciones:["contenido-igual"]});
  await pagina.locator('[data-paso="comparar-contenido"].resaltado').waitFor();
  await pagina.locator('[data-conexion="mapa:relacion:contenido-igual"].resaltado').waitFor();
  await pagina.waitForFunction(() => {
    const papel = document.querySelector(".editor-nivel .papel .scroll")?.getBoundingClientRect();
    const figuras = document.querySelectorAll(".editor-nivel .papel button.resaltado");
    return papel && figuras.length === 3 && Array.from(figuras).every(figura => {
      const caja = figura.getBoundingClientRect();
      return caja.left >= papel.left - 1 && caja.right <= papel.right + 1 &&
        caja.top >= papel.top - 1 && caja.bottom <= papel.bottom + 1;
    });
  });
  const ficha = pagina.getByRole("region",{name:"Resultado del flujo"});
  await ficha.getByRole("heading",{name:titulo}).waitFor();
  const detalle = await objetivo("detalle_mapa",{elemento_id:"mismo-mapa"});
  const f = detalle.detalle.fuentes[0];
  await ficha.getByRole("button",{name:f.ruta + ":" + f.linea,exact:true}).click();
  await ficha.locator(".linea-citada").filter({hasText:"estable(d.mapa) === estable(nuevo)"}).waitFor();
  await pagina.keyboard.press("Escape");
  await esperarVista(v => !v.resaltado);
  assert.deepEqual(escrituras, []);
  await comprobarArchivos();
});

test("C-027 · el POST puede mostrar el estado antes de la primera consulta periódica", async () => {
  for (const tipo of ["completo", "actualizar"]) {
    const {mapa} = JSON.parse(mapaHistorico(tipo));
    const {pasos, relaciones} = mapa.acciones.actualizar.flujo;
    const directa = relaciones.find(r => r.id === "misma-visita");
    assert.equal(directa.desde, "recibir-respuesta");
    assert.equal(directa.hasta, "actualizar8");
    assert.ok(directa.fuentes.length);
    assert.ok(relaciones.some(r => r.desde === "temporizador" && r.hasta === "actualizar7"));
    assert.ok(!relaciones.some(r => r.tipo === "secuencia" && r.hasta === "temporizador"));
    assert.equal(pasos.find(p => p.id === "actualizar7").accion, "avance");
  }
});

test("C-027 · acciones reservadas del mapa congelado y fuentes en su checkout", async t => {
  const {url,mapa} = await abrirCopia(t);
  const call=await cliente(url);
  const v=JSON.parse(await call("contexto"));
  for(const accion of ["consultar-registro-filum","intervenir-dibujo","deshacer-intervencion"]){
    const ficha=mapa.acciones[accion];
    const evidence=JSON.parse(await call("buscar_en_mapa",{documento_id:v.documento.id,version:v.version,consulta:accion}));
    const r=evidence.resultados[0];
    assert.equal(r.destino.accion_id,accion);
    const f=r.fuentes[0];
    const query=new URLSearchParams({ruta:f.ruta,linea:String(f.linea),huella:f.huella});
    const fuente=await fetch(url+"/api/mapa/fuente?"+query);
    assert.equal(fuente.status,200);
    const cita=await fuente.json();
    assert.ok(cita.vigente);
    const pasos=ficha.flujo?.pasos ?? [];
    t.diagnostic(JSON.stringify({accion,actor:r.actor,actores_en_pasos:[...new Set(pasos.flatMap(p=>p.actor ? [p.actor] : []))],
      decisiones:r.decisiones,desenlaces:r.desenlaces.length,secuencias:r.relaciones.length,fuente:f.ruta+":"+f.linea,
      linea:cita.lineas[f.linea-cita.primera]}));
  }
});

test("C-027 · una mención en el ejemplo reducido no implementa Guardar",async t=>{
  const {pagina,url,comprobarArchivos}=await abrirCopia(t, "actualizar");
  const call=await cliente(url);
  const v=JSON.parse(await call("contexto"));
  const q={documento_id:v.documento.id,version:v.version,consulta:"Guardar"};
  const lista=JSON.parse(await call("buscar_en_mapa",q));
  assert.ok(lista.resultados.some(r=>r.nombre === "Mostrar el mapa y ofrecer guardarlo" && r.motivo === "mención"));
  const respuesta=JSON.parse(await call("mostrar_flujo",q));
  assert.ok(["sugerencia","varias_coincidencias"].includes(respuesta.estado));
  await pagina.locator("#inspeccionar").click();
  await pagina.getByRole("button",{name:"Ver flujo de Guardar",exact:true}).click();
  await pagina.locator("#estadoBeta").getByText("Este control no tiene un flujo documentado.").waitFor();
  assert.deepEqual((JSON.parse(await call("contexto"))).nivel,v.nivel);
  await comprobarArchivos();
});

test("C-027 · Enter usa el destino inequívoco del MCP y una consulta vacía conserva el nivel", async t => {
  const {pagina,url}=await abrirCopia(t);
  const call=await cliente(url);
  const nav=pagina.getByRole("navigation",{name:"Ruta del mapa"});
  await nav.getByRole("button",{name:"Mapa del repo",exact:true}).click();
  const campo=pagina.getByRole("searchbox");
  for(const [consulta, id] of [["ACTUALIZÁR el mapa","actualizar"],["Consultar el avance","avance"],["GET /api/mapa/estado","avance"]]){
    await campo.fill(consulta);
    const lista=pagina.getByLabel("Resultados de búsqueda");
    await lista.getByRole("button").first().waitFor();
    await campo.press("Enter");
    await pagina.locator(id==="avance" ? '[data-paso="avance0"]' : '[data-paso="actualizar0"]').waitFor();
    await lista.waitFor({state:"hidden"});
    // El cliente recupera la versión publicada si la navegación alcanza al buscador.
    let q;
    for (let intento=0; intento<60 && !q; intento++) {
      const v=JSON.parse(await call("contexto"));
      if (v.nivel?.id===id) {
        try {
          q=JSON.parse(await call("buscar_en_mapa",{documento_id:v.documento.id,version:v.version,consulta}));
        } catch(error) {
          if (!String(error).includes("Consulta de nuevo el contexto del documento")) throw error;
        }
      }
      if (!q) await esperar(50);
    }
    assert.ok(q,"El MCP confirmó el nivel y su versión");
    assert.equal(q.destino.accion_id,id);
  }
  await campo.fill("");
  await campo.press("Enter");
  assert.equal(await nav.locator('[aria-current="page"]').innerText(),"Ver avanzar el reconocimiento");
});

test("C-027 · el índice usa las ediciones visibles y descarta las citas de pasos retirados", async t=>{
  const repo=await proyecto(t);
  const doc=JSON.parse(mapaHistorico("actualizar"));
  const local = (id,nombre,x)=>({id,nombre,tipo:"accion",x,y:80,regla:"Regla local",motivo:"",fuente:"",borrador:""});
  doc.niveles={"accion:avance":{pasos:[local("avance0","Leer la entrega revisada",0),local("manual","Revisar la etiqueta local",240)],conexiones:[]}};
  const archivo=join(repo,"editado.filum");
  await writeFile(archivo,JSON.stringify(doc));
  const {pagina,url}=await abrir(t,archivo,"/");
  await pagina.getByText("Pizarra MCP · editado.filum").waitFor();
  const call=await cliente(url);
  const v=JSON.parse(await call("contexto"));
  const ids={documento_id:v.documento.id,version:v.version,accion_id:"avance"};
  const leer=async consulta=>JSON.parse(await call("buscar_en_mapa",{...ids,consulta}));
  assert.equal((await leer("Leer la entrega revisada")).destino.paso_id,"avance0");
  assert.equal((await leer("Conservar el dibujo sin pedir que se guarde")).total,0);
  const nuevo=await leer("Revisar la etiqueta local");
  assert.equal(nuevo.destino.paso_id,"manual");
  assert.deepEqual(nuevo.resultados[0].fuentes,[]);
  await call("mostrar_flujo",{...ids,consulta:"Revisar la etiqueta local"});
  await pagina.locator('[data-paso="manual"].resaltado').waitFor();
});

test("C-027 · inspeccionar el botón ocupado conserva la única petición de inicio", async t => {
  const {pagina,comprobarArchivos}=await abrirCopia(t);
  let llamadas=0;
  let liberar;
  const espera=new Promise(resolve=>liberar=resolve);
  await pagina.route("**/api/mapa/iniciar",async ruta=>{
    llamadas++;
    await espera;
    await ruta.fulfill({json:{estado:"disponible"}});
  });
  try {
    await pagina.locator("#mapear").click();
    assert.ok(await pagina.locator("#mapear").isDisabled());
    await pagina.locator("#inspeccionar").click();
    await pagina.getByRole("button",{name:"Ver flujo de Actualizar mapa",exact:true}).press("Enter");
    await pagina.locator('[data-paso="actualizar0"].resaltado').waitFor();
    assert.equal(llamadas,1);
    assert.ok(await pagina.locator("#mapear").isDisabled());
    await comprobarArchivos();
  } finally {liberar();}
});

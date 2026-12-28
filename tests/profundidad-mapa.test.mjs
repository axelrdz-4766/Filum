// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {abrir, proyecto} from "./ayudas.mjs";
import {cliente} from "./cliente-mcp.mjs";
import {guardar, identidad, seleccionado} from "./contratos-ayudas.mjs";

test("C-032 · navegar, editar y conservar un contrato durante revisiones sucesivas", async t => {
  const repo = await proyecto(t);
  const dir = await mkdtemp(join(tmpdir(), "agente-mapa-"));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const archivo = join(repo,"acciones.filum");
  const inicial = JSON.stringify({id:"ensayo",formato:2,pasos:[],conexiones:[]});
  await writeFile(archivo,inicial);
  await writeFile(join(repo,"caja.ts"), "export function cobrar(disponible) { if (disponible) return 1; return consultar(); }\nexport const leer = true;\n");
  const fuente = {ruta:"caja.ts",simbolo:"cobrar",linea:1,rol:"responsable"};
  const ficha = (id,nombre,linea,simbolo) => ({id,nombre,entrada:"Solicitud",resultado:"Respuesta",decisiones:[],
    subacciones:[],certeza:"observado",fuentes:[{...fuente,linea,simbolo}]});
  const acciones={cobrar:ficha("cobrar","Cobrar",1,"cobrar"),fallar:ficha("fallar","Consultar valor",2,"leer"),leer:ficha("leer","Leer valor",2,"leer")};
  const portada={acciones,raices:Object.keys(acciones),cobertura:{"caja.ts":"Servicio de caja"},
    responsabilidades:[{id:"caja",nombre:"Caja",proposito:"Operar la caja",acciones:Object.keys(acciones)}]};
  const decision={id:"hay",nombre:"¿Disponible?",regla:"La caja comprueba disponible",tipo:"decision",actor:"Caja",fuentes:[fuente]};
  const resultado={id:"pagado",nombre:"Entregar importe",tipo:"resultado",actor:"Caja",fuentes:[fuente]};
  const lotes = {
    fuentes:portada,
    cobrar:{acciones:{cobrar:{decisiones:["Disponible"],profundidad:{tipo:"recorrido",actor:"Persona",
      condiciones:{Disponible:"hay"},limites:[{desde:"hay",salida:"Agotado",pregunta:"¿Qué devuelve consultar?"}]},
      flujo:{inicio:"hay",lectura:["hay","pagado"],pasos:[decision,resultado],desenlaces:[
        {condicion:"Hay saldo",clase:"efecto",paso:"pagado",fuentes:[fuente]}],relaciones:[
        {id:"saldo",desde:"hay",hasta:"pagado",etiqueta:"Disponible",tipo:"secuencia",fuentes:[fuente]}]}}}},
    fallar:{acciones:{fallar:{profundidad:{tipo:"lineal",actor:""}}}},
    leer:{acciones:{leer:{profundidad:{tipo:"lineal",actor:"Servicio"}}}},
  };
  await writeFile(join(dir,"lotes.json"),JSON.stringify(lotes));
  // La barrera controla el instante de publicación mientras se usa el navegador real.
  await writeFile(join(dir,"codex"), `#!/usr/bin/env node
const fs=require("node:fs"), path=require("node:path");
const linea=fs.readFileSync(0,"utf8").trim().split("\\n").find(l => l.startsWith("{") && l.includes('"lote_id"') && l.includes('"fase"'));
const lote=JSON.parse(linea);
const id=lote.accion_pendiente||lote.fase;
fs.appendFileSync(path.join(__dirname,"llamadas"),id+"\\n");
const lotes=JSON.parse(fs.readFileSync(path.join(__dirname,"lotes.json")));
const salida=process.argv[process.argv.indexOf("-o")+1];
let vueltas=0;
const timer=setInterval(()=>{
  if(++vueltas>600) process.exit(1);
  if(id==="fuentes" || fs.existsSync(path.join(__dirname,id))){
    fs.writeFileSync(salida,JSON.stringify(lotes[id]));clearInterval(timer);
  }
},100);`,{mode:0o700});
  await writeFile(join(dir,"fallar"),"");
  const antes = process.env.PATH;
  let sesion;
  try {process.env.PATH=dir+":"+antes; sesion=await abrir(t,archivo,"/");}
  finally {process.env.PATH=antes;}
  const {pagina:p,url}=sesion;
  p.setDefaultTimeout(9000);
  await p.getByText("Pizarra MCP · acciones.filum").waitFor();
  const call=await cliente(url);
  await p.emulateMedia({reducedMotion:"reduce"});
  await p.locator("#mapear").click();
  await p.locator("#estadoMapa").getByText(/0\/3 acciones revisadas/).waitFor();
  const estado = p.locator("#estadoMapa");
  assert.match(await estado.innerText(), /explorar la portada/);
  assert.equal(await estado.getAttribute("role"), "status");
  assert.equal(await estado.evaluate(e=>getComputedStyle(e, "::before").animationName), "none");
  await p.locator('[data-paso="mapa:responsabilidad:caja"]').click();
  await p.getByRole("button",{name:"Explorar responsabilidad"}).click();
  await p.locator('[data-paso="leer"]').click();
  const editado = p.waitForResponse(r => r.url().endsWith("/api/sesion") &&
    r.request().postDataJSON()?.vista?.documento?.pasos?.some(n => n.id === "leer" && n.nombre === "Apunte de la persona"));
  await p.getByLabel("Nombre del paso").fill("Apunte de la persona");
  await editado;
  const id="leer";
  const seleccion=await seleccionado(call,id);
  await call("proponer_contrato",{...identidad(seleccion),operacion:"preservar",contenido:{
    cambio:"Conservar el apunte",fase:"Análisis",etapa:"Revisar",criterios:["El apunte sigue en la vista."]}});
  await p.getByRole("heading",{name:"Conservar el apunte"}).waitFor();
  await p.getByRole("button",{name:"Acercar"}).click();
  const zona=p.locator(".papel .scroll");
  const posicion=await zona.evaluate(e=>{e.scrollTo(45,30);return [e.scrollLeft,e.scrollTop];});
  await writeFile(join(dir,"cobrar"),"");
  await p.locator("#estadoMapa").getByText(/1\/3 acciones revisadas/).waitFor();
  assert.equal((await seleccionado(call,id)).origen.elemento,id);
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(),"Apunte de la persona");
  assert.deepEqual(await zona.evaluate(e=>[e.scrollLeft,e.scrollTop]),posicion);
  await p.getByRole("button",{name:"125%",exact:true}).waitFor();
  assert.equal(await readFile(archivo,"utf8"),inicial);
  await guardar(p);
  const parcialGuardado=await readFile(archivo,"utf8");
  assert.equal(JSON.parse(parcialGuardado).mapa.acciones.leer.profundidad, undefined);
  assert.equal(JSON.parse(parcialGuardado).contratos.length,1);
  await writeFile(join(dir,"leer"),"");
  await p.locator("#estadoMapa").getByText(/2\/3 acciones revisadas.*1 por reintentar.*1 con preguntas/).waitFor();
  assert.match(await estado.innerText(), /Para continuar, pulsa Actualizar mapa/);
  assert.equal(await p.locator("#mapear").isEnabled(),true);
  assert.equal(await readFile(archivo,"utf8"),parcialGuardado);
  await p.getByRole("heading",{name:"Conservar el apunte"}).waitFor();
  const llamadas = () => readFile(join(dir,"llamadas"),"utf8").then(s => s.trim().split("\n"));
  const primerIntento = await llamadas();
  assert.equal(primerIntento.filter(id => id === "fallar").length, 2);
  lotes.fallar.acciones.fallar.profundidad.actor = "Servicio";
  await writeFile(join(dir,"lotes.json"), JSON.stringify(lotes));
  await p.locator("#mapear").click();
  await p.locator("#estadoMapa").getByText(/3\/3 acciones revisadas.*1 con preguntas/).waitFor();
  assert.deepEqual((await llamadas()).slice(primerIntento.length),["fallar"]);
  await guardar(p);
  const guardado=JSON.parse(await readFile(archivo,"utf8"));
  assert.equal(guardado.contratos.length,1);
  assert.equal(guardado.mapa.acciones.leer.profundidad.tipo,"lineal");
  const actual=JSON.parse(await call("contexto"));
  const args={documento_id:actual.documento.id,version:actual.version,consulta:"cobrar",accion_id:"cobrar"};
  const hallado=JSON.parse(await call("buscar_en_mapa",args)).resultados[0];
  assert.equal(hallado.actor,"Persona");
  assert.equal(hallado.entrada,"Solicitud");
  assert.equal(hallado.resultado,"Respuesta");
  assert.equal(hallado.limites[0].desde,"hay");
  const pedido=JSON.parse(await call("mostrar_flujo",{...args,relaciones:["saldo"]}));
  assert.equal(pedido.paso_id,"pagado");
  await p.locator('[data-conexion="mapa:relacion:saldo"].resaltado').waitFor();
  await p.getByText("¿Qué devuelve consultar?",{exact:true}).first().waitFor();
  // El resaltado local puede verse antes de que MCP confirme la selección.
  await seleccionado(call,pedido.paso_id);
  const fin=JSON.parse(await call("contexto"));
  assert.notEqual(fin.version,actual.version);
  assert.equal(fin.nivel.id,"cobrar");
  assert.equal(fin.resaltado.accion_id,"cobrar");
  assert.deepEqual(fin.resaltado.relaciones,["saldo"]);
});

test("C-032 · reanudar tras la portada y retirar la fuente de una sola salida", async t => {
  const repo=await proyecto(t);
  const archivo=join(repo,"retiro.filum");
  await writeFile(archivo,JSON.stringify({formato:2,id:"retiro",pasos:[],conexiones:[]}));
  await writeFile(join(repo,"servicio.ts"),'import {rechazar} from "./rechazo";\nexport function decidir(ok) { if (ok) return "guardado"; return rechazar(); }\n');
  await writeFile(join(repo,"rechazo.ts"),'export function rechazar() { return "rechazado"; }\n');
  const cita={ruta:"servicio.ts",linea:2,rol:"responsable",simbolo:"decidir"};
  const consumidor={ruta:"rechazo.ts",linea:1,rol:"efecto",simbolo:"rechazar"};
  const ficha={id:"guardar",nombre:"Guardar",entrada:"Solicitud",resultado:"Respuesta",certeza:"observado",
    decisiones:["¿Se admite?"],fuentes:[cita],subacciones:[]};
  const clasificacion={tipo:"recorrido",actor:"Persona",condiciones:{"¿Se admite?":"decidir"}};
  const arista=(id,hasta,etiqueta,f)=>({id,desde:"decidir",hasta,etiqueta,tipo:"secuencia",fuentes:f});
  const nodo=(id,nombre,tipo,fuentes)=>({id,nombre,tipo,actor:"Servicio",fuentes});
  const flujo={inicio:"decidir",lectura:["decidir","guardado"],pasos:[
    {...nodo("decidir","¿Se admite?","decision",[cita]),regla:"Se admite si ok es verdadero"},
    nodo("guardado","Devolver guardado","resultado",[cita]),nodo("rechazado","Devolver rechazado","resultado",[consumidor])],
    relaciones:[arista("si","guardado","Sí",[cita]),arista("no","rechazado","No",[cita,consumidor])],
    desenlaces:[{condicion:"Petición admitida",clase:"efecto",paso:"guardado",fuentes:[cita]},
      {condicion:"Petición rechazada",clase:"error",paso:"rechazado",fuentes:[cita,consumidor]}]};
  const abrirTaller=async()=> {
    const s=await abrir(t,archivo,"/");
    await s.pagina.getByText("Pizarra MCP · retiro.filum").waitFor();
    const call=await cliente(s.url);
    const siguiente=async()=>JSON.parse(await call("mapear_repo"));
    const entregar=(q,contenido)=>call("entregar_mapa",{documento_id:q.documento_id,version:q.version,lote_id:q.lote_id,contenido});
    return {...s,call,siguiente,entregar};
  };
  let taller=await abrirTaller();
  await taller.entregar(await taller.siguiente(),{acciones:{guardar:ficha},raices:["guardar"],
    cobertura:{"servicio.ts":"Recibe","rechazo.ts":"Consume"},
    responsabilidades:[{id:"caja",nombre:"Caja",proposito:"Guardar",acciones:["guardar"]}]});
  const antes=await taller.siguiente();
  assert.equal(antes.fase,"profundidad");
  await taller.cerrar();
  taller=await abrirTaller();
  const reanudada=await taller.siguiente();
  assert.equal(reanudada.lote_id,antes.lote_id);
  const completo={acciones:{guardar:{profundidad:clasificacion,flujo}}};
  await taller.entregar(reanudada,completo);
  await taller.pagina.locator("#estadoMapa").getByText(/1\/1 acciones revisadas/).waitFor();
  await rm(join(repo,"rechazo.ts"));
  await assert.rejects(taller.entregar(reanudada,completo),/copia de trabajo/);
  let q=await taller.siguiente();
  assert.deepEqual(q.actualizacion.acciones,["guardar"]);
  const parcial={...flujo,pasos:flujo.pasos.slice(0,2),relaciones:flujo.relaciones.slice(0,1),desenlaces:flujo.desenlaces.slice(0,1)};
  if(q.fase==="fuentes" || q.fase==="sintesis") {
    await taller.entregar(q,{acciones:{guardar:{...ficha,flujo:parcial}},
      cobertura:Object.fromEntries(q.archivos.map(r=>[r,"Nueva lectura tras la retirada"]))});
    q=await taller.siguiente();
  }
  assert.equal(q.fase,"profundidad");
  const limite={desde:"decidir",salida:"No",pregunta:"¿Qué devuelve rechazar sin su implementación?"};
  // La sesión MCP confirma su índice después de que el navegador dibuja el cambio.
  const compartida = taller.pagina.waitForResponse(respuesta => {
    if (!respuesta.ok() || new URL(respuesta.url()).pathname !== "/api/sesion") return false;
    return respuesta.request().postDataJSON()?.vista?.indice?.some(f =>
      f.id === "guardar" && f.estado_revision === "revisada_con_limites");
  });
  await Promise.all([compartida,
    taller.entregar(q,{acciones:{guardar:{profundidad:{...clasificacion,limites:[limite]},flujo:parcial}}})
  ]);
  await taller.pagina.locator("#estadoMapa").getByText(/1 con preguntas pendientes/).waitFor();
  const v=JSON.parse(await taller.call("contexto"));
  const args={documento_id:v.documento.id,version:v.version,consulta:"guardar",accion_id:"guardar"};
  const resultado=JSON.parse(await taller.call("buscar_en_mapa",args)).resultados[0];
  assert.equal(resultado.estado_revision,"revisada_con_limites");
  const aviso=taller.pagina.locator("#cambiosMapa");
  await aviso.filter({hasText:"Revisión incompleta"}).waitFor({timeout:6000});
  await aviso.getByText("Ver cambios").click();
  const diferencias=taller.pagina.locator("#detalleCambiosMapa");
  await diferencias.getByText(/Se retiró.*Devolver rechazado/).first().waitFor({timeout:5000});
  await diferencias.getByText(/Qué devuelve rechazar/).waitFor({timeout:5000});
  await taller.pagina.keyboard.press("Escape");
  assert.deepEqual(resultado.relaciones.map(r=>r.id),["si"]);
  assert.equal(resultado.limites[0].fuentes[0].ruta,"servicio.ts");
  await taller.call("mostrar_flujo",{...args,paso_id:"decidir"});
  await taller.pagina.getByRole("region",{name:"Decisión del flujo"}).getByText(/Qué devuelve rechazar/).waitFor();
  assert.equal(await taller.pagina.locator('[data-paso="rechazado"]').count(),0);
  assert.equal(await taller.pagina.locator('[data-conexion="mapa:relacion:si"]').count(),1);
});

test("Una portada parcial ya publicada en la versión anterior se recupera al reabrir", async t => {
  const repo = await proyecto(t);
  const archivo = join(repo, "anterior.filum");
  const documento = JSON.stringify({ id: "anterior", formato: 2, pasos: [], conexiones: [] });
  await writeFile(archivo, documento);
  await writeFile(join(repo, "guardar.ts"), "export function guardar() { return 1; }\n");
  await writeFile(join(repo, "leer.ts"), "export function leer() { return 2; }\n");

  const taller = await abrir(t, archivo, "/");
  const portada = '[data-paso="mapa:responsabilidad:disco"]';
  await taller.pagina.getByText("Pizarra MCP · anterior.filum", { exact: true }).waitFor();
  const call = await cliente(taller.url);
  const lote = JSON.parse(await call("mapear_repo"));
  await call("entregar_mapa", {
    documento_id: lote.documento_id,
    version: lote.version,
    lote_id: lote.lote_id,
    contenido: {
      cobertura: { "guardar.ts": "Implementación de Guardar" },
      responsabilidades: [{ id: "disco", nombre: "Disco", proposito: "Guardar datos", acciones: ["guardar"] }],
      raices: ["guardar"],
      acciones: {
        guardar: {
          id: "guardar", nombre: "Guardar datos", entrada: "Petición", resultado: "Devuelve 1",
          certeza: "observado", subacciones: [], decisiones: [],
          fuentes: [{ ruta: "guardar.ts", linea: 1, rol: "responsable", simbolo: "guardar" }],
        },
      },
    },
  });
  await taller.pagina.locator("#estadoMapa").getByText(/Mapa parcial.*1 archivos/).waitFor();
  assert.equal(await taller.pagina.locator(portada).count(), 0);
  await taller.cerrar();

  // El progreso persistido por la versión anterior carecía de este campo.
  const ruta = join(repo, ".git", "filum-mapas", "anterior.json");
  const registro = JSON.parse(await readFile(ruta, "utf8"));
  delete registro.mapa.revision_por_accion;
  registro.interrumpido = true;
  await writeFile(ruta, JSON.stringify(registro));

  const reabierto = await abrir(t, archivo, "/");
  await reabierto.pagina.locator(portada).waitFor({ timeout: 8000 });
  await reabierto.pagina.locator("#estadoMapa").getByText(/Mapeo interrumpido/).waitFor();
  assert.equal(await readFile(archivo, "utf8"), documento);
});

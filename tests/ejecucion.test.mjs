import assert from "node:assert/strict";
import { writeFile, readFile, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import test from "node:test";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado, identidad } from "./contratos-ayudas.mjs";

async function escenario(t, repo, criterios = ["El saludo dice hola."], combinar = false) {
  const archivo = join(repo, "taller.filum");
  await writeFile(
    archivo,
    JSON.stringify({ id: "doc", formato: 5, pasos: [paso], conexiones: [] }),
  );
  const s = await abrir(t, archivo, "/"),
    p = s.pagina,
    call = await cliente(s.url);
  await p.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(call, "guardar");
  const contrato_id = "prueba",
    revision = 1;
  await call("proponer_contrato", {
    ...identidad(ctx),
    operacion: contrato_id,
    contenido: {
      cambio: "Cambiar saludo",
      conservar: "El final",
      fase: "Dibujo",
      etapa: "Primera",
      criterios,
    },
  });
  await p.getByRole("button", { name: "Revisar para aprobar" }).click();
  if (combinar) {
    const inicio = p.waitForResponse(r => r.url().endsWith("/api/ejecuciones/iniciar"));
    await p.getByRole("button", { name: "Aprobar y ejecutar", exact: true }).dblclick();
    assert.equal((await inicio).status(), 200);
  } else await p.getByRole("button", { name: "Aprobar r1" }).click();
  if (!combinar) await p.getByText("Aprobado · por implementar · r1").waitFor();
  const q = {
    documento_id: "doc",
    sesion: ctx.sesion,
    contrato_id,
    revision,
    rama: "main",
  };
  return { ...s, p, call, q };
}
const cambio = { ruta: "saludo.ts", antes: "anterior", despues: "hola" };
test("Una entrega desde chat conserva identidad, base y primer parche ante repeticiones", async (t) => {
  const repo = await proyecto(t);
  await writeFile(join(repo, "saludo.ts"), "inicio anterior\n");
  git(repo, "add", "saludo.ts");
  const indice = git(repo, "write-tree");
  const { call, q } = await escenario(t, repo);
  const iniciar = async (args = q) =>
    JSON.parse(await call("iniciar_ejecucion", args));
  const a = await iniciar();
  t.diagnostic("C-165 MCP bytes UTF-8 " + Buffer.byteLength(JSON.stringify(a.encargo)));
  assert.equal(a.encargo.canal,"mcp");
  assert.deepEqual(a.encargo.herramientas,["leer_fuente_intento","entregar_parche","consultar_ejecucion"]);
  assert.doesNotMatch(JSON.stringify(a.encargo),/nl -ba|sha256sum|comprobar\.py/);
  const otro = await iniciar();
  assert.equal(a.intento.id, otro.intento.id);
  assert.equal(
    await readFile(join(a.captura_de_lectura, "saludo.ts"), "utf8"),
    "inicio anterior\n",
  );
  await assert.rejects(iniciar({ ...q, revision: 2 }));
  const entregar = async (cambios) =>
    JSON.parse(
      await call("entregar_parche", { ...q, intento: a.intento.id, cambios }),
    );
  const primero = await entregar([cambio]);
  assert.equal(
    await readFile(join(repo, "saludo.ts"), "utf8"),
    "inicio hola\n",
  );
  assert.match(primero.primer_envio, /^[0-9a-f]{64}$/);
  assert.equal((await entregar([cambio])).primer_envio, primero.primer_envio);
  await assert.rejects(entregar([{ ...cambio, despues: "otro" }]));
  const nuevo = await iniciar({ ...q, reintentar: a.intento.id });
  assert.notEqual(nuevo.intento.id, a.intento.id);
  assert.equal(
    (await iniciar({ ...q, reintentar: a.intento.id })).intento.id,
    nuevo.intento.id,
  );
  assert.equal(git(repo, "write-tree"), indice);
});

test("Ejecutar invoca una sola vez el CLI local y el chat recupera el mismo intento", async (t) => {
  const repo = await proyecto(t),
    bin = await mkdtemp(join(tmpdir(), "filum-cli-"));
  t.after(() => rm(bin, { recursive: true, force: true }));
  await writeFile(join(repo, "saludo.ts"), "inicio anterior\n");
  const marca = join(bin, "llamadas"),
    comando = join(bin, "codex");
  await writeFile(
    comando,
    `#!/usr/bin/env node
const fs=require('node:fs');
fs.appendFileSync(${JSON.stringify(marca)},'x');
fs.writeFileSync(${JSON.stringify(join(bin, "encargo.json"))},fs.readFileSync(0));
fs.writeFileSync(process.argv[process.argv.indexOf('-o')+1],${JSON.stringify(JSON.stringify({ cambios: [cambio] }))});`,
    { mode: 0o755 },
  );
  const previo = process.env.PATH;
  process.env.PATH = bin + ":" + previo;
  let s;
  try {
    s = await escenario(t, repo, undefined, true);
  } finally {
    process.env.PATH = previo;
  }
  await s.p.locator("#actividadEjecucion").filter({hasText:"Cambiar saludo"}).waitFor();
  let i;
  for (let n = 0; n < 70; n++) {
    i = JSON.parse(await s.call("consultar_ejecucion", s.q)).intento;
    if (i?.primer_envio) break;
    await esperar(100);
  }
  assert.ok(i?.primer_envio, JSON.stringify(i));
  const chat = JSON.parse(await s.call("iniciar_ejecucion", s.q));
  assert.equal(chat.intento.id, i.id);
  assert.deepEqual(JSON.parse(await readFile(join(bin, "encargo.json"), "utf8")), chat.encargo);
  t.diagnostic("C-165 CLI bytes UTF-8 " + Buffer.byteLength(JSON.stringify(chat.encargo)));
  assert.equal(chat.encargo.canal,"captura");
  assert.deepEqual(chat.encargo.herramientas,[]);
  assert.doesNotMatch(JSON.stringify(chat.encargo),/buscar_en_mapa|consultar_ejecucion|leer_fuente_intento|entregar_parche|comprobar\.py/);
  assert.match(chat.encargo.lecturas,/captura/);
  assert.equal(await readFile(marca, "utf8"), "x");
});

test("Cambios disjuntos se unen, una colisión en el segundo archivo conserva el primero", async (t) => {
  const repo = await proyecto(t),
    saludo = join(repo, "saludo.ts"),
    extra = join(repo, "a.ts"),
    personal = join(repo, "nota.txt");
  const inicial = "anterior\nsegunda\ntercera\ncuarta\nquinta\nfinal\n";
  await writeFile(saludo, inicial);
  await writeFile(extra, "primero\n");
  git(repo, "add", "a.ts", "saludo.ts");
  const indice = git(repo, "write-tree");
  await writeFile(personal, "mío");
  const { call, q } = await escenario(t, repo);
  const a = JSON.parse(await call("iniciar_ejecucion", q)).intento;
  await writeFile(saludo, inicial.replace("final", "humano"));
  const aplicar = async (id, cambios) =>
    JSON.parse(await call("entregar_parche", { ...q, intento: id, cambios }));
  await aplicar(a.id, [cambio]);
  assert.equal(
    await readFile(saludo, "utf8"),
    inicial.replace("final", "humano").replace("anterior", "hola"),
  );
  const b = JSON.parse(
    await call("iniciar_ejecucion", { ...q, reintentar: a.id }),
  ).intento;
  await writeFile(saludo, inicial.replace("anterior", "escrito a mano"));
  const res = await aplicar(b.id, [
    { ruta: "a.ts", antes: "primero", despues: "modificado" },
    { ...cambio, antes: "hola", despues: "otra versión" },
  ]);
  assert.equal(res.estado, "conflicto");
  assert.equal(await readFile(extra, "utf8"), "primero\n");
  assert.match(await readFile(saludo, "utf8"), /escrito a mano/);
  assert.equal(await readFile(personal, "utf8"), "mío");
  assert.equal(git(repo, "write-tree"), indice);
});

test("El archivo lleva resultados compactos y las pruebas completas se contrastan en otro clon", async (t) => {
  const repo = await proyecto(t),
    destino = await mkdtemp(join(tmpdir(), "filum-recibo-"));
  t.after(() => rm(destino, { recursive: true, force: true }));
  await writeFile(join(repo, "saludo.ts"), "anterior\n");
  await writeFile(
    join(repo, "comprobar.cjs"),
    "const fs=require('node:fs'); if(fs.readFileSync('saludo.ts','utf8')!=='hola\\n')process.exit(1);console.log('SALIDA_PRIVADA_DE_PRUEBA'.repeat(8500));",
  );
  const s = await escenario(t, repo, [
    "El saludo es hola.",
    "Un procedimiento falla.",
    "Revisión humana pendiente.",
  ]);
  const post = async (r, d) => {
    const resp = await fetch(s.url + r, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(d),
    });
    assert.equal(resp.status, 200, await resp.clone().text());
    return resp.json();
  };
  await post("/api/ejecuciones/procedimientos", {
    ...s.q,
    procedimientos: {
      K1: ["node", "comprobar.cjs"],
      K2: ["node", "--definitivamente-invalido"],
    },
  });
  const { intento } = JSON.parse(await s.call("iniciar_ejecucion", s.q));
  await s.call("entregar_parche", {
    ...s.q,
    intento: intento.id,
    cambios: [cambio],
  });
  const { recibo } = JSON.parse(await s.call("consultar_ejecucion", s.q));
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    ["pasó", "falló", "pendiente"],
  );
  await s.p.locator("#save").click();
  await s.p.getByText("Documento guardado.", { exact: true }).waitFor();
  const archivo = join(repo, "taller.filum"),
    bytes = await readFile(archivo, "utf8"),
    portable = JSON.parse(bytes);
  assert.equal(portable.formato, 9);
  assert.ok(portable.ejecuciones[0].captura.cuando_ms > 0);
  assert.equal(portable.ejecuciones[0].arbol, recibo.arbol);
  assert.match(recibo.fuentes_aplicadas["saludo.ts"], /^[a-f0-9]{64}$/);
  for (const cantidad of [1, 10, 100]) {
    const serie = Array.from({length:cantidad}, () => ({...recibo,intento:crypto.randomUUID()}));
    t.diagnostic(cantidad + " recibos, bytes JSON compacto: " + Buffer.byteLength(JSON.stringify(serie)));
  }
  assert.ok(bytes.length < 16000);
  assert.ok(!bytes.includes("SALIDA_PRIVADA_DE_PRUEBA"));
  assert.ok(!bytes.includes(repo));
  const req = { sesion: s.q.sesion, documento_id: "doc", intento: intento.id };
  const { ruta } = await post("/api/ejecuciones/exportar", req);
  assert.deepEqual(await post("/api/ejecuciones/exportar", req), { ruta });
  const bytesLog = (await readFile(join(repo, ruta, "K1.log"))).length;
  assert.ok(bytesLog > 150000);
  t.diagnostic(
    `Documento completo: ${Buffer.byteLength(bytes)} bytes. Salida de K1 en archivo aparte: ${bytesLog} bytes.`,
  );
  await s.cerrar();
  const solo = join(destino, "solo.filum");
  await copyFile(archivo, solo);
  const offline = await abrir(t, solo, "/"),
    m = await cliente(offline.url);
  await offline.pagina.locator("[data-paso=guardar]").click();
  assert.deepEqual(
    (await seleccionado(m, "guardar")).ejecuciones[0].criterios,
    recibo.criterios,
  );
  await offline.cerrar();
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "Compartir recibo y sus archivos");
  const clon = join(destino, "Mau");
  git(repo, "clone", "-q", repo, clon);
  const copia = await abrir(t, join(clon, "taller.filum"), "/"),
    otro = await cliente(copia.url);
  await copia.pagina.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(otro, "guardar");
  const contrastar = async () =>
    JSON.parse(
      await otro("contrastar_evidencia", { ...req, sesion: ctx.sesion }),
    );
  assert.equal((await contrastar()).vigente, true);
  assert.match((await contrastar()).evidencia, /verificadas/);
  await writeFile(join(clon, "saludo.ts"), "después del ensayo");
  assert.equal((await contrastar()).vigente, false);
  await writeFile(join(clon, ruta, "K1.log"), "otra salida");
  assert.match((await contrastar()).evidencia, /cambió/);
});

test("El encargo conserva la guía y los procedimientos iniciales durante el intento", async t => {
  const repo = await proyecto(t);
  await writeFile(join(repo,"saludo.ts"),"anterior");
  const {call,q,url}=await escenario(t,repo);
  const prueba = ["node","-e","require('node:assert').equal(require('node:fs').readFileSync('saludo.ts','utf8'),'hola')"];
  const configurar = comando => fetch(url+"/api/ejecuciones/procedimientos",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({...q,procedimientos:{K1:comando}})
  });
  assert.equal((await configurar(prueba)).status,200);
  const inicio=JSON.parse(await call("iniciar_ejecucion",q));
  assert.match(inicio.encargo.guia_sha256,/^[0-9a-f]{64}$/);
  assert.equal(inicio.encargo.guia,await readFile(".agents/skills/filum-ejecutar/references/intento.md","utf8"));
  assert.equal(inicio.encargo.revision.sello,inicio.intento.sello);
  const {createHash}=await import("node:crypto");
  const {guia,consumidores,formato,guia_sha256}=inicio.encargo;
  assert.equal(guia_sha256,createHash("sha256").update(JSON.stringify([guia,consumidores,formato])).digest("hex"));
  assert.equal((await configurar(["false"])).status,200);
  const consulta=JSON.parse(await call("consultar_ejecucion",q));
  assert.deepEqual(consulta.procedimientos,{K1:prueba});
  // El editor prepara el próximo intento. Cambiarlo no reescribe el anterior.
  assert.deepEqual(consulta.procedimientos_siguientes, { K1: ["false"] });
  assert.deepEqual(consulta.encargo,inicio.encargo);
  const fin=JSON.parse(await call("entregar_parche",{...q,intento:inicio.intento.id,cambios:[cambio]}));
  assert.equal(fin.estado,"comprobado");
  const otro=JSON.parse(await call("iniciar_ejecucion",{...q,reintentar:fin.id}));
  assert.deepEqual(otro.encargo.procedimientos,{K1:["false"]});
});

test("Dos bloques iguales, líneas Unicode CRLF y pregunta recuperable por otro cliente", async t=>{
  const repo=await proyecto(t), ruta="notas.ts", base="á\r\nuno\r\ná\r\nfin\r\n";
  await writeFile(join(repo,ruta),base);
  const {call,q,url,p,cerrar}=await escenario(t,repo);
  const inicio=JSON.parse(await call("iniciar_ejecucion",q));
  const { createHash }=await import("node:crypto");
  const intento=inicio.intento.id;
  const tramo={intento,sha256:createHash("sha256").update(base).digest("hex"),desde:3,hasta:3};
  const cambios=[{ruta,tramo,antes:null,despues:"nuevo\r\n"}];
  const entrega={...q,intento,cambios};
  assert.equal(JSON.parse(await call("entregar_parche",entrega)).estado,"pruebas_pendientes");
  assert.equal(await readFile(join(repo,ruta),"utf8"),"á\r\nuno\r\nnuevo\r\nfin\r\n");
  assert.equal(JSON.parse(await call("entregar_parche",entrega)).id,intento);
  const otro=JSON.parse(await call("iniciar_ejecucion",{...q,reintentar:intento})).intento;
  const pregunta="¿Qué debe recibir el lector antiguo?";
  const fin=JSON.parse(await call("entregar_parche",{...q,intento:otro.id,cambios:[],pregunta}));
  assert.equal(fin.estado,"decision_pendiente");
  const nuevo=await cliente(url), estado=JSON.parse(await nuevo("consultar_ejecucion",q));
  assert.equal(estado.intento.detalle,pregunta);
  assert.equal(estado.recibo.criterios[0].estado,"pendiente");
  assert.equal(await readFile(join(repo,ruta),"utf8"),"á\r\nuno\r\nnuevo\r\nfin\r\n");
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  await cerrar();
  const taller = await abrir(t, join(repo, "taller.filum"), "/");
  const trasReinicio = await cliente(taller.url);
  await taller.pagina.locator("[data-paso=guardar]").click();
  const ctx = await seleccionado(trasReinicio, "guardar");
  const recuperado = JSON.parse(await trasReinicio("consultar_ejecucion", {...q, sesion:ctx.sesion}));
  assert.equal(recuperado.intento.id, otro.id);
  assert.equal(recuperado.intento.detalle, pregunta);
  assert.equal(recuperado.intento.primer_envio, fin.primer_envio);
});

test("Un informe vacío o con omisiones deja pendiente incluso si el proceso devuelve cero", async (t) => {
  const repo = await proyecto(t);
  const codigo = (casos) => "const test=require('node:test');" + casos;
  const pasa =
    "test('saludo',()=>require('node:assert').equal(require('node:fs').readFileSync('saludo.ts','utf8'),'hola\\n'));";
  await writeFile(join(repo, "saludo.ts"), "anterior\n");
  await writeFile(join(repo, "ok.cjs"), codigo(pasa));
  await writeFile(
    join(repo, "omitida.cjs"),
    codigo("test.skip('pendiente',()=>{});"),
  );
  await writeFile(
    join(repo, "mixta.cjs"),
    codigo(pasa + "test.todo('caso pendiente');"),
  );
  await writeFile(join(repo, "vacia.cjs"), "");
  const procedimientos = {
    K1: ["node", "--test", "ok.cjs"],
    K2: ["node", "--test", "--test-reporter=tap", "omitida.cjs"],
    K3: ["node", "--test", "mixta.cjs"],
    K4: [
      "node",
      "--test",
      "--test-reporter=tap",
      "--test-name-pattern=ausente",
      "ok.cjs",
    ],
    K5: ["node", "--test", "vacia.cjs"],
    K6: ["node", "--test", "--test-reporter=dot", "ok.cjs"],
    K7: ["node", "--test", "--test-reporter=tap", "ok.cjs"],
    K8: ["true"],
  };
  const { recibo } = await comprobar(t, repo, procedimientos);
  assert.equal(recibo.estado, "pruebas_pendientes");
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    [
      "pasó",
      "pendiente",
      "pendiente",
      "pendiente",
      "pendiente",
      "pendiente",
      "pasó",
      "pendiente",
    ],
  );
  assert.match(recibo.criterios[1].detalle, /omiti/i);
  assert.match(recibo.criterios[5].detalle, /informe|resumen/i);
});

async function comprobar(
  t,
  repo,
  procedimientos,
  extra = [],
  alIniciar = async () => {},
) {
  const s = await escenario(
    t,
    repo,
    Object.keys(procedimientos).map((k) => "Comprobar el saludo con " + k),
  );
  const r = await fetch(s.url + "/api/ejecuciones/procedimientos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...s.q, procedimientos }),
  });
  assert.equal(r.status, 200, await r.text());
  const { intento } = JSON.parse(await s.call("iniciar_ejecucion", s.q));
  await alIniciar();
  await s.call("entregar_parche", {
    ...s.q,
    intento: intento.id,
    cambios: [cambio, ...extra],
  });
  const { recibo } = JSON.parse(await s.call("consultar_ejecucion", s.q));
  return { ...s, recibo };
}

test("El parche y la edición concurrente no pueden sustituir la prueba original", async (t) => {
  const repo = await proyecto(t);
  await writeFile(join(repo, "saludo.ts"), "anterior\n");
  const original =
    "require('node:assert').equal(require('node:fs').readFileSync('saludo.ts','utf8'),'hola\\n');";
  const cambiado =
    "require('node:fs').writeFileSync('invasora.filum','se ejecutó');";
  for (const ruta of ["original.cjs", "otra.cjs", "manual.cjs"])
    await writeFile(join(repo, ruta), original);
  const { recibo } = await comprobar(
    t,
    repo,
    {
      K1: ["node", "./original.cjs"],
      K2: ["node", "otra.cjs"],
      K3: ["node", join(repo, "manual.cjs")],
      K4: ["node", "nueva.cjs"],
    },
    [
      { ruta: "original.cjs", antes: original, despues: cambiado },
      { ruta: "nueva.cjs", antes: null, despues: cambiado },
    ],
    () => writeFile(join(repo, "manual.cjs"), cambiado),
  );
  assert.equal(recibo.estado, "pruebas_pendientes");
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    ["pendiente", "pasó", "pendiente", "pendiente"],
  );
  assert.match(recibo.criterios[0].detalle, /cambi[oó]|modific/i);
  await assert.rejects(readFile(join(repo, "invasora.filum")), {
    code: "ENOENT",
  });
  assert.equal(await readFile(join(repo, "saludo.ts"), "utf8"), "hola\n");
  assert.ok(!JSON.stringify(recibo).includes(repo));
  assert.ok(recibo.artefactos["primer-envio.json"]);
});

test("Un agente que devuelve JSON truncado deja el proyecto intacto y un diagnóstico recuperable", async t => {
  const repo = await proyecto(t);
  const bin = await mkdtemp(join(tmpdir(), "filum-truncado-"));
  t.after(() => rm(bin, {recursive:true, force:true}));
  await writeFile(join(repo, "saludo.ts"), "anterior");
  await writeFile(join(bin, "codex"), `#!/usr/bin/env node
const fs = require("node:fs");
fs.readFileSync(0);
fs.writeFileSync(process.argv[process.argv.indexOf("-o")+1], '{"cambios":[');`, {mode:0o755});
  const previo = process.env.PATH;
  let s;
  try {
    process.env.PATH = bin + ":" + previo;
    s = await escenario(t, repo, undefined, true);
  } finally { process.env.PATH = previo; }
  let r;
  for (let n = 0; n < 80; n++) {
    r = JSON.parse(await s.call("consultar_ejecucion", s.q));
    if (r.recibo) break;
    await esperar(100);
  }
  assert.equal(r.intento.estado, "fallo");
  assert.match(r.intento.detalle, /respuesta incompleta o inválida/i);
  assert.equal(r.intento.primer_envio,null);
  assert.equal(r.recibo.criterios[0].estado,"pendiente");
  assert.equal(await readFile(join(repo, "saludo.ts"),"utf8"),"anterior");
});

test("C-164 · dos chats distinguen al primero que reclama y a quien entrega", async (t) => {
  const repo = await proyecto(t);
  await writeFile(join(repo,"saludo.ts"),"anterior\n");
  const {p,url,call,q} = await escenario(t,repo);
  const segundo = await cliente(url);
  const codigos = await Promise.all([call,segundo].map(async c=> JSON.parse(await c("capacidades")).id));
  await segundo("contexto");
  const iniciar = async c=> JSON.parse(await c("iniciar_ejecucion",q)).intento;
  const [a,b] = await Promise.all([call,segundo].map(iniciar));
  assert.equal(a.id,b.id);
  const n = codigos.findIndex(c=>c.slice(0,6)===a.reclamante);
  assert.notEqual(n,-1);
  assert.equal(a.reclamante,b.reclamante);
  const [reclamante,suplente] = n ? [segundo,call] : [call,segundo];
  const entregar = (c,despues)=>c("entregar_parche",{...q,intento:a.id,cambios:[{...cambio,despues}]});
  await entregar(suplente,"hola");
  await assert.rejects(entregar(reclamante,"otro"),/primer parche/);
  await entregar(reclamante,"hola");
  for (const c of [call,segundo]) {
    const {recibo} = JSON.parse(await c("consultar_ejecucion",q));
    assert.equal(recibo.traza.reclamante,a.reclamante);
    assert.equal(recibo.traza.entregante,codigos[1-n].slice(0,6));
    assert.equal(recibo.traza.conexion,"mcp");
  }
  await p.locator(".intento-contrato .resultado-contrato > summary").first().click();
  await p.locator(".origen-recibo").getByText("Lo tomó el chat "+a.reclamante,{exact:true}).waitFor();
  await p.locator("#save").click();
  await p.getByText("Documento guardado.",{exact:true}).waitFor();
  const bytes = await readFile(join(repo,"taller.filum"),"utf8");
  assert.equal(JSON.parse(bytes).ejecuciones[0].traza.reclamante,a.reclamante);
  assert.ok(!codigos.some(c=>bytes.includes(c)));
  assert.equal(await readFile(join(repo,"saludo.ts"),"utf8"),"hola\n");
});

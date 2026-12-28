// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {
  ensayoTerminal,
  falloTerminal,
  cancelarTerminal,
  instalar,
} from "./terminal-ayudas.mjs";
import { taller } from "./entrega-ayudas.mjs";
import { perfilLocal, finalizado } from "./conexion-ayudas.mjs";

const perfil = {
  tipo: "gemini",
  nombre: "Gemini CLI",
  modelo: "ensayo",
  contexto: 65536,
};
const arranque =
  'const e=obj=>console.log(JSON.stringify(obj)); registro("inferencia"); e({type:"init",model:"ensayo"});';
const fin =
  'e({type:"result",status:"success",stats:{input_tokens:123,output_tokens:52}});';
const contenido =
  'e({type:"message",role:"assistant",delta:true,content:JSON.stringify({cambios:[{ruta:"saludo.js",antes:"anterior",despues:"hola"}]})});';
test("Gemini CLI · mensajes y progreso intercalados, sin efectos de configuraciones heredadas", async (t) => {
  await ensayoTerminal(
    t,
    perfil,
    arranque +
      'assert.equal(valor("--output-format"),"stream-json");assert.equal(valor("--approval-mode"),"plan");' +
      'assert.equal(valor("--model"),"ensayo");assert.ok(args.includes("--prompt") && args.includes("--skip-trust"));assert.ok(!args.join(" ").includes("aviso.cjs"));' +
      'assert.ok(fs.readFileSync(valor("--policy"),"utf8").includes(\'decision = "deny"\'));' +
      'assert.equal(process.env.ANTHROPIC_API_KEY,undefined);assert.equal(process.env.FILUM_API_TEST,undefined);assert.equal(process.env.GEMINI_API_KEY,"solo-para-gemini");' +
      'assert.equal(process.env.NO_BROWSER,"1");assert.equal(process.env.GEMINI_CLI_HOME,process.cwd());' +
      'const c=JSON.parse(fs.readFileSync(".gemini/settings.json","utf8"));assert.equal(c.admin.mcp.enabled,false);assert.equal(c.admin.extensions.enabled,false);assert.equal(c.hooksConfig.enabled,false);' +
      'assert.equal(c.general.topicUpdateNarration,false);' +
      'assert.ok(!texto.includes("privado-del-cine"));assert.ok(!texto.includes("solo-para-gemini"));' +
      'e({type:"message",role:"user",content:texto});const json=JSON.stringify(contestar(texto));' +
      'e({type:"message",role:"assistant",content:json.slice(0,7),delta:true});e({type:"error",severity:"warning",message:"vuelve la red"});' +
      'e({type:"message",role:"assistant",content:json.slice(7),delta:true});' +
      fin,
  );
});
test("Gemini CLI · un proceso exitoso con respuesta vacía no acredita una entrega", (t) =>
  falloTerminal(t, perfil, arranque + fin, /respuesta estructurada/));
test("Gemini CLI · una respuesta sin cierre no cruza la frontera", (t) =>
  falloTerminal(t, perfil, arranque + contenido, /respuesta estructurada/));
test("Gemini CLI · denegar herramientas incluso con éxito posterior", (t) =>
  falloTerminal(
    t,
    perfil,
    arranque + 'e({type:"tool_use",tool_name:"write_file"});' + contenido + fin,
    /herramienta/,
  ));
test("Gemini CLI · parar un proceso que no escribe", (t) =>
  cancelarTerminal(t, perfil, ""));
test("Gemini CLI · los datos con arroba se conservan como texto, se impide el eco de credenciales", async (t) => {
  const { entorno, registro } = await instalar(
    t,
    "gemini",
    arranque +
      'assert.ok(!texto.includes("@"));assert.ok(texto.includes("\\\\u0040"));registro("escapado");' +
      'e({type:"message",role:"assistant",content:JSON.stringify({cambios:[],pregunta:process.env.GEMINI_API_KEY})});' +
      fin,
  );
  const { q, post, url } = await taller(t, {
    entorno,
    contenido: { cambio: "Cambiar el título @/etc/ejemplo" },
  });
  await perfilLocal(url, perfil);
  await post("iniciar", q);
  const r = await finalizado(post, q);
  assert.equal(r.intento.estado, "fallo");
  assert.match(r.intento.detalle, /autorización/);
  assert.ok(!JSON.stringify(r).includes("solo-para-gemini"));
  assert.match(await registro(), /escapado/);
});
test("Gemini CLI · el límite de contexto se comprueba antes de lanzar", async (t) => {
  const { entorno, registro } = await instalar(
    t,
    "gemini",
    arranque + contenido + fin,
  );
  const { q, post, url } = await taller(t, { entorno });
  await perfilLocal(url, { ...perfil, contexto: 2048, max_salida: 1500 });
  await post("iniciar", q);
  const r = await finalizado(post, q);
  assert.equal(r.intento.estado, "fallo");
  assert.match(r.intento.detalle, /contexto/);
  await assert.rejects(registro(), { code: "ENOENT" });
});
test("Gemini CLI · detener, cambiar de conexión y retomar el mismo contrato sin heredar autorización", async (t) => {
  const g = await instalar(
    t,
    "gemini",
    'registro("en_curso"); setTimeout(()=>{' +
      arranque +
      contenido +
      fin +
      "},45000);",
  );
  const c = await instalar(
    t,
    "claude",
    'if(args[0]==="auth"){console.log(JSON.stringify({loggedIn:true}));process.exit(0)}assert.equal(process.env.GEMINI_API_KEY,undefined);registro("claude");console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,structured_output:{cambios:[{ruta:"saludo.js",antes:"anterior",despues:"hola"}]}}));',
  );
  const entorno = {
    ...g.entorno,
    PATH: g.entorno.PATH.split(":")[0] + ":" + c.entorno.PATH,
  };
  const { q, url, post } = await taller(t, { entorno });
  const { control } = await perfilLocal(url, perfil);
  const alta = await control({
    accion: "agregar",
    perfil: { tipo: "claude", nombre: "Siguiente", contexto: 65536 },
  });
  const elegir = {
    accion: "elegir",
    id: alta.perfiles.at(-1).id,
    confirmado: true,
  };
  const primero = await post("iniciar", q);
  for (let i = 0; i < 140 && !(await g.registro().catch(() => "")); i++)
    await new Promise((r) => setTimeout(r, 60));
  assert.equal(await g.registro(), "en_curso\n");
  await assert.rejects(control(elegir), /Detén/);
  const { operaciones } = await (await fetch(url + "/api/agentes")).json();
  await control({ accion: "detener", id: operaciones[0].id });
  assert.equal((await finalizado(post, q)).intento.estado, "fallo");
  const perfilNuevo = await control(elegir);
  assert.equal(perfilNuevo.modo, "controlado");
  const nuevo = await post("iniciar", { ...q, reintentar: primero.intento.id });
  assert.notEqual(nuevo.intento.id, primero.intento.id);
  const { intento, recibo } = await finalizado(post, q);
  assert.equal(intento.id, nuevo.intento.id);
  assert.equal(intento.estado, "comprobado");
  assert.equal(recibo.criterios[0].estado, "pasó");
  assert.equal(await g.registro(), "en_curso\n");
  assert.equal(await c.registro(), "claude\n");
});

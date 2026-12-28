// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { realpath, writeFile, readFile } from "node:fs/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { entornoDeEnsayo } from "./permiso-cli.mjs";
const sala = {
  formato: 8,
  id: "cine",
  pasos: ["inicio", "fin"].map((id, i) => ({
    id,
    nombre: "Sala",
    tipo: "accion",
    x: 40 + 300 * i,
    y: 140,
    regla: "Queda una entrada",
  })),
  conexiones: [],
};
async function empezar(t, conVecino = false, opciones = {}) {
  const repo = await proyecto(t),
    archivo = join(repo, "cine.filum");
  await writeFile(archivo, JSON.stringify(sala));
  if (conVecino)
    await writeFile(
      join(repo, "otra.filum"),
      JSON.stringify({ ...sala, id: "otra" }),
    );
  const s = await abrir(t, archivo, "/", opciones);
  s.pagina.setDefaultTimeout(7000);
  await s.pagina.locator("[data-paso=inicio]").waitFor();
  return { ...s, archivo };
}
test("MCP no recibe el dibujo al descubrir herramientas y pierde el acceso al retirarlo", async (t) => {
  const { url, pagina: p, archivo } = await empezar(t);
  const a = await cliente(url, null, { nombre: "Estudio", autorizar: false });
  const b = await cliente(url, null, { nombre: "Estudio", autorizar: false });
  await assert.rejects(a("contexto"), /Falta permiso/);
  const primer = JSON.parse(await a("capacidades"));
  assert.deepEqual(primer.herramientas, []);
  assert.equal(primer.cliente, "Estudio");
  const segundo = JSON.parse(await b("capacidades"));
  assert.notEqual(primer.codigo, segundo.codigo);
  await p.locator("#estadoMcp").click();
  const fila = p
    .locator("#clientesMcp article")
    .filter({ hasText: primer.codigo });
  await fila.getByRole("combobox", { name: /Permiso en Filum/ }).selectOption("explorar");
  await fila.getByRole("button", { name: "Conectar", exact: true }).click();
  await fila.getByRole("button", { name: "Retirar acceso" }).waitFor();
  const ctx = JSON.parse(await a("contexto"));
  assert.equal(ctx.documento.id, "cine");
  await assert.rejects(b("contexto"), /Falta permiso/);
  const propuesta = {
    documento_id: "cine",
    version: ctx.version,
    resumen: "Ir a la otra sala",
    conexiones: [
      { id: "ir", desde: "inicio", hasta: "fin", etiqueta: "Siguiente" },
    ],
  };
  await assert.rejects(a("proponer", propuesta), /Falta permiso/);
  await fila.getByText("Ajustar acceso").click();
  await fila.getByRole("combobox", { name: /Nuevo permiso/ }).selectOption("dibujar");
  await fila.getByText("Actualizar acceso").click();
  await fila.locator("strong").filter({ hasText: "Editar la pizarra" }).waitFor();
  await assert.rejects(a("iniciar_ejecucion", {}), /Falta permiso/);
  await p
    .locator("#conexionLocal")
    .getByText("Cerrar", { exact: true })
    .click();
  await a("proponer", propuesta);
  await p
    .getByRole("button", { name: "Deshacer último cambio de Estudio" })
    .click();
  assert.equal(await readFile(archivo, "utf8"), JSON.stringify(sala));
  await p.locator("#estadoMcp").click();
  await fila.getByRole("button", { name: "Retirar acceso" }).click();
  await fila.waitFor({ state: "hidden" });
  await assert.rejects(a("contexto"), /Falta permiso/);
  assert.notEqual(JSON.parse(await a("capacidades")).codigo, primer.codigo);
});
test("La autorización de un ensayo queda ligada a un solo cliente y a su permiso", async (t) => {
  const { url } = await empezar(t);
  const { FILUM_VINCULO_ENSAYO: bearer } = await entornoDeEnsayo(url);
  const vinculo = { nombre: "codex-mcp-client", autorizar: false };
  const otro = await cliente(url, undefined, vinculo);
  const propio = await cliente(url, undefined, { ...vinculo, bearer });
  await assert.rejects(otro("contexto"), /Falta permiso/);
  const v = JSON.parse(await propio("contexto", { alcance: "orientacion" }));
  assert.equal(v.documento_id, sala.id);
  await assert.rejects(propio("proponer", {}), /Falta permiso/);
  assert.ok(!JSON.stringify(v).includes(bearer));
});

test("Origen de otra web bloqueado en el servidor y en MCP", async (t) => {
  const { url } = await empezar(t);
  for (const ruta of ["/mcp", "/api/conexion/clientes", "/api/agentes"]) {
    const r = await fetch(url + ruta, {
      method: "POST",
      headers: {
        Origin: "https://ajeno.invalid",
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.equal(r.status, 403);
  }
});
test("Dos copias homónimas no comparten permisos ni una autorización de ejecución", async (t) => {
  const a = await empezar(t),
    b = await empezar(t);
  const bearer = crypto.randomUUID(),
    opts = { autorizar: false, bearer, nombre: "Lector" };
  const uno = await cliente(a.url, null, opts),
    otro = await cliente(b.url, null, opts);
  const v = JSON.parse(await uno("capacidades"));
  const conceder = async (url, extra = {}) =>
    fetch(url + "/api/conexion/clientes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: v.id, permiso: "dibujar", ...extra }),
    });
  assert.ok((await conceder(a.url)).ok);
  assert.equal((await conceder(a.url, { modo: "yolo_directo" })).ok, false);
  assert.equal((await conceder(b.url)).ok, false);
  const c = JSON.parse(await uno("contexto"));
  await assert.rejects(otro("contexto"), /Falta permiso/);
  await assert.rejects(
    uno("iniciar_ejecucion", {
      sesion: c.sesion,
      documento_id: "cine",
      contrato_id: "prueba",
      revision: 1,
      rama: "main",
    }),
    /Falta permiso/,
  );
  await assert.rejects(
    otro("proponer", {
      documento_id: "cine",
      version: c.version,
      resumen: "Eliminar",
      eliminar: ["inicio"],
    }),
    /Falta permiso/,
  );
  assert.equal(await readFile(b.archivo, "utf8"), JSON.stringify(sala));
});

test("C-091 · un enlace privado abre el trabajo en una sola pizarra y se consume una vez", async (t) => {
  const { url, pagina: p, archivo } = await empezar(t);
  const originales = await readFile(archivo);
  await p
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], { origin: url });
  await p.getByText(/Pizarra MCP/).waitFor();
  const sinSesion = await p.request.post(url + "/api/conexion/invitar", {
    data: {},
  });
  assert.ok(!sinSesion.ok());
  await p.locator("#estadoMcp").click();
  await p.getByText(/Nuevo chat.*carpeta aparte/).click();
  await p.getByText("Copiar inicio para Codex CLI").click();
  await p.getByText(/Pega el comando/).waitFor();
  const cmd = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(cmd, /--sandbox read-only --disable computer_use/);
  const enlace = cmd.match(/\/mcp(\?vinculo=[0-9a-f-]+)/)[1];
  const abrirChat = () => cliente(url, null, { autorizar: false, enlace });
  const a = await abrirChat();
  const cap = JSON.parse(await a("capacidades"));
  assert.equal(cap.permiso, "trabajar");
  assert.equal(cap.dialogos, false);
  for (const herramienta of [
    "proponer",
    "mapear_repo",
    "proponer_contrato",
    "iniciar_ejecucion",
  ])
    assert.ok(cap.herramientas.includes(herramienta));
  const contexto = await a("contexto", { alcance: "orientacion" });
  assert.equal(JSON.parse(contexto).documento_id, "cine");
  assert.ok(!contexto.includes(enlace.split("=")[1]));
  const b = await abrirChat();
  await assert.rejects(b("contexto"), /Falta permiso/);
  const fila = p
    .locator("#clientesMcp article")
    .filter({ hasText: cap.codigo });
  await fila.getByRole("button", { name: "Retirar acceso" }).click();
  await assert.rejects(a("contexto"), /Falta permiso/);
  await p.keyboard.press("Escape");
  assert.deepEqual(await readFile(archivo), originales);
});

test("C-091 · conexión entrante y revocación al cambiar de documento", async (t) => {
  const { url, pagina: p } = await empezar(t, true);
  const chat = await cliente(url, null, { autorizar: false });
  const cap = JSON.parse(await chat("capacidades"));
  await p.locator("#estadoMcp").click();
  await p
    .locator("#clientesMcp article")
    .filter({ hasText: cap.codigo })
    .getByRole("button", { name: "Conectar" })
    .click();
  await p.getByText("Retirar acceso").waitFor();
  const ctx = JSON.parse(await chat("contexto", { alcance: "orientacion" }));
  assert.equal(ctx.documento_id, "cine");
  const ticket = await p.request.post(url + "/api/conexion/invitar", {
    headers: { "X-Filum-Sesion": ctx.sesion },
    data: {},
  });
  const enlace = "?vinculo=" + (await ticket.json()).clave;
  await p.keyboard.press("Escape");
  await p.locator("#menuArchivos").click();
  await p.getByRole("button", { name: "otra.filum" }).click();
  await p.getByText("Pizarra MCP · otra.filum").waitFor();
  await assert.rejects(chat("contexto"), /Falta permiso/);
  const otro = await cliente(url, null, { autorizar: false, enlace });
  await assert.rejects(otro("contexto"), /Falta permiso/);
});

test("La ficha de conexión muestra la carpeta de red de Windows como la ve la persona", async t => {
  const { pagina } = await empezar(t);
  const visible = "\\\\equipo\\Pizarras\\Sala de cine";
  await pagina.route("**/api/conexion/clientes", async ruta => {
    const respuesta = await ruta.fetch();
    const json = await respuesta.json();
    await ruta.fulfill({ response: respuesta, json: { ...json, carpeta: "\\\\?\\UNC\\" + visible.slice(2) } });
  });
  await pagina.locator("#estadoMcp").click();
  const destino = pagina.locator("#clientesMcp .carpeta-chat code");
  assert.equal(await destino.innerText(), visible);
});

test("C-163 · dos Codex, la misma pizarra en dos carpetas y un transporte cerrado",async t=>{
  const a=await empezar(t), b=await empezar(t);
  const estado=async s=>(await fetch(s.url+"/api/conexion/clientes")).json();
  const chat=s=>cliente(s.url,null,{autorizar:false,nombre:"Codex"});
  const uno=await chat(a),dos=await chat(a),otro=await chat(b);
  const datos=async c=>JSON.parse(await c("capacidades"));
  const x=await datos(uno),y=await datos(dos),z=await datos(otro);
  assert.notEqual(x.codigo,y.codigo);
  const aceptar=async (id,permiso)=>a.pagina.request.post(a.url+"/api/conexion/clientes",{data:{id,permiso}});
  assert.ok((await aceptar(x.id,"explorar")).ok());
  assert.ok((await aceptar(y.id,"trabajar")).ok());
  assert.ok(!(await aceptar(z.id,"trabajar")).ok());
  await uno("contexto");
  await dos("contexto");
  const ver=async id=>(await estado(a)).clientes.find(c=>c.id===id);
  const actual=await ver(x.id);
  assert.equal(actual.permiso,"explorar");
  assert.equal(actual.actividad,"reciente");
  assert.ok(actual.hace_segundos<=5);
  assert.ok(actual.vigencia_segundos<=1800 && actual.vigencia_segundos>=1790);
  const carpeta=(await estado(a)).carpeta;
  const visible = await realpath(dirname(a.archivo));
  assert.equal(await realpath(carpeta), visible);
  assert.notEqual(visible, await realpath((await estado(b)).carpeta));
  const capacidades = JSON.stringify(await datos(uno));
  for (const ruta of [carpeta, visible])
    assert.ok(!capacidades.includes(JSON.stringify(ruta).slice(1, -1)));
  await a.pagina.locator("#estadoMcp").click();
  const panel=a.pagina.locator("#clientesMcp");
  await panel.getByText(visible,{exact:true}).waitFor();
  await panel.locator("article").filter({hasText:x.codigo}).getByText(/Actividad reciente/).waitFor();
  await uno.cerrar();
  for(let n=0;n<60 && (await ver(x.id))?.actividad!=="cerrada";n++)await a.pagina.waitForTimeout(50);
  assert.equal((await ver(x.id)).actividad,"cerrada");
  assert.equal((await ver(y.id)).actividad,"reciente");
  await panel.locator("article").filter({hasText:x.codigo}).getByText(/Sesión cerrada/).waitFor();
  const nuevo=await chat(a);
  await assert.rejects(nuevo("contexto"),/Falta permiso/);
  assert.notEqual((await datos(nuevo)).codigo,x.codigo);
  assert.ok((await aceptar(y.id,null)).ok());
  await assert.rejects(dos("contexto"),/Falta permiso/);
  await assert.rejects(otro("contexto"),/Falta permiso/);
});

for (const locale of ["es-MX", "en-US"]) {
  test("C-173 · el permiso visible coincide con el de la conexión · " + locale, async (t) => {
    const es = locale === "es-MX";
    const { pagina: p, url } = await empezar(t, false, {
      locale, viewport: { width: es ? 320 : 390, height: 740 }, hasTouch: true,
    });
    const chat = await cliente(url, null, { nombre: "Studio", autorizar: false });
    const leer = async () => JSON.parse(await chat("capacidades"));
    const { codigo } = await leer();
    await p.locator("#estadoMcp").tap();
    const panel = p.locator("#conexionLocal");
    const tarjeta = panel.locator("article").filter({ hasText: codigo });
    const lista = tarjeta.getByRole("combobox", { name: es ? /permiso/i : /access in Filum|new permission/i });
    const plazo = tarjeta.getByRole("combobox", { name: es ? /Duración del acceso/ : /Access duration/ });
    const aceptar = tarjeta.getByRole("checkbox");
    const boton = (nombre) => tarjeta.getByRole("button", { name: nombre, exact: true });
    const ajustar = tarjeta.getByText(es ? "Ajustar acceso" : "Adjust access");
    const niveles = es
      ? ["Ver flujos", "Editar la pizarra", "Trabajar con código"]
      : ["View flows", "Edit the board", "Work with code"];
    await tarjeta.waitFor();
    assert.ok(await lista.isVisible(), "El permiso debe verse antes de conectar");
    assert.deepEqual(await lista.locator("option").allTextContents(), niveles);
    assert.equal(await lista.inputValue(), "trabajar");
    assert.equal(await plazo.inputValue(), "sesion");
    assert.equal(await plazo.locator("option").count(), 2);
    assert.equal(await aceptar.isChecked(), false);
    await tarjeta.getByText(es ? /solo cambios aprobados/ : /only approved changes/).waitFor();
    await aceptar.check();
    await lista.selectOption("dibujar");
    assert.ok(await aceptar.isHidden());
    await tarjeta.getByText(es ? /sin ejecutarlos/ : /without running them/).waitFor();
    assert.equal((await leer()).permiso, null);
    await boton(es ? "Conectar" : "Connect").press("Enter");
    await ajustar.waitFor();
    const limitado = await leer();
    assert.equal(limitado.permiso, "dibujar");
    assert.equal(limitado.duracion, "sesion");
    assert.equal(limitado.vigencia_segundos, null);
    assert.equal(limitado.dialogos, false);
    assert.ok(limitado.herramientas.includes("proponer"));
    assert.ok(!limitado.herramientas.includes("entregar_parche"));
    await ajustar.press("Enter");
    await plazo.selectOption("minutos");
    await lista.selectOption("trabajar");
    assert.equal(await aceptar.isChecked(), false);
    await aceptar.press("Space");
    await boton(es ? "Actualizar acceso" : "Update access").press("Enter");
    await lista.waitFor({ state: "hidden" });
    const ampliado = await leer();
    assert.equal(ampliado.permiso, "trabajar");
    assert.equal(ampliado.duracion, "minutos");
    assert.ok(ampliado.vigencia_segundos > 0 && ampliado.vigencia_segundos <= 1800);
    assert.equal(ampliado.dialogos, true);
    assert.ok(ampliado.herramientas.includes("entregar_parche"));
    assert.ok(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth));
    const otro = panel.getByText(es ? "Conectar otro chat" : "Connect another chat", { exact: true });
    const proyecto = panel.getByRole("button", { name: es ? "Conectar mi agente" : "Connect my agent" });
    assert.ok(await proyecto.isHidden());
    await otro.press("Enter");
    await proyecto.waitFor();
    await otro.press("Enter");
    await panel.getByText(es ? "Más opciones" : "More options", { exact: true }).tap();
    await panel.getByText(url + "/mcp").waitFor();
    await boton(es ? "Retirar acceso" : "Revoke access").tap();
    await tarjeta.waitFor({ state: "detached" });
    await assert.rejects(chat("contexto"), /Falta permiso|Permission missing/);
  });
}

test("C-176 · el chat sin proyecto no puede pedir acceso indefinido", async t => {
  const { pagina, url } = await empezar(t);
  const chat = await cliente(url, null, { nombre: "Studio", autorizar: false });
  const estado = async () => JSON.parse(await chat("capacidades"));
  const { id } = await estado();
  const respuesta = await pagina.request.post(url + "/api/conexion/clientes", {
    data: { id, permiso: "trabajar", duracion: "indefinida" },
  });
  assert.ok(!respuesta.ok());
  assert.match(await respuesta.text(), /conecta el agente al proyecto/);
  assert.equal((await estado()).permiso, null);
  await assert.rejects(chat("contexto"), /Falta permiso/);
});

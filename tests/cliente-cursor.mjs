// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFile, readFile, readdir } from "node:fs/promises";
import { setTimeout as pausa } from "node:timers/promises";
import { json, poner, escenario, evento } from "./controles-proyecto.mjs";
import { boton, instalar, stdio } from "./canal-proyecto.mjs";
import { abrir, git } from "./ayudas.mjs";
import { identidad, guardar } from "./contratos-ayudas.mjs";
import { portada, lineal, recorrido } from "./sala-mapa.mjs";

const hooks = (lab) => join(lab.carpeta, "hooks.json"),
  perfil = (lab) => join(lab.carpeta, "mcp.json");
test("C-118 · el editor conserva sus ajustes, sin recibir el acceso de otra carpeta", async (t) => {
  const lab = await escenario(t, "cursor"),
    a = { mcpServers: { otro: { command: "otra" } } },
    b = { version: 1, hooks: { preToolUse: [{ command: "otro" }] } };
  await poner(perfil(lab), a);
  await poner(hooks(lab), b);
  const { pagina: p, url, cerrar } = await lab.abrirEn();
  await instalar(p, "Cursor", "indefinida");
  const mcp = (await json(perfil(lab))).mcpServers.filum_proyecto;
  assert.equal(mcp.url, url + "/mcp/cursor");
  const config = await json(hooks(lab));
  assert.equal(config.version, 1);
  assert.equal(config.hooks.preToolUse.length, 2);
  assert.deepEqual(config.hooks.preToolUse[0], b.hooks.preToolUse[0]);
  const pre = config.hooks.beforeSubmitPrompt.at(-1).command;
  const mensaje = (workspace_roots, cwd) =>
    evento(pre, lab.home, lab.env, {
      conversation_id: "c",
      workspace_roots,
      cwd,
      hook_event_name: "beforeSubmitPrompt",
    });
  assert.deepEqual(mensaje([lab.otro]), {});
  assert.deepEqual(mensaje([lab.repo, lab.otro], lab.otro), {});
  const ambiguo = mensaje([lab.otro, lab.repo]);
  assert.equal(ambiguo.continue, false);
  assert.match(ambiguo.user_message, /carpeta/);
  assert.match(
    mensaje([lab.otro, lab.repo], lab.repo).additional_context,
    /filum_proyecto/,
  );
  const tardio = evento(
    config.hooks.preToolUse.at(-1).command,
    lab.home,
    lab.env,
    {
      conversation_id: "c",
      workspace_roots: [lab.repo],
      hook_event_name: "preToolUse",
      tool_name: "MCP:filum_contexto",
      tool_input: { alcance: "orientacion" },
    },
  ).updated_input;
  assert.ok(tardio?.filum_vinculo);
  await cerrar();
  const nueva = await lab.abrirEn();
  assert.equal(
    (await json(perfil(lab))).mcpServers.filum_proyecto.url,
    nueva.url + "/mcp/cursor",
  );
  const recuperado = await httpCursor(nueva.url + "/mcp/cursor");
  await assert.rejects(recuperado("filum_contexto", tardio));
  await nueva.pagina.locator("#estadoMcp").click();
  await boton(nueva.pagina, "Desconectar proyecto").click();
  await boton(nueva.pagina, "Conectar mi agente").waitFor();
  assert.deepEqual(await json(perfil(lab)), a);
  assert.deepEqual(await json(hooks(lab)), b);
});
test(
  "C-118 · Cursor amplía una sola acción y la muestra en el mismo dibujo",
  { timeout: 63000 },
  async (t) => {
    const lab = await escenario(t, "cursor"),
      { repo, env, archivo, home } = lab;
    const vecino = join(repo, "otro.filum");
    const original = await readFile(archivo, "utf8");
    await writeFile(vecino, original);
    await poner(archivo, { id: "cine", formato: 2, pasos: [], conexiones: [] });
    await writeFile(
      join(repo, "sala.js"),
      "export function reservar(n){ return n>0?'Reserva':'Llena' }\n",
    );
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "Sala de prueba");
    const { pagina: p } = await abrir(
      t,
      archivo,
      "/",
      { reducedMotion: "reduce" },
      env,
    );
    p.setDefaultTimeout(8300);
    await p.getByText(/Pizarra MCP/).waitFor();
    await instalar(p, "Cursor");
    const config = await json(hooks(lab));
    assert.equal(config.version, 1);
    const dato = {
      workspace_roots: [repo],
      conversation_id: "primer-chat",
      generation_id: "turno1",
    };
    function ejecutar(h, d = {}) {
      return evento(config.hooks[h][0].command, home, env, {
        ...dato,
        hook_event_name: h,
        ...d,
      });
    }
    const pre = (name, tool_input = {}, d = {}) =>
      ejecutar("preToolUse", { tool_name: name, tool_input, ...d });
    const mensaje = () =>
      ejecutar("beforeSubmitPrompt", { prompt: "Mejora el recorrido" });
    const canal = await httpCursor(
      (await json(perfil(lab))).mcpServers.filum_proyecto.url,
    );
    await assert.rejects(canal("filum_contexto", {}), /vínculo/);
    const call = async (nombre, args = {}) => {
      const op = "filum_" + nombre;
      const salida = pre("MCP:" + op, args);
      assert.ok(salida.updated_input?.filum_vinculo, JSON.stringify(salida));
      return canal(op, salida.updated_input, null);
    };
    const ctx = () => call("contexto", { alcance: "orientacion" });
    assert.match(mensaje().additional_context, /filum_proyecto/);
    assert.equal(pre("MCP:contexto").permission, "deny");
    assert.equal(pre("Write").permission, "deny");
    const primera = pre("MCP:filum_contexto", {
      alcance: "orientacion",
    }).updated_input;
    assert.equal(
      (await canal("filum_contexto", primera)).archivo,
      "pagos.filum",
    );
    await assert.rejects(canal("filum_contexto", primera));
    const local = await stdio(t, repo, env, "cursor");
    assert.equal(
      (
        await local(
          "filum_contexto",
          pre("MCP:filum_contexto", { alcance: "orientacion" }).updated_input,
          null,
        )
      ).archivo,
      "pagos.filum",
    );
    const entregar = ({ documento_id, version, lote_id }, contenido) =>
      call("entregar_mapa", { documento_id, version, lote_id, contenido });
    await entregar(await call("mapear_repo"), portada);
    for (let i = 0; i < 2; i++) {
      const l = await call("mapear_repo");
      await entregar(l, { acciones: { [l.accion_pendiente]: lineal } });
    }
    await p
      .locator("#estadoMapa")
      .filter({ hasText: "Mapa disponible" })
      .waitFor();
    await guardar(p);
    const base = await ctx();
    await call("mostrar_flujo", {
      documento_id: base.documento_id,
      version: base.version,
      accion_id: "sala",
      consulta: "Reservar",
    });
    for (let i = 0; i < 32 && (await ctx()).nivel?.id !== "sala"; i++)
      await pausa(90);
    dato.generation_id = "turno2";
    mensaje();
    assert.equal(
      pre("MCP:filum_contexto", {}, { generation_id: "turno1" }).permission,
      "deny",
    );
    const antes = await ctx();
    assert.equal(antes.nivel.id, "sala");
    const l = await call("mapear_repo", {
      ampliar: { ...identidad(antes), accion_id: antes.nivel.id },
    });
    assert.equal(l.accion_pendiente, "sala");
    await entregar(l, { acciones: { sala: recorrido } });
    for (let i = 0; i < 38 && (await ctx()).version === antes.version; i++)
      await pausa(95);
    const v = await ctx();
    await call("mostrar_flujo", {
      documento_id: v.documento_id,
      version: v.version,
      accion_id: "sala",
      consulta: "Reservar",
      relaciones: ["no"],
    });
    await p.locator('[data-conexion="mapa:relacion:no"].resaltado').waitFor();
    // El trazo puede llegar a la pantalla antes de que se comparta la selección.
    const trazo = performance.now();
    let fin = await ctx(),
      lecturas = 1;
    while (fin.elemento?.id !== "llena" && lecturas < 24) {
      await pausa(100);
      fin = await ctx();
      lecturas++;
    }
    t.diagnostic(
      JSON.stringify({
        archivo: fin.archivo,
        seleccion: fin.seleccion,
        nivel: fin.nivel,
        elemento: fin.elemento,
        lecturas,
        hasta_confirmar_ms: Math.round(performance.now() - trazo),
      }),
    );
    assert.equal(fin.sesion, antes.sesion);
    assert.equal(fin.documento_id, antes.documento_id);
    assert.equal(fin.archivo, "pagos.filum");
    assert.equal(fin.elemento?.id, "llena");
    if (process.env.FILUM_CAPTURAS)
      await p.screenshot({
        path: join(process.env.FILUM_CAPTURAS, "accion-cursor.png"),
      });
    await guardar(p);
    const d = await json(archivo);
    assert.equal(d.mapa.acciones.sala.flujo.pasos.length, 3);
    assert.equal(d.mapa.acciones.consulta.profundidad.tipo, "lineal");
    assert.deepEqual(
      (await readdir(repo)).filter((x) => x.endsWith(".filum")).sort(),
      ["otro.filum", "pagos.filum"],
    );
    assert.equal(await readFile(vecino, "utf8"), original);
  },
);

async function httpCursor(url) {
  assert.match(url, /^http:\/\/127[.]0[.]0[.]1:/);
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  let serial = 0;
  const rpc = async (method, params, avisar = false) => {
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        params,
        ...(avisar ? {} : { id: ++serial }),
      }),
    });
    if (r.headers.has("mcp-session-id"))
      headers["mcp-session-id"] = r.headers.get("mcp-session-id");
    const contenido = await r.text();
    assert.ok(r.ok, contenido);
    if (avisar) return;
    const obj = r.headers.get("content-type")?.includes("text/event-stream")
      ? contenido
          .split("\n")
          .filter((x) => x.startsWith("data: {"))
          .map((x) => JSON.parse(x.slice(6)))
          .find((o) => o.id === serial)
      : JSON.parse(contenido);
    assert.ok(obj, "Respuesta incompleta de " + method);
    if (obj.error) throw Error(obj.error.message);
    return obj.result;
  };
  await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "Cursor", version: "prueba" },
  });
  await rpc("notifications/initialized", {}, true);
  const { tools } = await rpc("tools/list", {});
  assert.equal(tools.length, 19);
  assert.ok(
    tools.every(
      (t) =>
        t.name.startsWith("filum_") && t.inputSchema.properties.filum_vinculo,
    ),
  );
  return async (name, args) => {
    const r = await rpc("tools/call", { name, arguments: args });
    if (r.isError) throw Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
}

test("C-118 · la consulta permanente de Cursor usa el proceso local y al detenerlo vuelve al servidor abierto", async (t) => {
  const lab = await escenario(t, "cursor");
  const { pagina: p, url } = await lab.abrirEn();
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.getByLabel("Cliente del proyecto").selectOption("cursor");
  await p.getByLabel(/^Activación/).selectOption("permanente");
  await boton(p, "Activar para este proyecto").click();
  await boton(p, "Detener al cerrar").waitFor();
  assert.deepEqual((await json(perfil(lab))).mcpServers.filum_proyecto.args, [
    "--mcp",
    "cursor",
  ]);
  await boton(p, "Detener al cerrar").click();
  await boton(p, "Detener al cerrar").waitFor({ state: "hidden" });
  assert.equal(
    (await json(perfil(lab))).mcpServers.filum_proyecto.url,
    url + "/mcp/cursor",
  );
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Prueba opcional con el app-server instalado. No necesita cuenta ni inicia una IA.
// Los dos servidores sintéticos sólo escuchan en loopback. Confirmar en un HOME de
// laboratorio sirve para emular la revisión del usuario sin tocar la instalación.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { createServer } from "node:http";
import { join } from "node:path";
import { appendFile } from "node:fs/promises";
function pantalla(d, res, datos) {
  if (d.id == null) {
    res.writeHead(202);
    res.end();
    return;
  }
  let result;
  if (d.method === "initialize")
    result = {
      protocolVersion: d.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "pantalla", version: "1" },
    };
  else if (d.method === "tools/list")
    result = {
      tools: [
        {
          name: "abrir",
          description: "Simulación sin interfaz",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    };
  else if (d.method === "tools/call") {
    datos.aperturas++;
    result = { content: [{ type: "text", text: "Abierta" }] };
  } else result = {};
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: d.id, result }));
}
async function simulador(t) {
  const datos = { aperturas: 0, peticiones: [], guion: [] };
  const serv = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const d = raw ? JSON.parse(raw) : {};
    if (req.url === "/mcp") return pantalla(d, res, datos);
    if (!req.url.endsWith("/responses")) {
      res.writeHead(404);
      res.end();
      return;
    }
    const n = datos.peticiones.push(d);
    let llamada;
    try {
      llamada = datos.responder
        ? await datos.responder(d)
        : datos.guion.shift()?.(d.input.at(-1));
    } catch (e) {
      datos.error = e;
    }
    const item = llamada
      ? { type: "function_call", ...llamada, id: "g" + n, call_id: "call_" + n }
      : {
          type: "message",
          id: "m" + n,
          role: "assistant",
          content: [{ type: "output_text", text: "FIN" }],
        };
    res.writeHead(200, { "content-type": "text/event-stream" });
    const msg = (type, event) =>
      res.write(
        "event: " +
          type +
          "\ndata: " +
          JSON.stringify({ type, ...event }) +
          "\n\n",
      );
    const response = {
      object: "response",
      id: "r" + n,
      status: "in_progress",
      output: [],
      model: d.model,
    };
    msg("response.created", { response });
    msg("response.output_item.added", { item, output_index: 0 });
    msg("response.output_item.done", { item, output_index: 0 });
    msg("response.completed", {
      response: { ...response, status: "completed", output: [item] },
    });
    res.end();
  });
  serv.listen(0, "127.0.0.1");
  await once(serv, "listening");
  t.after(() => {
    serv.closeAllConnections();
    serv.close();
  });
  datos.base = "http://127.0.0.1:" + serv.address().port;
  return datos;
}

async function proceso(t, home, cwd) {
  const child = spawn("codex", ["app-server"], {
    cwd,
    env: {
      CODEX_HOME: home,
      HOME: home,
      PATH: process.env.PATH,
      NO_PROXY: "127.0.0.1",
      HTTPS_PROXY: "http://127.0.0.1:1",
      HTTP_PROXY: "http://127.0.0.1:1",
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const fin = once(child, "exit");
  async function cerrar() {
    if (child.exitCode === null) child.kill();
    await fin;
  }
  t.after(cerrar);
  const resultados = [],
    eventos = new Map(),
    pendientes = new Map();
  const send = (a) => child.stdin.write(JSON.stringify(a) + "\n");
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      pendientes.set(id, (r) =>
        r.error ? reject(Error(JSON.stringify(r.error))) : resolve(r.result),
      );
      send({ id, method, params });
    });
  createInterface({ input: child.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    const resolver = pendientes.get(m.id);
    if (resolver) {
      pendientes.delete(m.id);
      resolver(m);
      return;
    }
    if (
      m.method === "mcpServer/elicitation/request" &&
      m.params._meta?.codex_approval_kind === "mcp_tool_call" &&
      ((m.params.serverName === "pantalla" &&
        m.params._meta.tool_name === "abrir") ||
        (["filum", "filum_proyecto"].includes(m.params.serverName) &&
          [
            "contexto",
            "buscar_en_mapa",
            "mostrar_flujo",
            "mapear_repo",
            "leer_fuente_mapa",
            "leer_fuente_intento",
            "proponer_contrato",
            "consultar_ejecucion",
            "iniciar_ejecucion",
            "entregar_parche",
            "revisar_entrega",
            "revisar_contrato",
          ].includes(m.params._meta.tool_name)))
    ) {
      return send({
        id: m.id,
        result: { action: "accept", content: {}, _meta: null },
      });
    }
    if (m.id != null)
      return send({
        id: m.id,
        error: { code: -32601, message: "Fuera del ensayo" },
      });
    if (m.method === "item/completed" && m.params.item.type === "mcpToolCall")
      resultados.push({
        hilo: m.params.threadId,
        herramienta: m.params.item.tool,
        resultado: m.params.item.result,
      });
    if (m.method === "hook/completed")
      eventos.get(m.params.threadId)?.push(m.params.run);
    if (m.method === "turn/completed")
      pendientes.get(m.params.threadId)?.({ result: m.params.turn });
  });
  await rpc("initialize", {
    clientInfo: { name: "filum_prueba", title: "Filum", version: "1" },
    capabilities: { experimentalApi: true },
  });
  send({ method: "initialized" });
  const { hooks } = (await rpc("hooks/list", { cwds: [cwd] })).data[0];
  async function iniciar(d, carpeta = cwd) {
    const { thread } = await rpc("thread/start", {
      cwd: carpeta,
      ephemeral: true,
      approvalPolicy: "on-request",
    });
    const enviar = async (text, ...acciones) => {
      d.guion = [...acciones];
      const recibidos = [];
      eventos.set(thread.id, recibidos);
      const completo = new Promise((r) =>
        pendientes.set(thread.id, (v) => r(v.result)),
      );
      await rpc("turn/start", {
        threadId: thread.id,
        input: [{ type: "text", text, text_elements: [] }],
      });
      const fin = await completo;
      if (d.error) throw d.error;
      assert.equal(fin.status, "completed", JSON.stringify(fin.error));
      assert.equal(d.guion.length, 0, "El turno no terminó el guion");
      pendientes.delete(thread.id);
      eventos.delete(thread.id);
      return recibidos;
    };
    return Object.assign(enviar, { id: thread.id });
  }
  return { hooks, iniciar, cerrar, rpc, resultados };
}
async function revisar(
  t,
  home,
  cwd,
  config,
  fuente = join(cwd, ".codex", "hooks.json"),
) {
  const control = await proceso(t, home, cwd);
  assert.deepEqual(control.hooks.map((h) => h.eventName).sort(), [
    "preToolUse",
    "userPromptSubmit",
  ]);
  for (const h of control.hooks) {
    assert.equal(h.sourcePath, fuente);
    assert.equal(h.source, "project");
    assert.equal(h.handlerType, "mcpTool");
    assert.equal(h.server, "filum");
    assert.equal(h.tool, "turno_filum");
    assert.notEqual(h.trustStatus, "trusted");
    assert.match(h.currentHash, /^sha256:[a-f0-9]{64}$/);
    await appendFile(
      config,
      "[hooks.state." +
        JSON.stringify(h.key) +
        "]\ntrusted_hash=" +
        JSON.stringify(h.currentHash) +
        "\n",
    );
  }
  await control.cerrar();
}

export { simulador, proceso, revisar };

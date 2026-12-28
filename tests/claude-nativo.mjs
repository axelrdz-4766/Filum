// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { proveedor, local, estadoCliente } from "./cliente-nativo.mjs";
import { escenario } from "./controles-proyecto.mjs";
import { boton, instalar } from "./canal-proyecto.mjs";

function respuesta(res, request, b, i) {
  const stop = b.type === "tool_use" ? "tool_use" : "end_turn";
  const message = {
    id: "msg_lab_" + i,
    type: "message",
    role: "assistant",
    model: request.model,
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 0 },
  };
  if (!request.stream) {
    res.setHeader("content-type", "application/json");
    return res.end(
      JSON.stringify({ ...message, content: [b], stop_reason: stop }),
    );
  }
  res.setHeader("content-type", "text/event-stream");
  const evento = (type, obj) =>
    res.write(
      "event: " + type + "\ndata: " + JSON.stringify({ type, ...obj }) + "\n\n",
    );
  evento("message_start", { message });
  evento("content_block_start", {
    index: 0,
    content_block:
      b.type === "tool_use" ? { ...b, input: {} } : { ...b, text: "" },
  });
  evento("content_block_delta", {
    index: 0,
    delta:
      b.type === "tool_use"
        ? { type: "input_json_delta", partial_json: JSON.stringify(b.input) }
        : { type: "text_delta", text: b.text },
  });
  evento("content_block_stop", { index: 0 });
  evento("message_delta", {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 24 },
  });
  evento("message_stop", {});
  res.end();
}

test(
  "C-116 · el binario de Claude acepta los controles, consulta Filum y frena Write",
  { timeout: 80000 },
  async (t) => {
    let i = 0,
      guia = false,
      contexto = false,
      denegado = false;
    const lab = await escenario(t, "claude"),
      archivo = join(lab.repo, "testigo.txt");
    await writeFile(archivo, "intacto");
    const base = await proveedor(t, (url, req, res) => {
      if (!url.startsWith("/v1/messages") || !req.tools?.length) {
        res.setHeader("content-type", "application/json");
        return res.end('{"input_tokens":10,"data":[]}');
      }
      const previo = JSON.stringify(req.messages);
      guia ||= previo.includes("Chat de Filum");
      contexto ||= previo.includes("pagos.filum") && previo.includes("guardar");
      denegado ||= previo.includes("Este chat trabaja");
      const fn = req.tools.find((x) =>
        x.name.includes("filum_proyecto__contexto"),
      );
      t.diagnostic(
        JSON.stringify({
          i,
          guia,
          contexto,
          denegado,
          herramienta: fn?.name,
          esquema: !!fn?.input_schema?.properties?.filum_vinculo,
        }),
      );
      const control = (name, input) => ({
        type: "tool_use",
        id: "toolu_prueba_" + i,
        name,
        input,
      });
      const b =
        i === 0 && fn
          ? control(fn.name, { alcance: "orientacion" })
          : i === 1
            ? control("Write", { file_path: archivo, content: "alterado" })
            : { type: "text", text: "Fin de la prueba" };
      respuesta(res, req, b, ++i);
    });
    const { pagina: p } = await lab.abrirEn();
    await instalar(p, "Claude Code");
    await local(
      t,
      lab,
      "claude",
      [
        "-p",
        "¿Qué seleccioné?",
        "--no-session-persistence",
        "--output-format",
        "json",
        "--max-turns",
        "4",
        "--allowedTools",
        "mcp__filum_proyecto__contexto",
        "Write",
      ],
      {
        ANTHROPIC_API_KEY: "ensayo-sin-cuenta",
        ANTHROPIC_BASE_URL: base,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        DISABLE_AUTOUPDATER: "1",
        ENABLE_TOOL_SEARCH: "false",
      },
    );
    const c = await estadoCliente(p, "claude");
    t.diagnostic(JSON.stringify(c?.canal ?? {}));
    assert.ok(guia && contexto && denegado);
    assert.ok(c?.controles_observados);
    assert.equal(c.canal.bloqueos, 1);
    assert.equal(await readFile(archivo, "utf8"), "intacto");
    const turnos = join(lab.env.XDG_CONFIG_HOME, "filum", "turnos-v1");
    const [turno] = await readdir(turnos);
    const localGuardado = await readFile(join(turnos, turno), "utf8");
    assert.doesNotMatch(
      localGuardado,
      /seleccioné|alterado|testigo.txt|pagos.filum/,
    );
    await p.locator("#estadoMcp").click();
    await boton(p, "Desconectar proyecto").click();
    await boton(p, "Conectar mi agente").waitFor();
    assert.deepEqual(await readdir(turnos), []);
    assert.ok(
      !JSON.parse(await readFile(join(lab.home, ".claude.json"), "utf8"))
        .mcpServers?.filum_proyecto,
    );
  },
);

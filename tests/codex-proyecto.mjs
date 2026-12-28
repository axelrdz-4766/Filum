// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Cliente local real y proveedor sintético. El perfil creado por laboratorio()
// es el único en el que se aprueba la huella de los eventos para este ensayo.
import test from "node:test";
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import assert from "node:assert/strict";
import { laboratorio, instalar } from "./canal-proyecto.mjs";
import { simulador, proceso } from "./codex-banco.mjs";

const pantalla = () => ({
  namespace: "mcp__pantalla",
  name: "abrir",
  arguments: "{}",
});
const contexto = () => ({
  namespace: "mcp__filum_proyecto",
  name: "contexto",
  arguments: '{"alcance":"orientacion"}',
});
test(
  "C-111 · Codex hace la consulta desde el proyecto y conserva la libertad de otro clon",
  { timeout: 60000 },
  async (t) => {
    const { repo, otro, config, abrirEn } = await laboratorio(t),
      home = dirname(config);
    const d = await simulador(t);
    await writeFile(
      config,
      [
        'model="mock"',
        'model_provider="ensayo"',
        "[model_providers.ensayo]",
        'name="Ensayo"',
        'base_url="' + d.base + '/v1"',
        'wire_api="responses"',
        "requires_openai_auth=false",
        "[mcp_servers.pantalla]",
        'url="' + d.base + '/mcp"',
        ...[repo, otro].flatMap((dir) => [
          "[projects." + JSON.stringify(dir) + "]",
          'trust_level="trusted"',
        ]),
        "",
      ].join("\n"),
    );
    const f = await abrirEn();
    await instalar(f.pagina);
    assert.doesNotMatch(await readFile(config, "utf8"), /trusted_hash/);
    const pre = await proceso(t, home, repo);
    t.diagnostic(
      JSON.stringify(
        pre.hooks.map((h) => [
          h.eventName,
          h.source,
          h.handlerType,
          h.trustStatus,
        ]),
      ),
    );
    assert.deepEqual(pre.hooks.map((h) => h.eventName).sort(), [
      "preToolUse",
      "userPromptSubmit",
    ]);
    for (const h of pre.hooks) {
      assert.equal(h.server, "filum_proyecto");
      assert.equal(h.sourcePath, config);
      assert.notEqual(h.trustStatus, "trusted");
      await appendFile(
        config,
        "[hooks.state." +
          JSON.stringify(h.key) +
          "]\ntrusted_hash=" +
          JSON.stringify(h.currentHash) +
          "\n",
      );
    }
    await pre.cerrar();
    const app = await proceso(t, home, repo);
    assert.ok(app.hooks.every((h) => h.trustStatus === "trusted"));
    const uno = await app.iniciar(d),
      dos = await app.iniciar(d, otro);
    await dos("Leer la otra copia", pantalla);
    assert.equal(d.aperturas, 1);
    const inicio = performance.now();
    const eventos = await uno("¿Qué tengo seleccionado?", pantalla, (m) => {
      assert.match(JSON.stringify(m), /sólo con el MCP/);
      return contexto();
    });
    t.diagnostic(
      JSON.stringify({
        ms: Math.round(performance.now() - inicio),
        controles: eventos.map((e) => e.status),
        recibidos: app.resultados.map((r) => r.herramienta),
      }),
    );
    const m = app.resultados.find(
      (v) => v.hilo === uno.id && v.herramienta === "contexto",
    );
    assert.ok(m, JSON.stringify(eventos).slice(0, 670));
    const v = JSON.parse(m.resultado.content[0].text);
    assert.equal(v.archivo, "pagos.filum");
    assert.equal(v.seleccion, "guardar");
    assert.equal(d.aperturas, 1);
    await f.cerrar();
    await uno("Sin Filum", pantalla);
    assert.equal(d.aperturas, 2);
    const otra = await abrirEn();
    await uno("Volver a consultar", contexto);
    assert.equal(
      app.resultados.filter(
        (r) => r.hilo === uno.id && r.herramienta === "contexto",
      ).length,
      2,
    );
    await otra.cerrar();
    await app.cerrar();
  },
);

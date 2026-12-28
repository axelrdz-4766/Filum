// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Ensayo optativo con Codex local, sin cuenta. Demorar el proceso de Git
// del servicio después de que el mensaje ya haya encontrado su pizarra.
import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { writeFileSync } from "node:fs";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { laboratorio, instalar } from "./canal-proyecto.mjs";
import { abrir } from "./ayudas.mjs";
import { simulador, proceso } from "./codex-banco.mjs";

test(
  "C-119 · Codex recibe una denegación antes de agotar el plazo del editor",
  { timeout: 75000, skip: process.platform !== "linux" },
  async (t) => {
    const { repo, archivo, home, env, config } = await laboratorio(t);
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
        "[projects." + JSON.stringify(repo) + "]",
        'trust_level="trusted"',
        "",
      ].join("\n"),
    );
    const demora = join(home, "demora");
    await writeFile(
      join(home, "git"),
      [
        "#!/bin/sh",
        'if [ "$4" = "--show-toplevel" ] && test -f "$DEMORA"; then',
        '  mv "$DEMORA" "$DEMORA.consumida" && sleep 10',
        "fi",
        'exec /usr/bin/git "$@"',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    const f = await abrir(
      t,
      archivo,
      "/",
      {},
      {
        ...env,
        DEMORA: demora,
        PATH: home + ":" + process.env.PATH,
      },
    );
    await f.pagina.getByText(/Pizarra MCP/).waitFor();
    await f.pagina.locator('[data-paso="guardar"]').click();
    await instalar(f.pagina);
    const pre = await proceso(t, dirname(config), repo);
    assert.equal(pre.hooks.length, 2);
    for (const h of pre.hooks) {
      assert.equal(h.server, "filum_proyecto");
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
    const app = await proceso(t, dirname(config), repo);
    const pedir = await app.iniciar(d);
    const eventos = await pedir("Comprobar mi selección", () => {
      writeFileSync(demora, "control");
      return { namespace: "mcp__pantalla", name: "abrir", arguments: "{}" };
    });
    t.diagnostic(
      JSON.stringify({
        eventos: eventos.map((e) => [e.status, e.durationMs]),
        aperturas: d.aperturas,
      }),
    );
    assert.equal(await readFile(demora + ".consumida", "utf8"), "control");
    assert.equal(d.aperturas, 0);
    const bloqueo = eventos.find((e) => e.eventName === "preToolUse");
    assert.equal(bloqueo.status, "blocked");
    assert.ok(bloqueo.entries.some((e) => e.text?.includes("Reconecta")));
    await app.cerrar();
    await f.cerrar();
  },
);

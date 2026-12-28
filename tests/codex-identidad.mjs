// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { proyecto, git } from "./ayudas.mjs";
import { simulador, proceso, revisar } from "./codex-banco.mjs";

test(
  "C-108 · tres hilos en dos copias, disponibilidad tardía y llamadas entrelazadas",
  { timeout: 50000 },
  async (t) => {
    const repo = await proyecto(t),
      base = dirname(repo),
      otro = join(base, "Copia B"),
      home = join(base, "perfil");
    git(repo, "clone", "--quiet", "--local", repo, otro);
    assert.equal(
      git(repo, "rev-parse", "HEAD"),
      git(otro, "rev-parse", "HEAD"),
    );
    await mkdir(home);
    const config = join(home, "config.toml");
    const hook = JSON.parse(
      await readFile("src/codex/plantillas/hooks.json", "utf8"),
    );
    for (const [
      {
        hooks: [h],
      },
    ] of Object.values(hook.hooks)) {
      h.input.conversacion = "${session_id}";
      h.input.carpeta = "${cwd}";
    }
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
        ...[repo, otro].flatMap((x) => [
          "[projects." + JSON.stringify(x) + "]",
          'trust_level="trusted"',
        ]),
        "",
      ].join("\n"),
    );
    for (const dir of [repo, otro]) {
      const carpeta = join(dir, ".codex");
      await mkdir(carpeta);
      await writeFile(join(carpeta, "hooks.json"), JSON.stringify(hook));
      const sonda = fileURLToPath(
        new URL("./sonda-transporte.mjs", import.meta.url),
      );
      await writeFile(
        join(carpeta, "config.toml"),
        [
          "[mcp_servers.filum]",
          "command=" + JSON.stringify(process.execPath),
          "args=" + JSON.stringify([sonda, base]),
          "required=true",
          "",
        ].join("\n"),
      );
      await revisar(t, home, dir, config);
    }
    const app = await proceso(t, home, repo);
    const a = await app.iniciar(d);
    await a("Antes de abrir");
    await writeFile(join(base, "activo"), "");
    const b = await app.iniciar(d),
      c = await app.iniciar(d, otro);
    const hilos = [a, b, c];
    const esperados = new Map([
      [a.id, repo],
      [b.id, repo],
      [c.id, otro],
    ]);
    assert.equal(esperados.size, 3);
    // Impide que el primer chat termine su primera petición antes de que
    // hayan llegado los demás. Una cola global de último mensaje fallaría.
    let liberar,
      entradas = 0;
    const todos = new Promise((r) => (liberar = r));
    d.responder = async (r) => {
      if (r.input.at(-1).type === "function_call_output") return;
      if (++entradas === 3) liberar();
      await todos;
      return { namespace: "mcp__filum", name: "contexto", arguments: "{}" };
    };
    await Promise.all(hilos.map((h) => h("Consultar")));
    await a("Volver a consultar");
    await app.cerrar();
    const filas = (await readFile(join(base, "sonda"), "utf8"))
      .trim()
      .split("\n")
      .map(JSON.parse);
    const consultas = filas.filter((x) => x.nombre === "contexto");
    t.diagnostic(
      JSON.stringify(
        filas.map((x) => ({
          evento: x.nombre === "contexto" ? "lectura" : x.evento,
          hilo: hilos.findIndex((h) => h.id === x.conversacion),
          carpeta: x.carpeta === repo ? "A" : x.carpeta === otro ? "B" : "?",
          proceso: x.proceso === repo ? "A" : x.proceso === otro ? "B" : "?",
          transporte: x.transporte.slice(0, 5),

          abierto: x.abierto,
        })),
      ),
    );
    const recibidas = app.resultados.filter(
      (x) => x.herramienta === "contexto",
    );
    assert.equal(recibidas.length, 4);
    for (const x of recibidas)
      assert.deepEqual(JSON.parse(x.resultado.content[0].text), {
        abierto: true,
        conversacion: x.hilo,
      });
    assert.equal(filas.length, 13);
    const eventos = filas.filter(
      (x) => x.evento === "mensaje" && x.nombre === "turno_filum",
    );
    assert.equal(eventos.length, 5);
    assert.equal(new Set(eventos.map((x) => x.turno)).size, 5);
    assert.equal(eventos[0].abierto, false);
    assert.equal(eventos[0].conversacion, a.id);
    assert.equal(consultas.length, 4);
    for (const x of filas) {
      assert.equal(x.carpeta, esperados.get(x.conversacion));
      assert.equal(x.proceso, x.carpeta);
      assert.equal(x.hilo, x.conversacion);
      assert.ok(x.turno && !x.turno.includes("$"));
    }
    for (const x of consultas) {
      const grupo = filas.filter((y) => y.turno === x.turno);
      assert.deepEqual(
        grupo.map((y) => y.nombre),
        ["turno_filum", "turno_filum", "contexto"],
      );
      assert.equal(grupo[1].herramienta, "mcp__filum__contexto");
      assert.ok(
        grupo.every(
          (y) =>
            y.abierto &&
            y.transporte === x.transporte &&
            y.conversacion === x.conversacion,
        ),
      );
    }
    assert.deepEqual(
      hilos.map((h) => consultas.filter((x) => x.conversacion === h.id).length),
      [2, 1, 1],
    );
    assert.equal(new Set(consultas.map((x) => x.transporte)).size, 3);
  },
);

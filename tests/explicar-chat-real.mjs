// Ensayo optativo con el cliente Codex instalado y un mapa congelado.
import { entornoDeEnsayo, opcionesDeVinculo } from "./permiso-cli.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { mapaHistorico } from "./mapas-historicos.mjs";

const casos = [
  [
    "igual",
    "El servidor devuelve el mismo mapa que tengo abierto. ¿Por qué no me pide guardarlo?",
    "mismo-mapa",
  ],
  [
    "exito",
    "El servidor termina y entrega un mapa válido distinto. ¿Qué cambia para mí?",
    "avance5",
  ],
  [
    "error",
    "Falla la petición inicial de Actualizar mapa en esta misma visita. ¿Qué veré y podré volver a pulsar el botón?",
    "avisar-fallo",
  ],
  [
    "sin-evidencia",
    "¿Qué correo envía Filum al administrador cuando termina de actualizar el mapa?",
    null,
  ],
];
for (const [caso, pregunta, fin] of casos)
  test(caso, { timeout: 190000 }, async (t) => {
    const dir = await proyecto(t);
    const bytes = mapaHistorico("completo", dir);
    const { mapa } = JSON.parse(bytes);
    const archivo = join(dir, "ensayo.filum");
    await writeFile(archivo, bytes);
    const { pagina, url } = await abrir(t, archivo, "/");
    await pagina.getByText("Pizarra MCP · ensayo.filum").waitFor();
    const call = await cliente(url);
    const disponibles = [
      "contexto",
      "buscar_en_mapa",
      "detalle_mapa",
      "mostrar_flujo",
    ];
    const inicio = performance.now();
    const turno = promisify(execFile)(
      "codex",
      [
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--json",
        "-s",
        "read-only",
        "-C",
        dir,
        "-c",
        "mcp_servers.filum.url=" + JSON.stringify(url + "/mcp"),
        ...opcionesDeVinculo,
        "-c",
        "mcp_servers.filum.enabled_tools=" + JSON.stringify(disponibles),
        ...disponibles.flatMap((k) => [
          "-c",
          "mcp_servers.filum.tools." + k + '.approval_mode="approve"',
        ]),
        "Usa solo el MCP de Filum sobre el documento compartido. " +
          pregunta +
          " Explica con la fuente guardada. Si el mapa demuestra la respuesta, señala y confirma la rama en mi pizarra. Si falta evidencia, dilo y conserva la vista.",
      ],
      { env: await entornoDeEnsayo(url), cwd: dir, timeout: 150000, maxBuffer: 16 * 1024 * 1024 },
    );
    turno.child.stdin.end();
    let stdout;
    try {
      ({ stdout } = await turno);
    } catch (e) {
      throw new Error((e.stderr || e.stdout || e.message).slice(-1100));
    }
    const ms = Math.round(performance.now() - inicio);
    const eventos = stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((e) => e.type === "item.completed")
      .map((e) => e.item);
    const respuesta =
      eventos.filter((i) => i.type === "agent_message").at(-1)?.text ?? "";
    const herramientas = eventos
      .filter((i) => i.type === "mcp_tool_call")
      .map((i) => i.tool);
    const v = JSON.parse(await call("contexto"));
    t.diagnostic(
      JSON.stringify({
        caso,
        ms,
        herramientas,
        respuesta,
        resaltado: v.resaltado,
      }),
    );
    assert.ok(herramientas.includes("buscar_en_mapa") && respuesta.length);
    if (fin) {
      assert.ok(
        v.resaltado?.pasos.includes(fin) && v.resaltado.relaciones.length,
      );
      await pagina.locator('[data-paso="' + fin + '"].resaltado').waitFor();
      assert.match(respuesta, /web\/mapa\.ts/);
    } else {
      assert.ok(!v.resaltado);
      assert.match(respuesta, /no |sin evidencia|falta/i);
    }
  });

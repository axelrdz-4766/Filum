// Ensayo explícito de la entrada de mapeo desde el chat con una cuenta Codex local.
import { entornoDeEnsayo, opcionesDeVinculo } from "./permiso-cli.mjs";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { abrir, proyecto } from "./ayudas.mjs";

test(
  "Una sesión nueva mapea un repositorio ajeno por MCP",
  { timeout: 240000 },
  async (t) => {
    const dir = await proyecto(t);
    await writeFile(
      join(dir, "etiqueta.mjs"),
      "export function etiqueta(texto) { return texto.trim() || 'Sin nombre'; }\n",
    );
    const nombre = "ejemplo.filum";
    await writeFile(
      join(dir, nombre),
      JSON.stringify({ id: "ejemplo", formato: 2, pasos: [], conexiones: [] }),
    );
    const taller = await abrir(t, join(dir, nombre), "/");
    await taller.pagina.getByText("Pizarra MCP · " + nombre).waitFor();
    const permitidas = ["mapear_repo", "leer_fuente_mapa", "entregar_mapa", "contexto"];
    const args = [
      "exec",
      "--ignore-user-config",
      "--ephemeral",
      "--json",
      "-s",
      "read-only",
      "-C",
      dir,
      "-c",
      "mcp_servers.filum.url=" + JSON.stringify(taller.url + "/mcp"),
      ...opcionesDeVinculo,
      "-c",
      "mcp_servers.filum.enabled_tools=" + JSON.stringify(permitidas),
      ...permitidas.flatMap((k) => [
        "-c",
        "mcp_servers.filum.tools." + k + '.approval_mode="approve"',
      ]),
      "Mapea este repo con Filum. Sigue la guía del taller y entrega sus acciones y su cobertura por MCP. Deja el documento listo para que yo pulse Guardar.",
    ];
    const turno = promisify(execFile)("codex", args, {
      env: await entornoDeEnsayo(taller.url, "trabajar"),
      cwd: dir,
      timeout: 200000,
      maxBuffer: 8 * 1024 * 1024,
    });
    turno.child.stdin.end();
    const { stdout } = await turno;
    const eventos = stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    for (const e of eventos) {
      if (
        e.type === "item.completed" &&
        e.item.type === "mcp_tool_call" &&
        e.item.status !== "completed"
      ) {
        t.diagnostic(
          JSON.stringify({
            herramienta: e.item.tool,
            argumentos: e.item.arguments,
            error: e.item.error,
            resultado: e.item.result,
          }),
        );
      }
      if (e.type === "item.completed" && e.item.type === "agent_message")
        t.diagnostic(e.item.text);
    }
    const llamadas = stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter(
        (e) => e.type === "item.completed" && e.item.type === "mcp_tool_call",
      )
      .map((e) => [e.item.tool, e.item.status]);
    t.diagnostic(JSON.stringify(llamadas));
    for (const k of ["mapear_repo", "entregar_mapa"])
      assert.ok(llamadas.some(([tool, s]) => tool === k && s === "completed"));
    const estado = await (
      await fetch(taller.url + "/api/mapa/estado?documento_id=ejemplo")
    ).json();
    assert.equal(estado.estado, "listo");
    assert.ok(estado.mapa.cobertura["etiqueta.mjs"]);
    assert.ok(
      Object.values(estado.mapa.acciones).some((a) =>
        a.fuentes.some((f) => f.ruta === "etiqueta.mjs" && f.huella),
      ),
    );
    t.diagnostic(
      Object.values(estado.mapa.acciones)
        .map((a) => a.nombre)
        .join(", "),
    );
  },
);

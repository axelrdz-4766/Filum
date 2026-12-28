// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Explicit, authenticated live evaluation. The ordinary test suite never invokes Codex.
import { entornoDeEnsayo, opcionesDeVinculo } from "./permiso-cli.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";

const ejecutar = promisify(execFile);
async function chat(t, repo, url, prompt, esperadas) {
  const modelo = process.env.FILUM_CODEX_MODEL;
  const args = [
    "exec",
    "--ignore-user-config",
    "--ephemeral",
    "--json",
    "-s",
    "read-only",
    "-C",
    repo,
    "-c",
    "mcp_servers.filum.url=" + JSON.stringify(url + "/mcp"),
    ...opcionesDeVinculo,
    "-c",
    "mcp_servers.filum.required=true",
    "-c",
    "mcp_servers.filum.enabled_tools=" + JSON.stringify(esperadas),
    // Only the requested Filum calls on this fixture's ephemeral localhost server.
    ...esperadas.flatMap((tool) => [
      "-c",
      `mcp_servers.filum.tools.${tool}.approval_mode="approve"`,
    ]),
    ...(modelo ? ["-m", modelo] : []),
    prompt,
  ];
  t.diagnostic("Petición: " + prompt);
  let stdout;
  try {
    const turno = ejecutar("codex", args, {
      env: await entornoDeEnsayo(url, esperadas.includes("proponer") ? "dibujar" : "explorar"),
      cwd: repo,
      timeout: 210000,
      maxBuffer: 8 * 1024 * 1024,
    });
    // Codex reads additional input when its stdin is a pipe.
    turno.child.stdin.end();
    ({ stdout } = await turno);
  } catch (e) {
    const eventos = (e.stdout ?? "")
      .split("\n")
      .filter((l) => l.includes('"error"'))
      .slice(-3);
    throw new Error(
      "Codex no completó el turno: " +
        (eventos.join("\n") || String(e.stderr).slice(-800)),
    );
  }
  const eventos = stdout
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const items = eventos
    .filter((e) => e.type === "item.completed")
    .map((e) => e.item);
  const llamadas = items.filter((i) => i.type === "mcp_tool_call");
  t.diagnostic(
    "Llamadas observadas: " +
      llamadas.map((i) => i.server + "/" + i.tool + " " + i.status).join(", "),
  );
  const texto = items
    .filter((i) => i.type === "agent_message")
    .map((i) => i.text)
    .join("\n");
  t.diagnostic("Respuesta: " + texto);
  for (const i of llamadas.filter((i) => i.status !== "completed"))
    t.diagnostic("Error MCP: " + JSON.stringify(i.error ?? i.result));
  for (const tool of esperadas)
    assert.ok(
      llamadas.some((i) => i.tool === tool && i.status === "completed"),
      "Falta llamada MCP real " + tool,
    );
  return texto;
}
test("Codex real dibuja Vacío, explica al reabrir y reconoce lo conservado", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "nota.filum");
  const decision = {
    id: "texto",
    nombre: "¿Tiene texto?",
    tipo: "decision",
    x: 60,
    y: 120,
    regla: "Revisar el contenido",
    motivo: "",
    borrador: "",
    fuente: "",
  };
  const d = {
    formato: 1,
    id: "nota-fixture",
    pasos: [decision],
    conexiones: [],
  };
  const vecino = JSON.stringify({ ...d, id: "vecino" });
  await writeFile(archivo, JSON.stringify(d));
  await writeFile(join(repo, "vecino.filum"), vecino);
  const s = await abrir(t, archivo, "/");
  await s.pagina
    .getByRole("button", { name: "¿Tiene texto?", exact: true })
    .click();
  await s.pagina.getByText("Pizarra MCP · nota.filum").waitFor();
  await chat(
    t,
    repo,
    s.url,
    "Usa solamente MCP Filum. Desde la decisión seleccionada, dibuja una salida etiquetada «Vacío» hacia una acción nueva llamada «Volver al editor». Conserva el resto.",
    ["contexto", "proponer"],
  );
  const p = s.pagina;
  await p
    .getByRole("button", { name: "Volver al editor", exact: true })
    .click();
  await p.getByLabel("Nombre del paso").fill("Corregir mi nota");
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const guardado = JSON.parse(await readFile(archivo));
  assert.equal(guardado.conexiones.length, 1);
  assert.equal(guardado.conexiones[0].etiqueta, "Vacío");
  t.diagnostic(
    "Primera intervención: " +
      JSON.stringify(guardado.ultima.cambio ?? guardado.ultima.resultado),
  );
  await s.cerrar();
  const nuevo = await abrir(t, archivo, "/");
  await nuevo.pagina
    .getByRole("button", { name: "¿Tiene texto?", exact: true })
    .click();
  await nuevo.pagina.getByText("Pizarra MCP · nota.filum").waitFor();
  async function explicar() {
    const texto = await chat(
      t,
      repo,
      nuevo.url,
      "Usa solo contexto de MCP Filum. Explica el grafo actual (documento.pasos y documento.conexiones). Devuelve JSON con nombres (array de nombres de pasos actuales), y destino_vacio (nombre del destino actual desde ¿Tiene texto? por Vacío, o null si no existe esa conexión).",
      ["contexto"],
    );
    return JSON.parse(
      texto.slice(texto.indexOf("{"), texto.lastIndexOf("}") + 1),
    );
  }
  const antes = await explicar();
  assert.equal(antes.destino_vacio, "Corregir mi nota");
  await nuevo.pagina
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  await nuevo.pagina.getByText(/Deshacer parcial/).waitFor();
  const despues = await explicar();
  assert.equal(despues.destino_vacio, null);
  assert.deepEqual(
    despues.nombres.sort(),
    ["Corregir mi nota", "¿Tiene texto?"].sort(),
  );
  assert.equal(await readFile(join(repo, "vecino.filum"), "utf8"), vecino);
});

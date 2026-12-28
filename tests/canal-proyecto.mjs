// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { join, resolve, dirname } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { proyecto, abrir, git, alCerrar } from "./ayudas.mjs";
import { paso } from "./contratos-ayudas.mjs";

export const boton = (p, name) => p.getByRole("button", { name, exact: true });
export async function laboratorio(t) {
  const repo = await proyecto(t),
    base = dirname(repo),
    home = join(base, "Usuario de prueba"),
    otro = repo + " clon";
  const archivo = join(repo, "pagos.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      id: "pagos",
      formato: 7,
      pasos: [{ ...paso, regla: "De A" }],
      conexiones: [],
    }),
  );
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "Pizarra");
  git(repo, "clone", "-q", repo, otro);
  const config = join(home, ".codex", "config.toml");
  await mkdir(dirname(config), { recursive: true });
  const env = {
    HOME: home,
    LC_ALL: "",
    LC_MESSAGES: "es_MX.UTF-8",
    CODEX_HOME: dirname(config),
    XDG_CONFIG_HOME: join(home, ".config"),
  };
  const abrirEn = async (dir = repo) => {
    const f = await abrir(t, dir, "/", {}, env);
    f.pagina.setDefaultTimeout(7000);
    await f.pagina.getByText(/Pizarra MCP/).waitFor();
    await f.pagina.locator("[data-paso=guardar]").click();
    return f;
  };
  return { repo, otro, archivo, home, config, env, abrirEn };
}
export async function instalar(p, agente = "Codex Desktop", duracion) {
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.getByLabel("Cliente del proyecto").selectOption({ label: agente });
  if (duracion) await p.getByLabel("Duración del acceso").selectOption(duracion);
  await boton(p, "Activar para este proyecto").click();
  await p.getByText("Proyecto conectado", { exact: true }).waitFor();
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "activo-" + agente + ".png"),
    });
  await p.keyboard.press("Escape");
}
export async function stdio(t, cwd, env, tipo = "codex") {
  const proc = spawn(
    resolve(process.env.FILUM_BIN ?? "target/debug/filum"),
    ["--mcp", tipo],
    {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const fin = once(proc, "exit");
  alCerrar(t, async () => {
    proc.stdin.end();
    await fin;
  });
  const lineas = createInterface({ input: proc.stdout });
  let id = 0;
  async function rpc(method, params) {
    const resp = Promise.race([
      once(lineas, "line"),
      fin.then(() => {
        throw Error("El conector terminó");
      }),
    ]);
    proc.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n",
    );
    const res = JSON.parse((await resp)[0]);
    assert.equal(res.id, id);
    if (res.error) throw Error(res.error.message);
    return res.result;
  }
  const r = await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "Prueba", version: "1" },
  });
  assert.match(r.instructions, /Filum/);
  proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.ok(
    (await rpc("tools/list", {})).tools.find(
      (t) => t.name === (tipo === "cursor" ? "filum_contexto" : "contexto"),
    ),
  );
  return async (name, args = {}, hilo = "chat-prueba") => {
    const r = await rpc("tools/call", {
      name,
      arguments: args,
      _meta: { threadId: hilo },
    });
    if (r.isError) throw Error(r.content[0].text);
    return name === "proponer"
      ? r.content[0].text
      : JSON.parse(r.content[0].text);
  };
}

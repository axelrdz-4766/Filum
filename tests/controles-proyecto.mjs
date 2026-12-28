// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Ensayo del formato del cliente. Ejecuta la orden instalada, sin cuentas.
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { laboratorio, instalar, boton, stdio } from "./canal-proyecto.mjs";
import { ventanas } from "./ventanas-ayudas.mjs";

export const json = async (f) => JSON.parse(await readFile(f, "utf8"));
export const poner = async (f, data) => writeFile(f, JSON.stringify(data));
export async function escenario(t, cliente) {
  const lab = await laboratorio(t);
  const { home } = lab;
  // No consultar ni modificar perfiles fuera del laboratorio.
  Object.assign(lab.env, {
    CLAUDE_CONFIG_DIR: "",
    GEMINI_CLI_HOME: "",
    USERPROFILE: home,
  });
  const carpeta = join(home, "." + cliente);
  await mkdir(carpeta, { recursive: true });
  return { ...lab, carpeta };
}
export function evento(command, cwd, env, datos) {
  const texto = execFileSync("/bin/sh", ["-c", command], {
    cwd,
    env: { ...env, PATH: process.env.PATH },
    input: JSON.stringify(datos),
    timeout: 6500,
    encoding: "utf8",
  });
  return JSON.parse(texto);
}
export async function salas(t, lab, agente, slug) {
  const { archivo, repo, otro, home, env } = lab;
  const dos = join(repo, "entrada.filum");
  await writeFile(dos, await readFile(archivo));
  const s = await ventanas(
    t,
    home,
    [archivo, dos, join(otro, "pagos.filum")],
    env,
  );
  await instalar(s.paginas[0], agente);
  const call = await stdio(t, repo, env, slug);
  async function elegir(i, reason) {
    const id = reason.match(/código ([a-z0-9]{6})/i)?.[1];
    assert.ok(id, reason);
    const p = s.paginas[i],
      el = p.locator("#clientesMcp article").filter({ hasText: id });
    await p.locator("#estadoMcp").click();
    await boton(el, "Conectar").click();
    await boton(el, "Retirar acceso").waitFor();
    await p.keyboard.press("Escape");
    return id;
  }
  return { ...s, call, elegir };
}

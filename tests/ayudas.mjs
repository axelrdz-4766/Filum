// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";

const binario = resolve(process.env.FILUM_BIN ?? "target/debug/filum");
function git(repo, ...args) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
  }).trimEnd();
}

// Node ejecuta los cierres en orden de registro. Antes de retirar el repo
// hay que detener las vistas y los clientes MCP que lo usan como directorio.
const cierres = new WeakMap();
export function alCerrar(t, cerrar) {
  let fin;
  const unaVez = () => (fin ??= cerrar());
  if (!cierres.has(t)) cierres.set(t, new Set());
  cierres.get(t).add(unaVez);
  t.after(unaVez);
}
// Windows puede retener brevemente un directorio al terminar sus procesos.
const limpiar = (ruta) =>
  rm(ruta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
export async function carpetaTemporal(t, prefijo) {
  const carpeta = await mkdtemp(join(tmpdir(), prefijo));
  t.after(async () => {
    await Promise.all([...(cierres.get(t) ?? [])].map((cerrar) => cerrar()));
    await limpiar(carpeta);
  });
  return carpeta;
}
async function proyecto(t) {
  const carpeta = await carpetaTemporal(t, "filum-taller-");
  const repo = join(carpeta, "Proyecto de prueba");
  await mkdir(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.name", "Filum ensayo");
  git(repo, "config", "user.email", "ensayo@example.invalid");
  git(
    repo,
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "Inicio",
    "--allow-empty",
  );
  return repo;
}

async function abrir(t, repo, ruta = "/clasico", opciones = {}, entorno = {}) {
  const config=await mkdtemp(join(tmpdir(),"filum-config-"));

  const proceso = spawn(binario, Array.isArray(repo) ? repo : [repo], {
    env: { ...process.env, XDG_CONFIG_HOME: config, ...entorno, FILUM_PORT: entorno.FILUM_PORT ?? "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const termino = once(proceso, "exit");
  let navegador;
  let cerrado = false;
  async function cerrar() {
    if (cerrado) return;
    cerrado = true;
    await navegador?.close();
    proceso.kill();
    await termino;
  }
  alCerrar(t, cerrar);
  t.after(() => limpiar(config));
  const lineas = createInterface({ input: proceso.stdout });
  const [linea] = await Promise.race([
    once(lineas, "line"),
    termino.then(() => {
      throw new Error("Filum terminó antes de iniciar");
    }),
  ]);
  const url = linea.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(url, linea);
  navegador = await chromium.launch({
    executablePath: process.env.FILUM_CHROMIUM || undefined,
  });
  // Al cerrar una pestaña el perfil debe sobrevivir para entregar su aviso
  // de salida. Con navegador.newPage() el cierre destruye también el perfil.
  const perfil = await navegador.newContext({
    locale: "es-MX",
    viewport: { width: 1240, height: 900 },
    ...opciones,
  });
  const pagina = await perfil.newPage();
  await pagina.goto(url + ruta);
  if (ruta === "/clasico")
    await pagina.waitForFunction(
      () => !document.querySelector("#campos").disabled,
    );
  return { pagina, cerrar, url, navegador, proceso };
}

export async function abrirDetallesPaso(p) {
  const ficha = p.locator(".inspector");
  const campo = ficha.getByRole("textbox", { name: "Qué debe pasar", exact: true });
  if (!await campo.isVisible()) {
    await ficha.getByText("Detalles del paso", { exact: true }).click();
  }
  await campo.waitFor();
}

export { git, proyecto, abrir };

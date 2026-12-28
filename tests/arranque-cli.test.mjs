// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join, resolve } from "node:path";
import { mkdtemp, writeFile, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { alCerrar, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const bin = resolve(process.env.FILUM_BIN ?? "target/debug/filum");
async function taller(t, repo, args = [], locale = "es_MX") {
  const env = { ...process.env, LC_ALL: locale, XDG_CONFIG_HOME: join(repo,".git","perfil") };
  delete env.FILUM_PORT;
  const child = spawn(bin, args, { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] });
  const fin = once(child, "exit");
  alCerrar(t, async () => {
    if (child.exitCode === null) child.kill();
    await fin;
  });
  let texto = "",
    errores = "";
  child.stderr.on("data", (b) => {
    errores += b;
  });
  const inicio = new Promise((resolver) =>
    child.stdout.on("data", (b) => {
      texto += b;
      const url = texto.match(/^Filum · (http:\/\/127\.0\.0\.1:\d+)\r?\n/)?.[1];
      if (url && texto.includes(url + "/mcp")) resolver(url);
    }),
  );
  const url = await Promise.race([
    inicio,
    fin.then(() => {
      throw Error(errores);
    }),
  ]);
  return { url, registro: () => texto + errores };
}

test(
  "Desde dos carpetas, cada enlace del taller y del MCP conserva su documento",
  { timeout: 28000 },
  async (t) => {
    const web = await chromium.launch({ executablePath: process.env.FILUM_CHROMIUM || undefined });
    t.after(() => web.close());
    const activos = [];
    for (const n of [1, 2]) {
      const raiz = await proyecto(t);
      const archivo = "entrega" + n + ".filum",
        ruta = join(raiz, archivo);
      const cuerpo = JSON.stringify({ id: "prueba-" + n, formato: 7, pasos: [], conexiones: [] });
      await writeFile(ruta, cuerpo);
      const sesion = await taller(t, raiz, n === 1 ? [] : [raiz]);
      t.diagnostic("Enlace del proyecto " + n + " · " + sesion.url);
      const p = await web.newPage({locale:"es-MX"});
      await p.goto(sesion.url);
      // Una sola pizarra se reconoce sin otra elección manual.
      await p
        .getByText("Pizarra MCP · " + archivo, { exact: true })
        .waitFor({ timeout: 5000 });
      const call = await cliente(sesion.url);
      activos.push({ ...sesion, archivo, call, cuerpo, ruta });
    }
    assert.notEqual(activos[0].url, activos[1].url);
    assert.match(activos[1].registro(), /4371.*ocupado/);
    for (const { url, archivo, call, registro, cuerpo, ruta } of activos) {
      assert.ok(registro().includes(url + "/mcp"));
      const ctx = JSON.parse(await call("contexto", { alcance: "orientacion" }));
      assert.equal(ctx.archivo, archivo);
      assert.equal(await readFile(ruta, "utf8"), cuerpo);
      const ajeno = activos.find((s) => s.url !== url).url;
      assert.equal(
        (await fetch(url + "/api/documentos", { headers: { Origin: ajeno } })).status,
        403,
      );
    }
  },
);

test("Reservar un puerto concreto no admite sustituciones ni deja una práctica parcial", async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), "filum-abrir-"));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const activo = await taller(t, await proyecto(t));
  const puerto = new URL(activo.url).port;
  for (const [valor, mensaje] of [
    [puerto, /puerto .*ocupado.*FILUM_PORT=0/i],
    ["otro", /65535.*FILUM_PORT/],
    ["65536", /65535.*FILUM_PORT/],
  ]) {
    const r = spawnSync(bin, ["--practica", carpeta], {
      env: { ...process.env, LC_ALL: "es_MX", XDG_CONFIG_HOME: join(carpeta, "perfil"), FILUM_PORT: valor },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, mensaje);
    assert.equal(r.stdout, "");
    assert.deepEqual(await readdir(carpeta), []);
  }
  assert.equal((await fetch(activo.url)).status, 200);
  const r = spawnSync(bin, [join(carpeta, "ausente")], {
    env: { ...process.env, LC_ALL: "es_MX", XDG_CONFIG_HOME: join(carpeta, "perfil"), FILUM_PORT: "0" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ruta|carpeta|archivo/);
});

test("English CLI preserves the exact folder and distinguishes a second server from a reserved port", async (t) => {
  const repo = await proyecto(t);
  const first = await taller(t, repo);
  const second = await taller(t, repo, [], "en_GB");
  assert.equal((await fetch(second.url)).status, 200);
  assert.notEqual(first.url, second.url);
  assert.match(second.registro(), /Port 4371 is in use/);
  assert.ok(second.registro().includes("MCP link for this board · " + second.url + "/mcp"));

  function error(args, port = "0") {
    const result = spawnSync(bin, args, {
      env: { ...process.env, LC_ALL: "en_US", FILUM_PORT: port, XDG_CONFIG_HOME: join(repo, ".git", "perfil") },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    return result.stderr;
  }
  const file = join(repo, "Mi sesión.filum");
  assert.ok(error([file]).includes("Could not open path " + file));
  assert.match(error(["--practica", repo]), /outside a repository/);
  assert.match(error([repo], "bad"), /number between 0 and 65535/);
  assert.match(error([repo], new URL(first.url).port), /in use.*FILUM_PORT=0/);
  assert.equal((await fetch(first.url)).status, 200);
});

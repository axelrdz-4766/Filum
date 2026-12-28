// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, realpath, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { abrir, carpetaTemporal, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const bin = resolve(process.env.FILUM_BIN ?? "target/debug/filum");
async function carpeta(t) {
  return carpetaTemporal(t, "práctica con espacio ");
}
async function verificarRuta(repo, padre) {
  const destino = await realpath(repo);
  assert.equal(dirname(destino), await realpath(padre));
  assert.match(basename(destino), /^filum-pedido-.+/);
}
test("Fallar al crear una práctica conserva el repositorio y el directorio de destino", async (t) => {
  const repo = await proyecto(t);
  const padre = await carpeta(t);
  const ajeno = join(repo, "datos");
  await mkdir(ajeno);
  const antes = git(repo, "rev-parse", "HEAD");
  const lanzar = (base, extra = {}) =>
    spawnSync(bin, ["--practica", base], {
      encoding: "utf8",
      timeout: 7000,
      env: { ...process.env, XDG_CONFIG_HOME: join(padre, "perfil"), LC_ALL: "es_MX", FILUM_PORT: "0", ...extra },
    });
  for (const dir of [repo, ajeno]) {
    const r = lanzar(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fuera de un repositorio/);
  }
  assert.equal(git(repo, "rev-parse", "HEAD"), antes);
  assert.deepEqual(await readdir(ajeno), []);
  const r = lanzar(padre, { PATH: "" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Git/);
  assert.deepEqual(await readdir(padre), []);
  const externo = lanzar(padre, { GIT_DIR: join(repo, ".git") });
  assert.equal(externo.status, 1);
  assert.match(externo.stderr, /GIT_DIR/);
  assert.deepEqual(await readdir(padre), []);
});

test("El pedido trae un ejemplo modificable y una prueba que lo contradice. No inicia un agente ni toca otra carpeta", async (t) => {
  const padre = await carpeta(t);
  const vecino = join(padre, "pedidos.mjs");
  await writeFile(vecino, "Este archivo pertenece a la persona");
  const {
    pagina: p,
    url,
    cerrar,
  } = await abrir(t, ["--practica", padre], "/", { viewport: { width: 1220, height: 800 } });
  p.setDefaultTimeout(8000);
  const observadas = [];
  p.on("request", (r) => {
    if (/contratos\/preparar|mapa\/iniciar|ejecuciones\/iniciar/.test(r.url()))
      observadas.push(r.url());
  });
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
  await guia.getByText(/tres espacios/i).waitFor();
  const repo = (await (await p.request.get(url + "/api/documentos")).json()).repo;
  await verificarRuta(repo, padre);
  assert.equal(git(repo, "branch", "--show-current"), "main");
  assert.equal(git(repo, "remote"), "");
  assert.equal(git(repo, "status", "--porcelain"), "");
  assert.deepEqual(git(repo, "ls-files").split("\n"), ["pedidos.mjs", "pedidos.test.mjs"]);
  const anterior = git(repo, "rev-parse", "HEAD");
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "pedidos.test.mjs"], {
    cwd: repo,
    // Node omite una segunda invocación de --test si hereda el contexto del padre.
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /# fail 1/);
  assert.match(r.stdout, /# pass 2/);
  assert.match(r.stdout, /not ok 1 .*dirección/);
  const m = await cliente(url);
  const contexto = JSON.parse(await m("contexto", { alcance: "orientacion" }));
  assert.equal(contexto.seleccion, "datos");
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, "reto.png") });
  await guia.getByRole("button", { name: "Proponer cambio aquí" }).click();
  const texto = p.getByLabel("Qué cambia");
  assert.equal(await texto.inputValue(), "");
  await p.getByRole("button", { name: "Usar el borrador del paso" }).click();
  assert.match(await texto.inputValue(), /si la dirección solo tiene espacios/);
  await texto.fill("Quiero algo distinto.");
  await p.getByRole("button", { name: "Cancelar" }).click();
  await p.getByRole("button", { name: "Guardar", exact: true }).click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const guardado = JSON.parse(await readFile(join(repo, "pedido.filum")));
  assert.equal(guardado.id, contexto.documento_id);
  assert.equal(guardado.contratos?.length ?? 0, 0);
  assert.equal(git(repo, "rev-parse", "HEAD"), anterior);
  assert.deepEqual(observadas, []);
  await cerrar();
  const { pagina: otra } = await abrir(t, repo, "/");
  await otra
    .getByText("Pizarra MCP · pedido.filum", { exact: true })
    .waitFor({ timeout: 8000 });
  assert.equal(await otra.locator(".nodo").count(), 6);
  const segunda = await abrir(t, ["--practica", padre], "/", {
    viewport: { width: 320, height: 670 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const b = segunda.pagina;
  await b.getByRole("button", { name: "Proponer cambio aquí" }).tap({ timeout: 8000 });
  await b.getByRole("button", { name: "Usar el borrador del paso" }).tap();
  assert.match(await b.getByLabel("Qué cambia").inputValue(), /solo tiene espacios/);
  assert.equal(await b.evaluate(() => document.documentElement.scrollWidth), 320);
  const otraRepo = (await (await b.request.get(segunda.url + "/api/documentos")).json()).repo;
  await verificarRuta(otraRepo, padre);
  assert.notEqual(otraRepo, repo);
  assert.equal(git(otraRepo, "status", "--porcelain"), "");
  assert.equal(await readFile(vecino, "utf8"), "Este archivo pertenece a la persona");
});

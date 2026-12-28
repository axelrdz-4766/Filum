// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { abrir, proyecto } from "./ayudas.mjs";

async function carpeta(t, ...nombres) {
  const repo = await proyecto(t);
  for (const id of nombres) {
    const dibujo = { id, formato: 2, pasos: [], conexiones: [] };
    await writeFile(join(repo, id + ".filum"), JSON.stringify(dibujo));
  }
  return repo;
}

const apertura = "**/api/documentos/abrir";
async function demorar(pagina) {
  const recibida = Promise.withResolvers();
  const continuar = Promise.withResolvers();
  await pagina.route(apertura, async (ruta) => {
    recibida.resolve();
    await continuar.promise;
    await ruta.continue();
  }, { times: 1 });
  return { recibida: recibida.promise, liberar: continuar.resolve };
}

test("La lectura inicial no ofrece crear otro dibujo a mitad de la apertura", async (t) => {
  const { pagina } = await abrir(t, await carpeta(t, "abrir"), "/");
  const titulo = pagina.getByText("Pizarra MCP · abrir.filum", { exact: true });
  await titulo.waitFor();
  const pausa = await demorar(pagina);
  await pagina.reload();
  await pausa.recibida;
  try {
    assert.ok(await pagina.getByRole("button", {name: "Crear documento"}).isHidden());
    assert.ok(await pagina.locator("#menuArchivos").isDisabled());
    assert.ok(await pagina.getByText("Abriendo pizarra…").isVisible());
  } finally {
    pausa.liberar();
  }
  await titulo.waitFor();
  await pagina.locator("#menuArchivos").click();
  await pagina.getByRole("button", {name: "Crear documento"}).waitFor();
});

test("Una apertura fallida permite recuperar el archivo en la misma ventana", async (t) => {
  const { pagina } = await abrir(t, await carpeta(t, "fallo"), "/");
  const titulo = pagina.getByText("Pizarra MCP · fallo.filum", { exact: true });
  await titulo.waitFor();
  await pagina.route(apertura, ruta => ruta.abort(), { times: 1 });
  await pagina.reload();
  await pagina.locator("#errorApertura").waitFor({ timeout: 8000 });
  assert.match(await pagina.locator("#errorApertura").textContent(), /pizarra/);
  assert.ok(await pagina.getByRole("button", {name: "Crear documento"}).isVisible());
  await pagina.getByRole("button", {name: "Reintentar", exact: true}).press("Enter");
  await titulo.waitFor();
  assert.ok(await pagina.locator("#errorApertura").isHidden());
});

test("Una respuesta tardía no reemplaza la nueva pizarra elegida por la persona", async (t) => {
  const repo = await carpeta(t, "anterior", "vecina");
  const original = await readFile(join(repo, "anterior.filum"));
  const { pagina } = await abrir(t, repo, "/");
  const pausa = await demorar(pagina);
  await pagina.getByRole("button", { name: "anterior.filum", exact: true }).click();
  await pausa.recibida;
  const respuesta = pagina.waitForResponse(apertura);
  try {
    await pagina.locator("#nombre").fill("Personal");
    await pagina.getByRole("button", { name: "Crear documento" }).click();
    await pagina.getByText("Pizarra MCP · Personal.filum", { exact: true }).waitFor();
  } finally {
    pausa.liberar();
  }
  assert.equal(await (await respuesta).finished(), null);
  await pagina.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
  assert.equal(await pagina.locator("#titulo").textContent(), "Personal.filum");
  await pagina.locator("#save").click();
  await pagina.getByText("Documento guardado.", {exact: true}).waitFor();
  assert.notEqual(JSON.parse(await readFile(join(repo, "Personal.filum"))).id, "anterior");
  assert.deepEqual(await readFile(join(repo, "anterior.filum")), original);
});

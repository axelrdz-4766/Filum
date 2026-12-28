// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { paso } from "./contratos-ayudas.mjs";

const archivo = (nombre) =>
  JSON.stringify({ id: nombre, formato: 7, pasos: [{ ...paso, nombre }], conexiones: [] });
const boton = (p, name) => p.getByRole("button", { name, exact: true });
const editar = async (p, v) => {
  await p.locator(".nodo[data-paso=guardar]").click();
  await p.getByLabel("Nombre del paso").fill(v);
};
function libre(p) {
  return p.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return (
      r.left >= 0 &&
      r.right <= innerWidth &&
      e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    );
  });
}
test("Dos talleres, una colisión real y una copia sin perder la segunda edición", async (t) => {
  const repo = await proyecto(t),
    ruta = join(repo, "nota.filum");
  await writeFile(ruta, archivo("original"));
  const { pagina: a } = await abrir(t, ruta, "/");
  const { pagina: p } = await abrir(t, ruta, "/", {
    hasTouch: true,
    viewport: { width: 320, height: 690 },
  });
  p.setDefaultTimeout(8000);
  await editar(a, "Ya guardada");
  await editar(p, "Mi cambio");
  await boton(a, "Guardar").click();
  await a.getByText("Documento guardado.", { exact: true }).waitFor();
  const base = await readFile(ruta);
  assert.equal(JSON.parse(base).pasos[0].nombre, "Ya guardada");
  const post = () => p.waitForResponse((r) => r.url().endsWith("/api/documentos/guardar"));
  const primera = post();
  await boton(p, "Guardar").tap();
  const rechazo = await primera;
  assert.equal(rechazo.status(), 409);
  await p.locator("#save[data-estado=error]").waitFor();
  assert.equal(await boton(p, "Reintentar guardado").count(), 1);
  assert.equal(await rechazo.headerValue("X-Filum-Conflicto"), "archivo");
  assert.deepEqual(await readFile(ruta), base);
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(), "Mi cambio");
  const copiar = boton(p, "Guardar una copia");
  assert.ok(await libre(copiar));
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await copiar.tap();
  const campo = p.getByLabel("Nombre de la copia");
  await campo.waitFor();
  const nombre = await campo.inputValue();
  assert.ok(nombre && !nombre.includes("/"));
  const ocupada = join(repo, nombre.endsWith(".filum") ? nombre : nombre + ".filum");
  assert.notEqual(ocupada, ruta);
  await writeFile(ocupada, archivo("Otra edición"));
  const segunda = post();
  await boton(p, "Guardar como…").tap();
  assert.equal((await segunda).status(), 409);
  await p
    .getByText("Ese nombre ya está ocupado. Elige otro para conservar ambas versiones.")
    .waitFor();
  assert.equal(await readFile(ocupada, "utf8"), archivo("Otra edición"));
  await campo.fill("rescatada");
  await boton(p, "Guardar como…").tap();
  await p.getByText("Copia guardada como rescatada.filum.", { exact: true }).waitFor();
  assert.deepEqual(await readFile(ruta), base);
  const copia = JSON.parse(await readFile(join(repo, "rescatada.filum")));
  assert.notEqual(copia.id, "original");
  assert.equal(copia.pasos[0].nombre, "Mi cambio");
  assert.equal(await copiar.count(), 0);
});
test("Una rama distinta pide volver. El mismo botón reintenta sin trasladar archivos", async (t) => {
  const repo = await proyecto(t),
    ruta = join(repo, "a.filum");
  const base = archivo("inicial");
  await writeFile(ruta, base);
  const { pagina: p } = await abrir(t, ruta, "/");
  await editar(p, "Local");
  git(repo, "switch", "-qc", "otra");
  const lectura = p.waitForResponse((r) => r.url().endsWith("/api/documentos/guardar"));
  await boton(p, "Guardar").click();
  const negativa = await lectura;
  assert.equal(negativa.status(), 409);
  assert.equal(await negativa.headerValue("X-Filum-Conflicto"), null);
  await p.locator("#estadoBeta").filter({ hasText: "Vuelve a main" }).waitFor();
  assert.equal(await boton(p, "Guardar una copia").count(), 0);
  assert.equal(await readFile(ruta, "utf8"), base);
  git(repo, "switch", "-q", "main");
  await boton(p, "Reintentar guardado").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(JSON.parse(await readFile(ruta)).pasos[0].nombre, "Local");
  assert.equal(await boton(p, "Guardado").count(), 1);
});
test("Una respuesta tardía del guardado pertenece al documento de partida", async (t) => {
  const repo = await proyecto(t);
  await writeFile(join(repo, "a.filum"), archivo("Uno"));
  await writeFile(join(repo, "b.filum"), archivo("Dos"));
  const { pagina: p } = await abrir(t, join(repo, "a.filum"), "/");
  let continuar, interceptar;
  const espera = new Promise((r) => (continuar = r));
  const encuentro = new Promise((r) => (interceptar = r));
  await p.route(
    "**/api/documentos/guardar",
    async (route) => {
      interceptar();
      await espera;
      await route.fulfill({
        status: 409,
        headers: { "X-Filum-Conflicto": "archivo" },
        body: "La otra copia cambió.",
      });
    },
    { times: 1 },
  );
  await boton(p, "Guardar").click();
  await encuentro;
  await p.locator("#menuArchivos").click();
  await boton(p, "b.filum").click();
  await p.getByText("Pizarra MCP · b.filum").waitFor();
  const fin = p.waitForResponse((r) => r.url().endsWith("/api/documentos/guardar"));
  continuar();
  await (await fin).finished();
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await boton(p, "Guardar una copia").count(), 0);
  assert.ok(await boton(p, "Guardar").isEnabled());
  assert.equal(await readFile(join(repo, "b.filum"), "utf8"), archivo("Dos"));
});

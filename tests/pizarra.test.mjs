import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, abrirDetallesPaso } from "./ayudas.mjs";

test("C-006 · componer un flujo sobre la pizarra y retomarlo en móvil", async (t) => {
  const repo = await proyecto(t),
    { pagina: p } = await abrir(t, repo, "/");
  const captura = process.env.FILUM_CAPTURAS_PIZARRA;
  const boton = (nombre) =>
    p.getByRole("button", { name: nombre, exact: true });
  if (captura) {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(captura, "inicio.png") });
  }
  await p.getByLabel("Nuevo documento").fill("publicacion");
  await boton("Crear documento").click();
  const zona = p.getByLabel("Lienzo de dibujo");
  for (const [tipo, nombre, x, y] of [
    ["Acción", "Preparar versión", 130, 270],
    ["Decisión", "¿Pasan las pruebas?", 405, 270],
    ["Acción", "Publicar versión", 685, 165],
    ["Acción", "Revisar parche", 685, 385],
  ]) {
    await boton(tipo).click();
    await zona.click({ position: { x, y } });
    await p.getByLabel("Nombre del paso").fill(nombre);
  }
  for (const [desde, hasta, etiqueta] of [
    ["Preparar versión", "¿Pasan las pruebas?", "evaluar"],
    ["¿Pasan las pruebas?", "Publicar versión", "sí"],
    ["¿Pasan las pruebas?", "Revisar parche", "no"],
  ]) {
    await boton("Flecha").click();
    await boton(desde).click();
    await boton(hasta).click();
    await p.getByLabel("Etiqueta de la conexión").fill(etiqueta);
  }
  await boton("¿Pasan las pruebas?").click();
  await abrirDetallesPaso(p);
  await p
    .getByRole("textbox", { name: "Qué debe pasar", exact: true })
    .fill("Publicar si pasan todas las pruebas.");
  await p
    .getByRole("textbox", { name: "Por qué se hace así", exact: true })
    .fill("Conservar una versión reproducible.");
  await boton("Guardar").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const archivo = join(repo, "publicacion.filum");
  const bytes = await readFile(archivo, "utf8");
  assert.deepEqual(
    JSON.parse(bytes).conexiones.map((c) => c.etiqueta),
    ["evaluar", "sí", "no"],
  );
  await p.evaluate(() => document.fonts.ready);
  assert.ok(
    await p.evaluate(() => document.fonts.check('18px "Filum Manuscrita"')),
  );
  if (captura) await p.screenshot({ path: join(captura, "pizarra.png") });
  await boton("Acercar").click();
  await boton("125%").waitFor();
  await boton("Mover vista").click();
  const r = await zona.boundingBox();
  await p.mouse.move(r.x + 180, r.y + 230);
  await p.mouse.down();
  await p.mouse.move(r.x + 50, r.y + 100, { steps: 4 });
  await p.mouse.up();
  assert.ok(await zona.evaluate((e) => e.scrollLeft > 50 && e.scrollTop > 50));
  assert.equal(await readFile(archivo, "utf8"), bytes);
  await p.setViewportSize({ width: 390, height: 780 });
  await p.reload();
  await p.locator("#menuArchivos[aria-expanded=false]").waitFor();
  assert.equal(await p.locator("#titulo").textContent(), "publicacion.filum");
  await boton("Preparar versión").click();
  assert.equal(
    await p.getByLabel("Nombre del paso").inputValue(),
    "Preparar versión",
  );
  assert.ok(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  if (captura) await p.screenshot({ path: join(captura, "movil.png") });
});

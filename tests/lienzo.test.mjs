import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, abrirDetallesPaso } from "./ayudas.mjs";
test("C-003 · dibujar, mover, reabrir y eliminar con sus conexiones", async (t) => {
  const repo = await proyecto(t),
    { pagina: p } = await abrir(t, repo, "/");
  p.setDefaultTimeout(8500);
  p.on("pageerror", (e) => t.diagnostic(e.message));
  await p.locator("#nombre").fill("sesion");
  await p.getByText("Crear documento").click();
  let columna = 0;
  for (const [tipo, nombre] of [
    ["Decisión", "Verificar"],
    ["Acción", "Entrar"],
    ["Acción", "Salir"],
  ]) {
    await p.getByRole("button", { name: new RegExp(tipo + "$") }).click();
    await p
      .locator(".papel .scroll")
      .click({ position: { x: 145 + columna++ * 216, y: 160 } });
    await p.getByLabel("Nombre del paso").fill(nombre);
  }
  const nodo = p.locator(".nodo", { hasText: "Verificar" });
  await nodo.click();
  await p.getByText("Añadir flecha", { exact: true }).click();
  for (const [label, dest] of [
    ["sí", "Entrar"],
    ["no", "Salir"],
  ]) {
    await p.getByLabel("Conectar con").selectOption({ label: dest });
    await p.getByLabel("Texto de la flecha (opcional)").fill(label);
    await p.getByRole("button", { name: "Conectar", exact: true }).click();
  }
  await abrirDetallesPaso(p);
  await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).fill("Proteger la sesión");
  await p.getByLabel("Nombre del paso").fill("¿Vigente?");
  const fig = p.locator(".nodo", { hasText: "¿Vigente?" });
  // A hittable button can still have its text painted behind the Excalidraw canvas.
  await p.evaluate(() => document.fonts.ready);
  const conNombre = await fig.screenshot();
  await fig.evaluate((b) => (b.style.color = "transparent"));
  assert.notDeepEqual(
    await fig.screenshot(),
    conNombre,
    "El nombre debe ser visible sobre la figura",
  );
  await fig.evaluate((b) => b.style.removeProperty("color"));
  const rect = await fig.boundingBox();
  await p.mouse.move(rect.x + 80, rect.y + 40);
  await p.mouse.down();
  await p.mouse.move(rect.x + 100, rect.y + 120, { steps: 5 });
  await p.mouse.up();
  const save = async () => {
    await p.locator("#save").click();
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
  };
  await save();
  const file = join(repo, "sesion.filum");
  const d = JSON.parse(await readFile(file));
  assert.equal(d.pasos[0].y, 194);
  assert.equal(d.pasos[0].motivo, "Proteger la sesión");
  assert.deepEqual(
    d.conexiones.map((c) => c.etiqueta),
    ["sí", "no"],
  );
  await p.reload();
  await p.getByText("Pizarra MCP · sesion.filum", { exact: true }).waitFor();
  assert.equal(await p.locator("#menuArchivos").getAttribute("aria-expanded"), "false");
  await fig.click();
  assert.equal(await fig.getAttribute("data-paso"), d.pasos[0].id);
  await abrirDetallesPaso(p);
  assert.equal(await p.getByRole("textbox", { name: "Por qué se hace así", exact: true }).inputValue(), "Proteger la sesión");
  await p.locator(".nodo", { hasText: "Salir" }).click();
  await p.getByText("Eliminar paso").click();
  await save();
  const final = JSON.parse(await readFile(file));
  assert.deepEqual(final.conexiones, [d.conexiones[0]]);
  assert.equal(final.pasos.length, 2);
});

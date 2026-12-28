// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { dosSalas } from "./salas-ayudas.mjs";

test("C-119 · seguir Sin lugares conserva la pregunta visible y recupera una salida lejana", async (t) => {
  const carpeta = await proyecto(t);
  const { archivo, norte } = await dosSalas(carpeta);
  const original = await readFile(archivo);
  const { pagina: p } = await abrir(t, carpeta, "/", {
    viewport: { width: 1180, height: 800 },
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(8500);
  await p
    .locator('.papel[data-disposicion="elk"] [data-responsabilidad]')
    .click();
  await p.getByRole("button", { name: /Reservar en la Sala Norte/ }).click();
  const zona = p.locator(".papel .scroll");
  const pregunta = zona.getByRole("button", { name: "¿Hay asientos?" });
  const resultado = zona.locator('[data-paso="' + norte.negativa.hasta + '"]');
  const panel = p.getByRole("region", { name: "Ruta activa" });
  const seguir = async () => {
    await panel.getByRole("button", { name: /Sin lugares/ }).click();
    await zona
      .locator(
        '[data-paso="' + norte.negativa.hasta + '"][aria-pressed="true"]',
      )
      .waitFor();
  };
  const camara = () =>
    Promise.all([pregunta.boundingBox(), resultado.boundingBox()]);
  await p.locator('.papel[data-disposicion="elk"] .nodo.decision').waitFor();
  await p.getByRole("button", { name: "Ver todo", exact: true }).click();
  const area = await zona.boundingBox();
  const dentro = (r) =>
    r.x >= area.x &&
    r.y >= area.y &&
    r.x + r.width <= area.x + area.width &&
    r.y + r.height <= area.y + area.height;
  const antes = await camara();
  assert.ok(antes.every(dentro));
  await seguir();
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "salida-visible.png"),
    });
  assert.deepEqual(await camara(), antes, "La ruta ya cabía en la pizarra");
  const volver = () => panel.getByText("Volver al desvío").click();
  await volver();
  await zona.evaluate((s) => s.scrollTo(1800, 1600));
  const lejos = await camara();
  assert.ok(!dentro(lejos[1]));
  await seguir();
  assert.ok(dentro(await resultado.boundingBox()));
  await volver();
  assert.deepEqual(await camara(), lejos);
  assert.deepEqual(await readFile(archivo), original);
});

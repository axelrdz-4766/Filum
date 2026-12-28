// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import test from "node:test";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";

async function libre(t, alternativas = false, opciones = {}) {
  const repo = await proyecto(t),
    archivo = join(repo, "pedido.filum");
  const pasos = [
    "Pedir",
    "¿Está completo?",
    "Corregir",
    "Preparar",
    "Enviar",
    "Confirmar",
    "Guardar",
  ].map((nombre, j) => ({
    id: "p" + j,
    tipo: j === 1 ? "decision" : j === 6 ? "resultado" : "accion",
    nombre,
    x: 80 + 320 * (j % 3),
    y: 115 + 200 * Math.floor(j / 3),
    regla: j === 1 ? "Falta una dirección." : "",
    fuente: "",
  }));
  const conexiones = [
    [0, 1, "Comprobar"],
    [1, 2, "Falta un dato"],
    [2, 1, "Revisar"],
    [1, 3, "Listo"],
    [3, 4, ""],
    [4, 5, ""],
    [5, 6, ""],
  ].map(([a, b, etiqueta], i) => ({
    id: "f" + i,
    desde: "p" + a,
    hasta: "p" + b,
    etiqueta,
  }));
  if (alternativas) {
    pasos.push({ ...pasos[0], id: "importar", y: 680 });
    conexiones.push({ ...conexiones[0], id: "importada", desde: "importar" });
  }
  const bytes = JSON.stringify({
    id: "ejemplo",
    formato: 7,
    pasos,
    conexiones,
  });
  await writeFile(archivo, bytes);
  const { pagina: p, url } = await abrir(t, archivo, "/", opciones);
  p.setDefaultTimeout(8000);
  await p.locator('.nodo[data-paso="p0"]').waitFor();
  const call = await cliente(url);
  async function observar(predicado, alcance = "orientacion") {
    for (let i = 0; i < 70; i++) {
      const valor = JSON.parse(await call("contexto", { alcance }));
      if (predicado(valor)) return valor;
      await new Promise((r) => setTimeout(r, 60));
    }
    assert.fail("El contexto no confirmó la visita esperada");
  }
  const disponible = () =>
    p.getByRole("button", { name: "Seguir recorrido", exact: true });
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  return { p, guia, call, disponible, archivo, bytes, observar };
}

test("Un ciclo libre vuelve al mismo paso por identidad y permite elegir la salida", async (t) => {
  const { p, guia, call, disponible, archivo, bytes } = await libre(t);
  const papel = p.locator(".papel"),
    zona = papel.locator(".scroll");
  const posicion = () => zona.evaluate((e) => [e.scrollLeft, e.scrollTop]);
  await p.getByRole("button", { name: "Minimapa" }).waitFor();
  await zona.evaluate((e) => e.scrollTo(36, 23));
  const inicial = await posicion();
  await disponible().press("Enter");
  await guia.getByRole("heading", { name: "Pedir", exact: true }).waitFor();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  await guia.getByText("Falta una dirección.").waitFor();
  await guia.getByRole("button", { name: /Falta un dato/ }).click();
  await guia.getByRole("button", { name: /Revisar.*Vuelve/ }).click();
  await guia.getByText(/Vuelta 2/).waitFor();
  await seleccionado(call, "p1");
  await guia.getByRole("button", { name: /Listo/ }).click();
  await seleccionado(call, "p3");
  await guia.getByRole("button", { name: "Volver un paso" }).click();
  await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
  await p.keyboard.press("Escape");
  await disponible().waitFor();
  assert.deepEqual(await posicion(), inicial);
  assert.equal(await papel.locator("[data-recorrido]").count(), 0);
  assert.equal(await papel.locator(".nodo[aria-pressed=true]").count(), 0);
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

test("Con dos entradas del mismo nombre se puede empezar por la elegida en el dibujo", async (t) => {
  const { p, guia, disponible, call, archivo, bytes } = await libre(t, true, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await p.getByRole("button", { name: "Ver todo", exact: true }).tap();
  await disponible().tap();
  await p.getByRole("heading", { name: "¿Dónde empezamos?" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator('.nodo[data-paso="importar"]').tap();
  await disponible().tap();
  await seleccionado(call, "importar");
  await guia.getByRole("button", { name: /Comprobar/ }).tap();
  await guia.getByRole("button", { name: /Listo/ }).tap();
  for (const nombre of ["Enviar", "Confirmar", "Guardar"])
    await guia.getByRole("button", { name: new RegExp(nombre) }).tap();
  await guia.getByText("Fin del recorrido.", { exact: true }).waitFor();
  await guia.getByRole("button", { name: "Salir del recorrido" }).tap();
  await seleccionado(call, "importar");
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

test("El dibujo y la guía comparten las mismas flechas, una entrega que las retira corta el trayecto", async (t) => {
  const { p, guia, call, disponible, archivo, bytes } = await libre(t, false, {
    reducedMotion: "reduce",
  });
  await disponible().click();
  await p.locator('[data-conexion="f0"]').click();
  await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
  await p.locator('.nodo[data-paso="p2"]').click();
  await guia.getByRole("heading", { name: "Corregir" }).waitFor();
  const q = await seleccionado(call, "p2");
  assert.equal(
    await p
      .locator(".hilo,.contorno")
      .evaluateAll(
        (ns) => ns.flatMap((n) => n.getAnimations({ subtree: true })).length,
      ),
    0,
  );
  await call("proponer", {
    documento_id: q.documento_id,
    version: q.version,
    resumen: "Quitar la salida a corregir.",
    eliminar: ["f1"],
  });
  await guia.waitFor({ state: "detached" });
  await disponible().waitFor();
  assert.equal(await p.locator('[data-conexion="f1"]').count(), 0);
  assert.equal(await readFile(archivo, "utf8"), bytes);
  await p
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  await p.locator('[data-conexion="f1"]').waitFor();
});
test("Al señalar una alternativa se anticipa el destino y al elegir viaja la tinta", async (t) => {
  const { p, guia, disponible } = await libre(t);
  await disponible().click();
  await guia.getByRole("button", { name: /Comprobar/ }).click();
  const salida = guia.getByRole("button", { name: /Falta un dato/ });
  await salida.hover();
  await p.locator('.nodo[data-anticipo][data-paso="p2"]').waitFor();
  await p.locator('.edge[data-anticipo][data-conexion="f1"]').waitFor();
  await p.evaluate(() => {
    window.trazos = [];
    document.addEventListener("animationstart", (e) =>
      window.trazos.push(e.animationName),
    );
  });
  await salida.click();
  await p.waitForFunction(
    () => window.trazos.includes("viajar") && window.trazos.includes("rodear"),
  );
  await guia.getByRole("button", { name: "Salir del recorrido" }).click();
  assert.equal(await p.locator(".hilo").count(), 0);
});

test("El chat distingue las dos visitas al mismo paso y la ruta no viaja en el archivo", async (t) => {
  const { p, guia, call, disponible, archivo, bytes, observar } =
    await libre(t);
  await disponible().click();
  await guia.getByRole("button", { name: /Comprobar/ }).click();
  const primera = await seleccionado(call, "p1");
  assert.equal(primera.recorrido.tipo, "simulacion");
  assert.equal(primera.recorrido.total, 2);
  await guia.getByRole("button", { name: /Falta un dato/ }).click();
  await seleccionado(call, "p2");
  await guia.getByRole("button", { name: /Revisar.*Vuelve/ }).click();
  const vuelta = await seleccionado(call, "p1");
  assert.deepEqual(
    vuelta.recorrido.visitas.map((v) => v.id),
    ["p0", "p1", "p2", "p1"],
  );
  assert.equal(vuelta.recorrido.visitas.at(-1).por.etiqueta, "Revisar");
  assert.notEqual(vuelta.version, primera.version);
  for (const q of [{}, { alcance: "orientacion" }]) {
    assert.deepEqual(
      JSON.parse(await call("contexto", q)).recorrido,
      vuelta.recorrido,
    );
  }
  await guia.getByRole("button", { name: "Proponer cambio aquí" }).click();
  await p
    .getByLabel("Qué cambia")
    .fill("Pedir el teléfono solo si falta la dirección.");
  await p.getByRole("button", { name: "Crear borrador" }).click();
  await p.getByRole("button", { name: "Revisar para aprobar" }).waitFor();
  // El mismo paso sigue seleccionado cuando la pizarra publica el borrador
  // y después cierra el recorrido. Esperar ambas actualizaciones por MCP.
  const actual = await observar(
    (v) =>
      v.origen?.elemento === "p1" && v.contratos.length === 1 && !v.recorrido,
    "cambio",
  );
  assert.notEqual(actual.version, vuelta.version);
  assert.equal(actual.recorrido, null);
  assert.equal(actual.contratos[0].revisiones[0].origenes[0].elemento, "p1");
  assert.equal(actual.contratos[0].vigente, null);
  assert.equal(await readFile(archivo, "utf8"), bytes);
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(
    (await readFile(archivo, "utf8")).includes('"simulacion"'),
    false,
  );
});
test("La orientación limita el historial y salir retira la ruta aunque siga elegida la misma caja", async (t) => {
  const { p, guia, observar, disponible } = await libre(t, false, {
    reducedMotion: "reduce",
  });
  await p.locator(".nodo[data-paso=p1]").click();
  await disponible().click();
  for (let n = 0; n < 7; n++) {
    await guia.getByRole("button", { name: /Falta un dato/ }).click();
    await guia.getByRole("button", { name: /Revisar.*Vuelve/ }).click();
  }
  const informe = await observar((v) => v.recorrido?.total === 15);
  assert.equal(informe.recorrido.total, 15);
  assert.equal(informe.recorrido.visitas.length, 12);
  assert.equal(informe.recorrido.omitidas, 3);
  await guia.getByRole("button", { name: "Salir del recorrido" }).click();
  const final = await observar(
    (v) =>
      v.seleccion === "p1" &&
      v.version !== informe.version &&
      v.recorrido === null,
  );
  assert.equal(final.recorrido, null);
  await disponible().click();
  await observar((v) => v.recorrido?.total === 1);
  await p.locator("#menuArchivos").click();
  await p.locator("#nombre").fill("otro");
  await p.getByRole("button", { name: "Crear documento", exact: true }).click();
  const nuevo = await observar((v) => v.archivo === "otro.filum");
  assert.equal(nuevo.recorrido, null);
});

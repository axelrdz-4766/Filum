// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";

async function pedido(
  t,
  width,
  height,
  reducedMotion,
  distancia = 854,
  alejar = false,
) {
  const archivo = join(await proyecto(t), "pedido.filum");
  const pasos = [
    ["recibir", "Recibir pedido", 76, 150],
    ["datos", "¿Está completo?", 400, 138],
    ["falta", "Pedir los datos", distancia, 150],
    ["completar", "Completar pedido", distancia, 361],
    ["revisar", "Revisar de nuevo", 638, 361],
    ["preparar", "Preparar envío", 400, 361],
    ["enviar", "Enviar pedido", 400, 570],
    ["confirmar", "Confirmar entrega", 727, 570],
  ].map(([id, nombre, x, y]) => ({
    id,
    nombre,
    x,
    y,
    tipo:
      id === "datos" ? "decision" : id === "confirmar" ? "resultado" : "accion",
  }));
  const conexiones = [
    ["recibir", "datos"],
    ["datos", "falta", "No"],
    ["falta", "completar"],
    ["completar", "revisar"],
    ["revisar", "datos", "Volver a revisar"],
    ["datos", "preparar", "Sí"],
    ["preparar", "enviar"],
    ["enviar", "confirmar"],
  ].map(([desde, hasta, etiqueta = ""], i) => ({
    desde,
    hasta,
    etiqueta,
    id: "c" + i,
  }));
  const bytes = JSON.stringify({ formato: 7, id: "pedido", pasos, conexiones });
  await writeFile(archivo, bytes);
  const { pagina: p } = await abrir(t, archivo, "/", {
    viewport: { width, height },
    hasTouch: width < 600,
    reducedMotion,
  });
  p.setDefaultTimeout(5500);
  const boton = (name) => p.getByRole("button", { name, exact: true });
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  const zona = p.locator(".papel .scroll");
  const camara = () =>
    zona.evaluate((z) => [
      z.scrollLeft,
      z.scrollTop,
      z.closest(".papel").querySelector(".zoom").innerText.match(/\d+%/)[0],
    ]);
  const ir = (nombre) => guia.getByRole("button", { name: nombre }).click();
  const nodo = (id) => p.locator(`.nodo[data-paso="${id}"]`);
  await nodo("recibir").waitFor();
  await zona.evaluate((z) => z.scrollTo(35, 20));
  if (alejar) await boton("Alejar").click();
  const inicial = await camara();
  await boton("Seguir recorrido").click();
  await ir(/Está completo/);
  await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
  const salir = async () => {
    await p.keyboard.press("Escape");
    await boton("Seguir recorrido").waitFor();
    assert.deepEqual(await camara(), inicial);
    assert.equal(await readFile(archivo, "utf8"), bytes);
  };
  return { p, ir, guia, nodo, camara, salir };
}

async function visibles(p, ...ids) {
  // Rectángulos pintados en pantalla. Un destino debajo del panel también existe en el DOM.
  const tapados = await p.locator(".papel").evaluate((papel, ids) => {
    const zona = papel.querySelector(".scroll").getBoundingClientRect();
    const controles = [...papel.querySelectorAll(".zoom,.minimapa")].map((e) =>
      e.getBoundingClientRect(),
    );
    return ids.flatMap((id) => {
      const r = papel
        .querySelector(`.nodo[data-paso="${id}"]`)
        .getBoundingClientRect();
      const dentro =
        r.left >= zona.left &&
        r.right <= zona.right &&
        r.top >= zona.top &&
        r.bottom <= zona.bottom;
      const oculto = controles.some(
        (c) =>
          c.left < r.right &&
          c.right > r.left &&
          c.top < r.bottom &&
          c.bottom > r.top,
      );
      return dentro && !oculto
        ? []
        : [
            {
              id,
              oculto,
              rect: [r.left, r.top, r.right, r.bottom],
              zona: [zona.left, zona.top, zona.right, zona.bottom],
              controles: controles.map((c) => [
                c.left,
                c.top,
                c.right,
                c.bottom,
              ]),
            },
          ];
    });
  }, ids);
  assert.deepEqual(tapados, []);
}

test("En el ancho de Desktop se leen ambas salidas antes de elegir y al volver", async (t) => {
  const { p, nodo, ir, guia, camara, salir } = await pedido(
    t,
    1180,
    800,
    "reduce",
  );
  await visibles(p, "datos", "falta", "preparar");
  const elegida = await camara();
  assert.equal(elegida[2], "100%");
  await nodo("falta").click();
  await guia.getByRole("heading", { name: "Pedir los datos" }).waitFor();
  await visibles(p, "falta", "completar");
  assert.deepEqual(await camara(), elegida);
  await ir(/Completar pedido/);
  await ir(/Revisar de nuevo/);
  await ir(/Volver a revisar/);
  await guia.getByText(/Vuelta 2/).waitFor();
  await visibles(p, "datos", "falta", "preparar");
  await salir();
});

for (const [width, height] of [
  [320, 670],
  [1180, 800],
]) {
  test(`En una bifurcación muy ancha se conserva la escala y se llega al destino lejano · ${width}`, async (t) => {
    const { p, guia, ir, camara, salir } = await pedido(
      t,
      width,
      height,
      "reduce",
      7300,
    );
    await visibles(p, "datos");
    if (width < 600) {
      const mini = p.getByRole("button", { name: "Minimapa" });
      assert.equal(await mini.getAttribute("aria-expanded"), "false");
      await mini.tap();
      await p.locator(".mini-plano").waitFor();
      await mini.tap();
      await visibles(p, "datos");
    }
    assert.equal((await camara())[2], "100%");
    await guia.getByRole("button", { name: /Sí.*Preparar/ }).waitFor();
    await ir(/No.*Pedir los datos/);
    await guia.getByRole("heading", { name: "Pedir los datos" }).waitFor();
    await visibles(p, "falta");
    await p.getByRole("button", { name: "Ver todo", exact: true }).click();
    assert.ok(parseInt((await camara())[2]) < 50);
    await p
      .getByRole("button", { name: "Volver a la ruta", exact: true })
      .click();
    assert.equal((await camara())[2], "100%");
    await visibles(p, "falta");
    await salir();
  });
}

test("Cambiar el ancho de la ventana conserva las salidas y no borra la vista de regreso", async (t) => {
  const { p, camara, salir } = await pedido(t, 1500, 870, "reduce");
  await visibles(p, "datos", "falta", "preparar");
  const antes = await camara();
  await p.setViewportSize({ width: 1180, height: 800 });
  await p.waitForFunction((izquierda) => {
    const caja = document
      .querySelector('[data-paso="falta"]')
      .getBoundingClientRect();
    return (
      document.querySelector(".papel .scroll").scrollLeft > izquierda &&
      document.querySelector(".mini-plano") &&
      caja.top >=
        document.querySelector(".minimapa").getBoundingClientRect().bottom
    );
  }, antes[0]);
  await visibles(p, "datos", "falta", "preparar");
  await salir();
});

test("El recorrido respeta la escala elegida de 75 por ciento", async (t) => {
  const { p, camara, salir } = await pedido(t, 1180, 800, "reduce", 854, true);
  assert.equal((await camara())[2], "75%");
  await visibles(p, "datos", "falta", "preparar");
  await salir();
});

test("En un salto de varias pantallas el destino queda a la vista sin recorrer el vacío", async (t) => {
  const { p, guia, ir, salir } = await pedido(
    t,
    1180,
    800,
    "no-preference",
    7300,
  );
  const zona = p.locator(".papel .scroll");
  await zona.evaluate((e) => {
    window.cuadros = [];
    e.addEventListener("scroll", () => window.cuadros.push(e.scrollLeft));
  });
  await ir(/No.*Pedir los datos/);
  await guia.getByRole("heading", { name: "Pedir los datos" }).waitFor();
  await p.waitForFunction(
    () => document.querySelector(".papel .scroll").scrollLeft > 6000,
  );
  const centro = await zona.evaluate((e) => {
    const r = document
      .querySelector('.nodo[data-paso="falta"]')
      .getBoundingClientRect();
    return {
      intermedios: window.cuadros.filter((x) => x > 900 && x < 6000),
      proporcion:
        (r.left + r.width / 2 - e.getBoundingClientRect().left) / e.clientWidth,
    };
  });
  assert.deepEqual(centro.intermedios, []);
  assert.ok(
    centro.proporcion > 0.35 && centro.proporcion < 0.65,
    String(centro.proporcion),
  );
  await visibles(p, "falta", "completar");
  await salir();
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado } from "./contratos-ayudas.mjs";

async function iniciar(t, modo, width = 1280) {
  const repo = await proyecto(t);
  const archivo = join(repo, "devoluciones.filum");
  const pasos = [
    ["ver", "¿Se puede entregar?", 80, 220],
    ["falta", "Consultar", 390, 80],
    ["otra", "¿Llamar?", 720, 80],
    ["ok", "Consultar", 390, 415],
    ["final", "Entregar", 720, 415],
  ].map(([id, nombre, x, y]) => ({
    id,
    nombre,
    x,
    y,
    tipo: nombre.startsWith("¿") ? "decision" : id === "final" ? "resultado" : "accion",
  }));
  const conexiones = [
    ["ver", "falta", "Falta un dato"],
    ["falta", "otra", "Contrastar"],
    ["otra", "ver", "Revisar"],
  ];
  if (modo !== "cerrada") conexiones.push(["ver", "ok", "Ya está"], ["ok", "final", "Confirmar"]);
  if (modo === "opcional") conexiones.push(["otra", "final", "Sin llamada"]);
  if (modo === "lineal") conexiones.splice(2, 1);
  if (modo === "otra") conexiones.push(["otra", "final", "Atajo"]);
  const serial = JSON.stringify({
    id: "recorrido",
    formato: 7,
    pasos,
    conexiones: conexiones.map(([desde, hasta, etiqueta], i) => ({
      id: "v" + i,
      desde,
      hasta,
      etiqueta,
    })),
  });
  await writeFile(archivo, serial);
  const { pagina: p, url } = await abrir(t, archivo, "/", {
    viewport: { width, height: width === 320 ? 670 : 844 },
    hasTouch: width < 720,
    reducedMotion: width === 320 ? "reduce" : "no-preference",
  });
  p.setDefaultTimeout(6000);
  const boton = (name) => p.getByRole("button", { name, exact: true });
  await p.locator(".nodo[data-paso=ver]").click();
  await boton("Seguir recorrido").click();
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  await guia.getByRole("heading", { name: "¿Se puede entregar?" }).waitFor();
  const call = await cliente(url);
  const leer = async ({ regreso = false } = {}) => {
    for (let i = 0; i < 35; i++) {
      const v = await seleccionado(call, "ver");
      // Al volver sigue seleccionada «ver». Solo la nueva visita tiene una flecha de llegada.
      if (v.recorrido && (!regreso || v.recorrido.visitas.at(-1)?.por)) return v.recorrido;
      await new Promise((f) => setTimeout(f, 55));
    }
    assert.fail(regreso ? "MCP no confirmó la vuelta a la decisión" : "Falta el recorrido");
  };
  const salir = async () => {
    await boton("Salir del recorrido").click();
    await boton("Seguir recorrido").waitFor();
    assert.equal(await p.locator(".hilo").count(), 0);
    assert.equal(await readFile(archivo, "utf8"), serial);
  };
  const opcion = (name) => guia.locator(".salidas-recorrido").getByRole("button", { name });
  const foto = async (n) => {
    if (process.env.FILUM_CAPTURAS)
      await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, n + "-" + width + ".png") });
  };
  return { p, guia, opcion, leer, salir, foto };
}

for (const width of [1280, 390, 320])
  test(
    "La decisión anuncia el retorno antes de elegir entre destinos homónimos · " + width,
    async (t) => {
      const { p, opcion, leer, salir, foto } = await iniciar(t, "abierta", width);
      const vuelta = opcion(/Falta un dato/),
        fuera = opcion(/Ya está/);
      assert.match(await vuelta.innerText(), /Vuelve aquí/);
      assert.match(await fuera.innerText(), /Sale del ciclo/);
      const ctx = await leer();
      assert.equal(ctx.total, 1);
      assert.equal(ctx.visitas.length, 1);
      assert.deepEqual(
        ctx.ciclo.opciones.map((c) => [c.conexion, c.destino, c.puede_volver]),
        [
          ["v0", "falta", true],
          ["v3", "ok", false],
        ],
      );
      assert.equal(ctx.ciclo.sin_salida_en_este_nivel, false);
      await vuelta.focus();
      await p.locator(".hilo.regreso").first().waitFor();
      assert.equal(await p.locator(".hilo.regreso").count(), 2);
      if (width === 320)
        assert.equal(
          await p
            .locator(".hilo")
            .evaluateAll((es) => es.flatMap((e) => e.getAnimations({ subtree: true })).length),
          0,
        );
      assert.deepEqual(await leer(), ctx);
      await foto("anticipar");
      await fuera.focus();
      assert.equal(await p.locator(".hilo.regreso").count(), 0);
      if (width === 1280) await vuelta.hover();
      await (width < 720 ? vuelta.tap() : vuelta.click());
      await p.locator(".hilo.regreso").first().waitFor({ state: "hidden" });
      await opcion(/Contrastar/).click();
      await opcion(/Revisar/).click();
      const regreso = await leer({ regreso: true });
      assert.equal(regreso.total, 4);
      assert.deepEqual(regreso.visitas.map((v) => v.id), ["ver", "falta", "otra", "ver"]);
      assert.equal(regreso.visitas.at(-1).por.id, "v2");
      await salir();
    },
  );

test("Un regreso que depende de una segunda decisión es posible y no promete un camino", async (t) => {
  const { p, opcion, leer, salir } = await iniciar(t, "opcional");
  const volver = opcion(/Falta un dato/);
  assert.match(await volver.innerText(), /Puede volver/);
  await volver.hover();
  assert.equal(await p.locator(".hilo.regreso").count(), 0);
  const retorno = (await leer()).ciclo.opciones[0];
  assert.equal(retorno.puede_volver, true);
  assert.equal(retorno.vuelve_sin_otra_eleccion, false);
  await salir();
});

for (const modo of ["cerrada", "otra", "lineal"])
  test("Distinguir las salidas alcanzables del nivel · " + modo, async (t) => {
    const { guia, leer, salir, foto } = await iniciar(t, modo);
    const estado = await leer();
    const aviso = guia.getByText(/no hay una salida dibujada/i);
    if (modo === "cerrada") {
      await aviso.waitFor();
      assert.equal(estado.ciclo.sin_salida_en_este_nivel, true);
      await foto("sin-salida");
    } else {
      assert.equal(await aviso.count(), 0);
      if (modo === "otra") assert.equal(estado.ciclo.sin_salida_en_este_nivel, false);
      else assert.equal(estado.ciclo, undefined);
    }
    await salir();
  });

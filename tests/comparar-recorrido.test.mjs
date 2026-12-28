// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

async function observar(llamar, condición) {
  for (let i = 0; i < 60; i++) {
    const ctx = JSON.parse(await llamar("contexto", { alcance: "orientacion" }));
    if (condición(ctx.recorrido)) return ctx;
    await new Promise((r) => setTimeout(r, 60));
  }
  assert.fail("La comparación compartida no corresponde a lo que se ve");
}

for (const width of [1280, 390, 320]) {
  test("Dos formas de entregar el pedido, una con corrección · " + width, async (t) => {
    const repo = await proyecto(t);
    const tacto = width < 800;
    const { pagina: p, url } = await abrir(t, repo, "/", {
      viewport: { width, height: width === 320 ? 670 : 840 },
      hasTouch: tacto,
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    p.setDefaultTimeout(5000);
    const pulsar = (b) => (tacto ? b.tap() : b.click());
    let peticiones = 0;
    p.on("request", (r) => {
      if (
        /mapa\/iniciar|contratos\/preparar|ejecuciones\/iniciar|documentos\/guardar/.test(r.url())
      )
        peticiones++;
    });
    await pulsar(p.getByRole("button", { name: "Probar un ejemplo" }));
    const guia = p.getByRole("region", { name: "Recorrido guiado" });
    const botón = (name) => guia.getByRole("button", { name });
    const salida = (name) =>
      pulsar(guia.locator(".salidas-recorrido").getByRole("button", { name }));
    const captura = async (tipo) => {
      if (process.env.FILUM_CAPTURAS)
        await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, tipo + "-" + width + ".png") });
    };
    await salida(/Sí.*Preparar/);
    await salida(/Entregar/);
    const volver = botón("Probar otra salida");
    await volver.waitFor();
    await captura("directa");
    if (tacto) await volver.tap();
    else await volver.press("Enter");
    await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
    await guia.getByText(/Antes elegiste/).waitFor();
    await captura("volver");
    await salida(/No.*Pedir/);
    await p.locator(".hilo.referencia").first().waitFor();
    await salida(/Corregir/);
    await salida(/Volver.*Está completo/);
    await guia.getByText("↺ Vuelta 2").waitFor();
    await salida(/Sí.*Preparar/);
    await salida(/Entregar/);
    const informe = guia.getByRole("group", { name: "Comparación de los recorridos" });
    await informe.getByText("Mismo destino", { exact: true }).waitFor();
    assert.match(await informe.innerText(), /3 pasos más/);
    assert.match(await informe.innerText(), /Pedir los datos/);
    if (width === 320) {
      assert.equal(
        await p
          .locator(".hilo,.contorno,.contraste-rutas")
          .evaluateAll((ns) => ns.flatMap((el) => el.getAnimations({ subtree: true })).length),
        0,
      );
    }
    await captura("dos-rutas");
    const mcp = await cliente(url);
    const { recorrido } = await observar(mcp, (r) => r?.referencia && r.total === 6);
    assert.equal(recorrido.tipo, "simulacion");
    assert.equal(recorrido.referencia.desde, 1);
    assert.deepEqual(
      recorrido.referencia.visitas.map((v) => v.id),
      ["datos", "preparar", "entregar"],
    );
    assert.deepEqual(
      recorrido.visitas.map((v) => v.id),
      ["datos", "consulta", "corregir", "datos", "preparar", "entregar"],
    );
    assert.equal(recorrido.referencia.visitas[1].por.etiqueta, "Sí");
    assert.equal(recorrido.visitas[1].por.etiqueta, "No");
    const lista = guia.getByRole("combobox", { name: "Decisión para volver a probar" });
    assert.equal(await lista.locator("option").count(), 2);
    await lista.selectOption({ index: 1 });
    await pulsar(volver);
    await guia.getByText("↺ Vuelta 2").waitFor();
    await observar(mcp, (r) => r?.total === 4 && r.referencia?.desde === 4);
    await pulsar(botón("Quitar comparación"));
    await observar(mcp, (r) => r?.total === 4 && !r.referencia);
    if (tacto) await pulsar(botón("Salir del recorrido"));
    else await p.keyboard.press("Escape");
    await observar(mcp, (r) => r === null);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    assert.equal(peticiones, 0);
    assert.deepEqual(
      (await readdir(repo)).filter((x) => x.endsWith(".filum")),
      [],
    );
  });
}

async function dosSalidas(t) {
  const archivo = join(await proyecto(t), "decidir.filum");
  const dibujo = {
    id: "eleccion",
    formato: 7,
    pasos: ["¿Enviar?", "Avisar", "Avisar"].map((nombre, i) => ({
      id: "c" + i,
      nombre,
      tipo: i === 0 ? "decision" : "resultado",
      regla: i === 1 ? "Se hizo el envío." : i === 2 ? "Falló el envío." : "",
      x: 70 + 290 * i,
      y: 100 + 60 * i,
      fuente: "",
    })),
    conexiones: ["Sí", "No"].map((etiqueta, i) => ({
      id: "e" + i,
      desde: "c0",
      hasta: "c" + (i + 1),
      etiqueta,
    })),
  };
  const bytes = JSON.stringify(dibujo);
  await writeFile(archivo, bytes);
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(6500);
  const q = (name) =>
    p.getByRole("region", { name: "Recorrido guiado" }).getByRole("button", { name });
  await p.getByRole("button", { name: "Seguir recorrido" }).click();
  await q(/Sí.*Avisar/).click();
  await q("Probar otra salida").click();
  await q(/No.*Avisar/).click();
  await p.getByText("Destinos distintos", { exact: true }).waitFor();
  const mcp = await cliente(url);
  const ctx = await observar(mcp, (r) => r?.referencia && r.visitas.at(-1).id === "c2");
  assert.equal(ctx.recorrido.referencia.visitas.at(-1).id, "c1");
  return { p, archivo, bytes, q, mcp, ctx };
}
test("Dos destinos homónimos conservan su identidad y es posible recuperar el anterior", async (t) => {
  const { p, archivo, bytes, q } = await dosSalidas(t);
  const informe = p.getByRole("group", { name: "Comparación de los recorridos" });
  assert.match(await informe.innerText(), /Se hizo el envío/);
  assert.match(await informe.innerText(), /Falló el envío/);
  await q("Ver recorrido anterior").click();
  await p.getByText("Se hizo el envío.", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await readFile(archivo, "utf8"), bytes);
});
test("Al retirar la rama de referencia sigue vigente solo la ruta que se está explorando", async (t) => {
  const { mcp, ctx, p, archivo, bytes } = await dosSalidas(t);
  await mcp("proponer", {
    documento_id: ctx.documento_id,
    version: ctx.version,
    resumen: "Dejar solo la entrega fallida.",
    eliminar: ["e0"],
  });
  await p.locator('[data-conexion="e0"]').waitFor({ state: "detached" });
  await p
    .getByRole("group", { name: "Comparación de los recorridos" })
    .waitFor({ state: "detached" });
  await observar(mcp, (r) => r?.visitas.at(-1).id === "c2" && !r.referencia);
  await p.getByText("Falló el envío.", { exact: true }).waitFor();
  assert.equal(await p.locator(".hilo.referencia").count(), 0);
  assert.equal(await readFile(archivo, "utf8"), bytes);
});

test("La referencia larga se conserva en pantalla sin fingir que cabe en el contexto compartido", async (t) => {
  const { pagina: p, url } = await abrir(t, await proyecto(t), "/", { reducedMotion: "reduce" });
  p.setDefaultTimeout(6500);
  await p.getByRole("button", { name: "Probar un ejemplo" }).click();
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  const salida = (name) => guia.locator(".salidas-recorrido").getByRole("button", { name }).click();
  for (let i = 0; i < 4; i++) {
    await salida(/No.*Pedir/);
    await salida(/Corregir/);
    await salida(/Volver.*Está completo/);
  }
  await salida(/Sí.*Preparar/);
  await salida(/Entregar/);
  const call = await cliente(url);
  const ctx = await observar(call, (r) => r?.total === 15);
  assert.equal(ctx.recorrido.visitas.length, 12);
  await guia
    .getByRole("combobox", { name: "Decisión para volver a probar" })
    .selectOption({ index: 0 });
  await guia.getByRole("button", { name: "Probar otra salida" }).click();
  await observar(call, (r) => r?.total === 1 && !r.referencia);
  await salida(/Sí.*Preparar/);
  await salida(/Entregar/);
  await guia.getByText(/12 pasos menos/).waitFor();
  await guia.getByRole("button", { name: "Ver recorrido anterior" }).click();
  await guia.getByText(/Paso 15 · Resultado/).waitFor();
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

for (const width of [1280, 390, 320])
  test("El primer pedido se recorre sin cuenta y guarda una copia propia · " + width, async (t) => {
    const repo = await proyecto(t);
    const original = join(repo, "pedido.filum"),
      contenido = JSON.stringify({ formato: 2, id: "anterior", pasos: [], conexiones: [] });
    await writeFile(original, contenido);
    const { pagina: p, url } = await abrir(t, repo, "/", {
      viewport: { width, height: width === 320 ? 670 : 840 },
      hasTouch: width < 800,
    });
    p.setDefaultTimeout(8000);
    let solicitudes = 0;
    p.on("request", (r) => {
      if (/mapa\/iniciar|contratos\/preparar|ejecuciones\/iniciar/.test(r.url())) solicitudes++;
    });
    const boton = (n) => p.getByRole("button", { name: n, exact: true });
    const pulsar = (l) => (width < 800 ? l.tap() : l.click());
    // El proyecto tiene una sola pizarra. Comprobar la apertura automática
    // y usar el mismo menú que la persona para crear el ejemplo sin pisarla.
    await p.locator("#menuArchivos[aria-expanded=false]").waitFor();
    assert.equal(await p.locator("#titulo").textContent(), "pedido.filum");
    await pulsar(boton("Documentos"));
    await pulsar(boton("Probar un ejemplo"));
    const guia = p.getByRole("region", { name: "Recorrido guiado" });
    await guia.getByRole("heading", { name: "¿Está completo?" }).waitFor();
    await pulsar(guia.getByRole("button", { name: /No.*Pedir/ }));
    await pulsar(guia.getByRole("button", { name: /Corregir/ }));
    await pulsar(guia.getByRole("button", { name: /Volver.*Está completo/ }));
    await guia.getByText(/Vuelta 2/).waitFor();
    await p.waitForFunction(() => {
      const d = document.querySelector('.nodo[data-paso="datos"]')?.getBoundingClientRect();
      const caja = document.querySelector(".scroll")?.getBoundingClientRect();
      return (
        d &&
        caja &&
        d.left >= caja.left &&
        d.right <= caja.right &&
        d.top >= caja.top &&
        d.bottom <= caja.bottom
      );
    });
    if (process.env.FILUM_CAPTURAS)
      await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, "ejemplo-" + width + ".png") });
    await pulsar(boton("Proponer cambio aquí"));
    await p.getByLabel("Qué cambia").fill("Pedir los datos si solo hay espacios. ".repeat(6));
    await p.waitForFunction(() => {
      const b = document.querySelector(".form-contrato button[value=preparar]");
      if (!b) return false;
      const panel = b.closest(".panel").getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return r.top >= panel.top && r.bottom <= panel.bottom &&
        b.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 5));
    });
    if (width < 800) {
      // La barra de acciones debe dejar accesibles los campos que quedan más abajo.
      const comprobar = p.getByRole("checkbox", { name: /Solo comprobar/ });
      await comprobar.focus();
      await comprobar.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await pulsar(comprobar);
      assert.ok(await comprobar.isChecked());
      await pulsar(comprobar);
      assert.ok(!(await comprobar.isChecked()));
    }
    await pulsar(boton("Cancelar"));
    await guia.getByText(/Vuelta 2/).waitFor();
    await pulsar(guia.getByRole("button", { name: /Sí.*Preparar/ }));
    await pulsar(guia.getByRole("button", { name: /Entregar/ }));
    await guia.getByText("Fin del recorrido.", { exact: true }).waitFor();
    assert.equal(solicitudes, 0);
    const mcp = await cliente(url);
    const ctx = JSON.parse(await mcp("contexto", { alcance: "orientacion" }));
    assert.equal(ctx.archivo, "pedido-2.filum");
    assert.notEqual(ctx.documento_id, "anterior");
    assert.deepEqual(
      (await readdir(repo)).filter((s) => s.endsWith(".filum")),
      ["pedido.filum"],
    );
    await pulsar(boton("Salir del recorrido"));
    await pulsar(boton("Guardar"));
    await p.getByText("Documento guardado.", { exact: true }).waitFor();
    const guardado = JSON.parse(await readFile(join(repo, "pedido-2.filum")));
    assert.equal(guardado.id, ctx.documento_id);
    assert.equal(guardado.pasos.length, 6);
    assert.equal(guardado.conexiones.length, 6);
    assert.equal(await readFile(original, "utf8"), contenido);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  });

test("La entrada de ejemplo de Desktop abre un documento temporal", async (t) => {
  const { pagina: p } = await abrir(t, await proyecto(t), "/");
  await p.addInitScript(() => {
    window.filumEscritorio = { libre: true };
    window.__TAURI__ = { core: { invoke: async () => false } };
  });
  await p.goto(new URL("/?nuevo=pedido.filum&ejemplo=pedido", p.url()).href);
  await p.getByRole("region", { name: "Recorrido guiado" }).waitFor({ timeout: 8000 });
  await p.getByRole("button", { name: "Salir del recorrido" }).click();
  await p.locator("#save").click();
  await p.getByText(/aquí\./).waitFor({ timeout: 3000 });
  assert.equal(await p.locator(".nodo").count(), 6);
});

test("Preparación de portada realista, sin porcentaje inventado y con recuperación tras un fallo", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "mapa.filum");
  await writeFile(archivo, JSON.stringify({ id: "mi-doc", formato: 7, pasos: [], conexiones: [] }));
  const { pagina: p } = await abrir(t, archivo, "/", { reducedMotion: "reduce" });
  const ocupado = {
    estado: "en_curso",
    detalle: "Reconocimiento iniciado",
    progreso: { revisadas: 0, total: 0 },
  };
  // Un sondeo anterior al clic todavía debe encontrar el proyecto libre.
  let siguiente = { estado: "disponible" };
  await p.locator("#menuArchivos[aria-expanded=false]").waitFor();
  assert.equal(await p.locator("#titulo").textContent(), "mapa.filum");
  await p.route("**/api/mapa/estado?*", (r) => r.fulfill({ json: siguiente }));
  await p.route("**/api/mapa/iniciar", (r) => {
    siguiente = ocupado;
    return r.fulfill({ json: ocupado });
  });
  await p.locator("#mapear").click();
  const tarjeta = p.locator("#preparandoMapa");
  await tarjeta.waitFor({ timeout: 5000 });
  assert.doesNotMatch(await tarjeta.innerText(), /%/);
  await tarjeta.getByText(/Guarda los avances/).waitFor();
  assert.equal(await tarjeta.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  assert.equal(await p.locator("#mapear").isDisabled(), true);
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.equal(await p.locator("#mapear").isDisabled(), true);
  siguiente = { estado: "interrumpido", detalle: "Se detuvo el reconocimiento." };
  await tarjeta.waitFor({ state: "hidden", timeout: 5000 });
  await p
    .locator("#estadoMapa")
    .filter({ hasText: /interrumpido/ })
    .waitFor();
  assert.equal(await p.locator("#mapear").isEnabled(), true);
});

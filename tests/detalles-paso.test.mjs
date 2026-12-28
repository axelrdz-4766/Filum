// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

for (const [locale, width] of [["es-MX", 1240], ["en-US", 390]]) {
  test("C-174 · solo el nombre de entrada, notas recuperables y flechas por paso · " + locale, async t => {
    const es = locale === "es-MX";
    const archivo = join(await proyecto(t), "solicitud.filum");
    const paso = (id, x) => ({ id, x, y: 116, tipo: "accion", nombre: "Paso " + id });
    const anterior = { regla: "Intentar de nuevo", motivo: "Recuperar", borrador: "Otra idea", fuente: "src/dato.ts" };
    const original = JSON.stringify({
      formato: 1, id: "solicitud",
      pasos: [paso("a", 30), { ...paso("b", 254), ...anterior }, paso("c", 480)],
      conexiones: [],
    });
    await writeFile(archivo, original);
    const { pagina: p, url } = await abrir(t, archivo, "/", {
      locale, viewport: { width, height: 844 }, hasTouch: !es, reducedMotion: "reduce",
    });
    p.setDefaultTimeout(6500);
    const abrirPaso = async id => {
      const nodo = p.locator('[data-paso="' + id + '"]');
      if (es) await nodo.click();
      else await nodo.tap();
    };
    const ficha = p.locator(".inspector");
    const campo = name => ficha.getByRole("textbox", { name, exact: true });
    const desplegar = async nombre => {
      const control = ficha.locator("summary").filter({ hasText: nombre });
      if (es) await control.press("Enter");
      else await control.tap();
    };
    const nombre = es ? "Nombre del paso" : "Step name";
    const detalles = es ? "Detalles del paso" : "Step details";
    const flecha = es ? "Añadir flecha" : "Add arrow";
    const etiqueta = es ? "Texto de la flecha (opcional)" : "Arrow label (optional)";
    const campos = es ? ["Qué debe pasar", "Por qué se hace así", "Idea para después", "Archivo de código"]
      : ["What should happen", "Why it works this way", "Idea for later", "Code file"];
    await abrirPaso("a");
    await campo(nombre).waitFor();
    assert.equal(await ficha.locator("input:visible,textarea:visible,select:visible").count(), 1);
    await desplegar(flecha);
    const destino = ficha.getByRole("combobox");
    await destino.selectOption("c");
    await campo(etiqueta).fill("No trasladar");
    await abrirPaso("b");
    await ficha.locator("summary").filter({ hasText: es ? "Idea · Código" : "Idea · Code" }).waitFor();
    await desplegar(flecha);
    assert.equal(await destino.inputValue(), "a");
    assert.equal(await campo(etiqueta).inputValue(), "");
    await desplegar(detalles);
    for (const [i, valor] of Object.values(anterior).entries())
      assert.equal(await campo(campos[i]).inputValue(), valor);
    assert.equal(await readFile(archivo, "utf8"), original);
    await abrirPaso("a");
    await campo(nombre).fill("Pedir dato");
    await desplegar(detalles);
    const datos = { regla: "Si falta el dato,\nvolver a pedirlo.", motivo: "Evitar errores", borrador: "Mostrar un ejemplo", fuente: "src/pedir.ts" };
    for (const [i, valor] of Object.values(datos).entries()) await campo(campos[i]).fill(valor);
    assert.ok(await ficha.evaluate(e => e.scrollWidth <= e.clientWidth));
    await desplegar(detalles);
    await desplegar(flecha);
    assert.equal(await destino.inputValue(), "b");
    await campo(etiqueta).fill("Falta un dato");
    const conectar = ficha.getByRole("button", { name: es ? "Conectar" : "Connect", exact: true });
    await conectar.click();
    await destino.selectOption("c");
    await conectar.click();
    assert.equal(await readFile(archivo, "utf8"), original);
    await p.locator("#save").click();
    await p.getByRole("button", { name: es ? "Guardado" : "Saved", exact: true }).waitFor();
    const guardado = JSON.parse(await readFile(archivo, "utf8"));
    assert.deepEqual(guardado.pasos[0], { ...paso("a", 30), nombre: "Pedir dato", ...datos });
    assert.deepEqual(guardado.pasos[1], { ...paso("b", 254), ...anterior });
    assert.deepEqual(
      guardado.conexiones.map(({ desde, hasta, etiqueta }) => [desde, hasta, etiqueta]),
      [["a", "b", "Falta un dato"], ["a", "c", ""]],
    );
    assert.equal(guardado.contratos?.length ?? 0, 0);
    await p.reload();
    await abrirPaso("a");
    await desplegar(detalles);
    assert.equal(await campo(campos[2]).inputValue(), datos.borrador);
    const leer = await cliente(url);
    const contexto = JSON.parse(await leer("contexto"));
    assert.equal(contexto.documento.pasos[0].regla, datos.regla);
    assert.equal(contexto.documento.pasos[0].borrador, datos.borrador);
  });
}

test("C-174 · el nombre queda a la vista en un teléfono pequeño y se respeta el alto elegido", async t => {
  const ruta = join(await proyecto(t), "paso.filum");
  await writeFile(ruta, JSON.stringify({
    formato: 1, id: "paso", conexiones: [],
    pasos: [{ id: "a", tipo: "accion", x: 28, y: 105, nombre: "Se vuelve a pedir" }],
  }));
  const { pagina: p } = await abrir(t, ruta, "/", {
    locale: "es-MX", viewport: { width: 320, height: 640 }, hasTouch: true, reducedMotion: "reduce",
  });
  const seleccionar = () => p.locator('[data-paso="a"]').tap();
  const panel = p.locator("#detalles-diseno");
  const alto = () => panel.evaluate(e => e.clientHeight);
  await seleccionar();
  const nombre = panel.getByRole("textbox", { name: "Nombre del paso" });
  await nombre.waitFor();
  assert.ok(await nombre.evaluate(e => {
    const r = e.getBoundingClientRect();
    return r.bottom <= e.closest("aside").getBoundingClientRect().bottom &&
      document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e;
  }), "El primer campo debe estar visible y libre antes de desplazarse");
  assert.equal(await panel.getByText("Añadir flecha").count(), 0);
  const inicial = await alto();
  await panel.getByRole("button", { name: "Compacto" }).tap();
  const compacto = await alto();
  assert.ok(compacto < inicial);
  await p.reload();
  await seleccionar();
  await nombre.waitFor();
  assert.equal(await alto(), compacto);
});

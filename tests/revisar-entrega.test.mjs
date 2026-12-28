// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  copyFile,
  mkdtemp,
  rm,
  mkdir,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { abrir, git } from "./ayudas.mjs";
import { taller, prueba } from "./entrega-ayudas.mjs";

const boton = (zona, name) => zona.getByRole("button", { name, exact: true });
const ficha = (p) => p.getByRole("dialog", { name: "Revisar entrega" });
const elegir = (d, nombre) =>
  d.getByRole("button", { name: new RegExp("^" + nombre) });
const esperar = async (d, estado) =>
  d.locator('[data-destino-activo][data-contenido="' + estado + '"]').waitFor();

for (const [width, height] of [
  [1280, 860],
  [933, 863],
  [390, 844],
]) {
  test(
    "Revisar la entrega y volver al dibujo a " + width + " px",
    async (t) => {
      const movil = width < 500;
      const { p, repo, archivo, ejecutar, guardar } = await taller(t, {
        opciones: {
          viewport: { width, height },
          hasTouch: movil,
          reducedMotion: movil ? "reduce" : "no-preference",
        },
      });
      const { req } = await ejecutar();
      await guardar();
      const bytes = await readFile(archivo, "utf8"),
        indice = git(repo, "write-tree"),
        head = git(repo, "rev-parse", "HEAD");
      const abrirRevision = boton(p, "Revisar entrega");
      await abrirRevision.waitFor();
      if (movil) await abrirRevision.tap();
      else {
        await abrirRevision.focus();
        await p.keyboard.press("Enter");
      }
      const d = ficha(p);
      await esperar(d, "difiere");
      assert.match(await d.innerText(), /Motivo al aprobar r1 · Dar la bienvenida/);
      assert.match(await d.locator(".balance-intento").innerText(), /Tu carpeta coincide/);
      const principal = d.locator("[data-destino-activo]");
      assert.equal(
        await principal.getAttribute("data-destino-activo"),
        "commit",
      );
      assert.match(await principal.innerText(), /saludo.js/);
      for (const [titulo, estado] of [
        ["Mi carpeta", "Coincide"],
        ["Preparado en Git", "Difiere"],
        ["Último commit", "Difiere"],
      ]) {
        const b = elegir(d, titulo);
        assert.match(await b.innerText(), new RegExp(estado));
        assert.ok(
          await b.evaluate((e) => {
            const r = e.getBoundingClientRect();
            return (
              r.width >= 41 &&
              r.height >= 41 &&
              e.contains(
                document.elementFromPoint(
                  r.x + r.width / 2,
                  r.y + r.height / 2,
                ),
              )
            );
          }),
        );
      }
      assert.ok(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      await d
        .getByText("El saludo dice hola.", { exact: true })
        .first()
        .click();
      await d
        .getByText(/prueba\.cjs/)
        .first()
        .waitFor();
      if (movil) await elegir(d, "Mi carpeta").tap();
      else await elegir(d, "Mi carpeta").click();
      await esperar(d, "coincide");
      await writeFile(join(repo, "saludo.js"), "module.exports = 'otro';\n");
      await p.evaluate(() => window.dispatchEvent(new Event("focus")));
      await esperar(d, "difiere");
      await p.keyboard.press("Escape");
      await d.waitFor({ state: "hidden" });
      assert.ok(
        await abrirRevision.evaluate((e) => document.activeElement === e),
      );
      assert.equal(git(repo, "write-tree"), indice);
      assert.equal(git(repo, "rev-parse", "HEAD"), head);
      assert.equal(await readFile(archivo, "utf8"), bytes);
      assert.equal(JSON.parse(bytes).ejecuciones[0].intento, req.intento);
      if (width === 933) {
        await boton(p, "Historial").click();
        const hist = p.getByRole("dialog", { name: "Historial de cambios" });
        await boton(hist, "Revisar entrega").click();
        await esperar(d, "difiere");
        await boton(d, "Cerrar revisión de entrega").click();
        await d.waitFor({ state: "hidden" });
        assert.ok(await hist.isVisible());
        await boton(hist, "Cerrar historial").click();
      }
    },
  );
}

test("Una revisión sin red interna permite reintentar. Al copiar se comprueba el destino de nuevo", async (t) => {
  const { p, repo, ejecutar, guardar } = await taller(t);
  await ejecutar();
  await guardar();
  const primero = git(repo, "rev-parse", "HEAD");
  git(repo, "add", "saludo.js");
  git(repo, "commit", "-qm", "Otro");
  const nuevo = git(repo, "rev-parse", "HEAD");
  const red = "**/api/ejecuciones/revisar";
  await p.route(red, (r) => r.abort(), { times: 1 });
  await boton(p, "Revisar entrega").click();
  const d = ficha(p);
  await d.getByRole("alert").waitFor();
  assert.equal(await d.locator("[data-destino-activo]").count(), 0);
  await boton(d, "Reintentar").click();
  await esperar(d, "coincide");
  await d.getByText("Comparar otro commit", { exact: true }).click();
  await d.getByLabel("Identificador completo del commit").fill(primero);
  await boton(d, "Comparar").click();
  await esperar(d, "difiere");
  assert.equal(git(repo, "rev-parse", "HEAD"), nuevo);
  await boton(d, "Volver al último commit").click();
  await esperar(d, "coincide");
  await elegir(d, "Mi carpeta").click();
  await esperar(d, "coincide");
  await writeFile(join(repo, "saludo.js"), "module.exports='distinto';");
  await boton(d, "Preparar resumen").click();
  await esperar(d, "difiere");
  const texto = await d.getByLabel("Resumen de la entrega").inputValue();
  assert.match(texto, /^Motivo al aprobar r1 · Dar la bienvenida$/m);
  assert.match(texto, /Mi carpeta/);
  assert.match(texto, /saludo.js/);
  assert.match(texto, /difiere/i);
  assert.ok(!texto.includes(repo));
  assert.ok(!texto.includes("undefined"));
});

test("Con sólo el archivo se recupera la intención y su resultado sin certificar un destino", async (t) => {
  const { archivo, ejecutar, guardar, cerrar } = await taller(t);
  await ejecutar();
  await guardar();
  await cerrar();
  const dir = await mkdtemp(join(tmpdir(), "sin-enlace-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ruta = join(dir, "guardado.filum");
  await copyFile(archivo, ruta);
  const { pagina: p } = await abrir(t, ruta, "/");
  p.setDefaultTimeout(8000);
  await boton(p, "Historial").click();
  await boton(p, "Revisar entrega").click();
  const d = ficha(p);
  await esperar(d, "no_disponible");
  assert.match(await d.innerText(), /Vincula/);
  assert.match(await d.innerText(), /El saludo dice hola/);
  assert.ok(!(await d.innerText()).includes("Coincide"));
});
test("Si vuelve una respuesta favorable atrasada prevalece el archivo nuevo y una caída retira el dato anterior", async (t) => {
  const { p, repo, ejecutar, guardar } = await taller(t);
  await ejecutar();
  await guardar();
  const red = "**/api/ejecuciones/revisar";
  const d = ficha(p);
  await boton(p, "Revisar entrega").click();
  await esperar(d, "difiere");
  await elegir(d, "Mi carpeta").click();
  await esperar(d, "coincide");
  let liberar, observada;
  const pausa = new Promise((r) => (liberar = r)),
    respondida = new Promise((r) => (observada = r));
  await p.route(
    red,
    async (route) => {
      const respuesta = await route.fetch();
      observada();
      await pausa;
      await route.fulfill({ response: respuesta });
    },
    { times: 1 },
  );
  await boton(d, "Actualizar revisión").click();
  try {
    await respondida;
    await writeFile(join(repo, "saludo.js"), "module.exports = 'posterior';");
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await esperar(d, "difiere");
  } finally {
    liberar();
  }
  await p.waitForTimeout(200);
  assert.equal(
    await d
      .locator("[data-destino-activo=carpeta][data-contenido=difiere]")
      .count(),
    1,
  );
  await p.route(red, (r) => r.abort(), { times: 1 });
  await boton(d, "Preparar resumen").click();
  await d.getByRole("alert").waitFor();
  assert.equal(await d.locator("[data-destino-activo],textarea").count(), 0);
});
test("Una exportación alterada y un caso omitido se ven en la acción aunque sus archivos coincidan", async (t) => {
  const { p, repo, post, ejecutar, guardar } = await taller(t, {
    contenido: { criterios: ["Saludo", "Excepción"] },
  });
  const { req } = await ejecutar();
  await guardar();
  const { ruta } = await post("exportar", req);
  await writeFile(join(repo, ruta, "K1.log"), "otra cosa");
  await boton(p, "Revisar entrega").click();
  const d = ficha(p);
  await elegir(d, "Mi carpeta").click();
  await esperar(d, "coincide");
  assert.match(await d.innerText(), /K2 sigue pendiente/);
  assert.match(await d.innerText(), /evidencia guardada/);
  assert.equal(await d.locator("[data-balance=revisar]").count(), 1);
});
test("Una entrada de la prueba puede faltar en el commit aun cuando coincide el contenido en Git", async (t) => {
  const { p, repo, ejecutar, guardar } = await taller(t, {
    contenido: { entradas: { K1: ["dist/saludo.txt"] } },
    procedimientos: { K1: prueba },
    configurar: async (repo) => {
      await mkdir(join(repo, "dist"));
      await writeFile(join(repo, ".gitignore"), "dist/\n");
      await writeFile(join(repo, "dist/saludo.txt"), "hola");
      git(repo, "add", ".gitignore");
    },
    pruebaJS:
      "require('node:test')('ejemplo',()=>require('node:assert/strict').equal(require('./saludo.js'),require('node:fs').readFileSync('dist/saludo.txt','utf8')));\n",
  });
  await ejecutar();
  await guardar();
  git(repo, "add", "saludo.js");
  git(repo, "commit", "-qm", "Documento");
  await boton(p, "Revisar entrega").click();
  const d = ficha(p);
  await esperar(d, "coincide");
  assert.match(await d.innerText(), /Falta comprobar K1 en este commit/);
  await d.getByText("El saludo dice hola.", { exact: true }).click();
  await d.getByText("dist/saludo.txt", { exact: true }).waitFor();
  assert.match(await d.innerText(), /Entrada · Falta/);
});
test("Un reintento real con fallo conserva el acceso al resultado opuesto anterior sin transferirle la aceptación", async (t) => {
  const { p, ejecutar, guardar } = await taller(t);
  const original = await ejecutar();
  await guardar();
  await p
    .getByText(/Resultado de r1/)
    .first()
    .click();
  await p.getByLabel("Mi aceptación").first().selectOption("aceptada");
  await guardar();
  const segundo = await ejecutar(
    [{ ruta: "saludo.js", antes: "hola", despues: "otro" }],
    original.req.intento,
  );
  assert.equal(segundo.recibo.criterios[0].estado, "falló");
  await p
    .locator(".resultado-contrato")
    .filter({ hasText: segundo.req.intento.slice(0, 8) })
    .first()
    .waitFor();
  await boton(p, "Revisar entrega").first().click();
  const d = ficha(p);
  await boton(d, "Ver resultado opuesto").waitFor();
  assert.match(await d.innerText(), /Aceptación pendiente/);
  await boton(d, "Ver resultado opuesto").click();
  await d
    .getByText("Hay un intento posterior a este resultado.", { exact: true })
    .waitFor();
  assert.match(await d.innerText(), /Aceptado por la persona/);
  assert.ok(!(await d.innerText()).includes("Aceptación pendiente"));
});

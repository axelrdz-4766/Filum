// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { taller } from "./entrega-ayudas.mjs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
const boton = (d, name) => d.getByRole("button", { name, exact: true });

for (const [width, height] of [
  [1180, 800],
  [375, 760],
  [320, 568],
]) {
  test(
    "Preparar el resumen lo deja a la vista sin buscarlo · " + width,
    async (t) => {
      const movil = width < 500;
      const { p, repo, ejecutar, guardar } = await taller(t, {
        opciones: {
          viewport: { width, height },
          hasTouch: movil,
          reducedMotion: movil ? "reduce" : "no-preference",
        },
      });
      await ejecutar();
      await guardar();
      const activar = async (control) => {
        if (movil) return control.tap();
        await control.focus();
        await p.keyboard.press("Enter");
      };
      const vista = () =>
        p.evaluate(() => [
          window.scrollX,
          window.scrollY,
          document.documentElement.scrollWidth,
        ]);
      const inicio = await vista();
      await activar(boton(p, "Revisar entrega"));
      const d = p.getByRole("dialog", { name: "Revisar entrega" });
      await activar(boton(d, "Ver diferencia en saludo.js"));
      await d
        .getByRole("region", { name: "Diferencia en saludo.js" })
        .waitFor();
      // Colocarse al final de una ficha larga. Leer los rectángulos sin desplazar el campo.
      await d.locator(".entrega-papel").evaluate((z) => {
        z.scrollTop = z.scrollHeight;
      });
      await activar(boton(d, "Preparar resumen"));
      const area = d.getByLabel("Resumen de la entrega");
      await area.waitFor();
      const observacion = await area.evaluate(async (e) => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const zona = e.closest(".entrega-papel");
        const limite = zona.getBoundingClientRect(),
          rotulo = e.closest("label").getBoundingClientRect();
        return {
          rotulo: rotulo.top >= limite.top - 1,
          campo: e.getBoundingClientRect().bottom <= limite.bottom + 1,
          cabe: zona.scrollWidth <= zona.clientWidth + 1,
          seleccionado:
            document.activeElement === e &&
            e.selectionStart === 0 &&
            e.selectionEnd === e.value.length &&
            e.scrollTop === 0,
          codigo: e.value.includes("module.exports"),
        };
      });
      assert.deepEqual(observacion, {
        rotulo: true,
        campo: true,
        cabe: true,
        seleccionado: true,
        codigo: false,
      });
      const valor = await area.inputValue();
      assert.match(
        valor,
        /^Decir hola al abrir\nÚltimo commit · difiere\nEl commit tiene otra versión de saludo\.js/,
      );
      assert.match(
        valor,
        /Referencias de esta lectura[\s\S]*Sello [a-f0-9]{64}/,
      );
      assert.ok(
        valor.indexOf("K1 ·") < valor.indexOf("Referencias de esta lectura"),
      );
      const volver = boton(d, "Volver al detalle");
      assert.ok(
        await volver.evaluate(
          (e) =>
            e.getBoundingClientRect().right <= window.innerWidth &&
            e.scrollWidth <= e.clientWidth + 1,
        ),
      );
      await activar(volver);
      await area.waitFor({ state: "detached" });
      const destino = d.getByRole("button", { name: /^Último commit/ });
      assert.ok(
        await destino.evaluate(
          (e) =>
            document.activeElement === e &&
            e.getAttribute("aria-pressed") === "true",
        ),
      );
      await d.getByRole("button", { name: /^Mi carpeta/ }).click();
      await writeFile(join(repo, "saludo.js"), "module.exports = 'adiós';\n");
      await activar(boton(d, "Preparar resumen"));
      assert.match(await area.inputValue(), /Mi carpeta · difiere/);
      await destino.click();
      assert.equal(await area.count(), 0);
      await p.keyboard.press("Escape");
      await d.waitFor({ state: "hidden" });
      assert.deepEqual(await vista(), inicio);
    },
  );
}

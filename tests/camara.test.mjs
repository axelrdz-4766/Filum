// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";

test("La tinta y el nombre viajan juntos entre pasos a escala normal", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "viaje.filum");
  const pasos = Array.from({ length: 6 }, (_, n) => ({
    id: "p" + n,
    nombre: "Revisar " + n,
    tipo: "accion",
    x: 85 + 246 * n,
    y: 126,
    regla: "",
  }));
  const conexiones = pasos
    .slice(1)
    .map((p, i) => ({ id: "e" + i, desde: pasos[i].id, hasta: p.id, etiqueta: "Continuar" }));
  await writeFile(archivo, JSON.stringify({ formato: 7, id: "camara", pasos, conexiones }));
  const { pagina: p } = await abrir(t, archivo, "/", { viewport: { width: 500, height: 854 } });
  await p.getByRole("button", { name: "Seguir recorrido" }).click();
  const guia = p.getByRole("region", { name: "Recorrido guiado" });
  await guia.waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(480);
  await p.evaluate(() => {
    const zona = document.querySelector(".papel .scroll");
    const lienzo = document.querySelector(".motor canvas.static");
    const ctx = lienzo.getContext("2d", { willReadFrequently: true });
    window.muestras = [];
    let previo = zona.scrollLeft;
    function observar() {
      const ahora = zona.scrollLeft;
      if (ahora !== previo) {
        const area = lienzo.getBoundingClientRect();
        const muestra = { x: ahora, delta: ahora - previo, fallos: 0, bordes: 0 };
        previo = ahora;
        const k = lienzo.width / area.width;
        for (const e of zona.querySelectorAll(".nodo")) {
          const r = e.getBoundingClientRect();
          for (const extremo of [r.left, r.right]) {
            const x = Math.round((extremo - area.left) * k),
              y = Math.round((r.top + r.height * 0.34 - area.top) * k);
            if (x < 10 || x + 10 >= lienzo.width || y < 10 || y + 10 >= lienzo.height) continue;
            const { data } = ctx.getImageData(x - 8, y - 7, 17, 15);
            let pixeles = 0;
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 3] > 50 && data[i] < 150 && data[i + 1] < 150) pixeles++;
            }
            muestra.bordes++;
            if (pixeles < 3) muestra.fallos++;
          }
        }
        window.muestras.push(muestra);
      }
      if (!window.finMuestras) requestAnimationFrame(observar);
    }
    requestAnimationFrame(observar);
  });
  for (let i = 1; i <= 4; i++) {
    await guia.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(440);
  }
  const muestras = await p.evaluate(() => {
    window.finMuestras = true;
    return window.muestras;
  });
  const perdidos = muestras.filter((m) => m.fallos);
  t.diagnostic(JSON.stringify({ fotogramasConDesplazamiento: muestras.length, perdidos }));
  assert.ok(muestras.length >= 4);
  assert.equal(perdidos.length, 0);
});

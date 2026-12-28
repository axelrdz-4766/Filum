import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
const pregunta = "¿El correo existe en la base de datos?";
async function ejemplo(t) {
  const repo = await proyecto(t),
    archivo = join(repo, "correo.filum");
  const pasos = ["Correo", "Buscar", "Enviar", "Fin"].map((nombre, i) => ({
    nombre,
    id: "p" + i,
    tipo: i === 0 ? "decision" : "accion",
    x: 40 + 250 * i,
    y: 145,
    regla: "",
    motivo: "",
    borrador: "",
    fuente: "",
  }));
  const conexiones = pasos.slice(1).map((p, i) => ({
    id: "e" + i,
    desde: pasos[i].id,
    hasta: p.id,
    etiqueta: "Sí " + i,
  }));
  await writeFile(
    archivo,
    JSON.stringify({ formato: 1, id: "correo", pasos, conexiones }),
  );
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(8000);
  await p.getByText("Pizarra MCP · correo.filum").waitFor();
  return { p, url, archivo };
}
test("La pregunta cabe dentro del rombo, las flechas siguen su borde y el tamaño se recupera al reabrir", async (t) => {
  const { p, archivo } = await ejemplo(t);
  const nodo = p.locator('[data-paso="p0"]');
  await nodo.click();
  const corto = await nodo.boundingBox();
  await p.getByLabel("Nombre del paso").fill(pregunta);
  await p.evaluate(() => document.fonts.ready);
  const verificar = async () => {
    const largo = await nodo.boundingBox();
    assert.ok(largo.width > corto.width && largo.height > corto.height);
    const cabe = await nodo.evaluate((n) => {
      const caja = n.getBoundingClientRect(),
        r = document.createRange();
      r.selectNodeContents(n.querySelector("span"));
      return [...r.getClientRects()].every((l) =>
        [l.left, l.right].every((x) =>
          [l.top, l.bottom].every(
            (y) =>
              Math.abs(((x - caja.x) / caja.width) * 2 - 1) +
                Math.abs(((y - caja.y) / caja.height) * 2 - 1) <
              1,
          ),
        ),
      );
    });
    assert.ok(cabe, "Todas las esquinas de las líneas quedan dentro del rombo");
  };
  await verificar();
  await p.locator("#save").click();
  await p.waitForSelector('#save[data-estado="listo"]');
  assert.equal(JSON.parse(await readFile(archivo)).pasos[0].nombre, pregunta);
  await p.reload();
  await nodo.waitFor();
  await p.evaluate(() => document.fonts.ready);
  await verificar();
  // El rótulo HTML puede aparecer antes de que Excalidraw pinte su contorno.
  await p.waitForFunction(() => {
    const r = document
      .querySelector('[data-paso="p0"]')
      .getBoundingClientRect();
    return [...document.querySelectorAll(".motor canvas")].some((canvas) => {
      const area = canvas.getBoundingClientRect(),
        ctx = canvas.getContext("2d");
      if (!ctx || !area.width) return false;
      return [
        [r.left + r.width / 2, r.top],
        [r.left, r.top + r.height / 2],
      ].every(([x, y]) => {
        const px = Math.round(((x - area.left) * canvas.width) / area.width);
        const py = Math.round(((y - area.top) * canvas.height) / area.height);
        const { data } = ctx.getImageData(px - 7, py - 7, 15, 15);
        for (let i = 0; i < data.length; i += 4)
          if (data[i + 3] > 120 && data[i] < 145 && data[i + 1] < 145)
            return true;
        return false;
      });
    });
  });
  if (process.env.FILUM_CAPTURA_ROMBO) {
    const r = await nodo.boundingBox();
    await p.screenshot({
      path: process.env.FILUM_CAPTURA_ROMBO,
      clip: {
        x: r.x - 12,
        y: r.y - 12,
        width: r.width + 24,
        height: r.height + 24,
      },
    });
  }
});
test("El botón distingue el guardado en curso, cambios nuevos, éxito y error", async (t) => {
  const { p } = await ejemplo(t);
  const boton = p.locator("#save");
  let liberar;
  const espera = new Promise((r) => (liberar = r));
  await p.route(
    "**/api/documentos/guardar",
    async (route) => {
      await espera;
      await route.continue();
    },
    { times: 1 },
  );
  await boton.click();
  assert.equal(await boton.textContent(), "Guardando…");
  assert.ok(await boton.isDisabled());
  await p.locator('[data-paso="p1"]').click();
  await p.getByLabel("Nombre del paso").fill("Cambio posterior");
  liberar();
  await p.waitForFunction(() => !document.querySelector("#save").disabled);
  assert.equal(await boton.textContent(), "Guardar");
  assert.equal(
    await p.locator("#estadoBeta").textContent(),
    "Cambios por guardar.",
  );
  await boton.click();
  await p.waitForSelector('#save[data-estado="listo"]');
  assert.equal(await boton.textContent(), "✓ Guardado");
  await p.route(
    "**/api/documentos/guardar",
    (r) => r.fulfill({ status: 409, body: "El archivo cambió en disco." }),
    { times: 1 },
  );
  await boton.click();
  await p.waitForSelector('#save[data-estado="error"]');
  assert.match(await p.locator("#estadoBeta").textContent(), /cambió en disco/);
});
test("Marco inverso con zoom y scroll, arrastre colectivo y Backspace en el lienzo y en texto", async (t) => {
  const { p, url, archivo } = await ejemplo(t);
  const caja = (id) => p.locator('[data-paso="' + id + '"]');
  await p.getByRole("button", { name: "Acercar" }).click();
  await p.locator(".papel .scroll").evaluate((e) => e.scrollTo(20, 40));
  const a = await caja("p0").boundingBox(),
    b = await caja("p1").boundingBox();
  await p.mouse.move(b.x + b.width + 8, b.y + b.height + 12);
  await p.mouse.down();
  await p.mouse.move(a.x - 6, a.y - 7, { steps: 5 });
  await p.locator(".marco-seleccion").waitFor();
  await p.mouse.up();
  assert.equal(await p.locator("button.nodo[aria-pressed=true]").count(), 2);
  assert.equal(await p.locator(".edge[aria-pressed=true]").count(), 1);
  const call = await cliente(url);
  const ctx = JSON.parse(await call("contexto"));
  assert.deepEqual(ctx.seleccionados.sort(), ["e0", "p0", "p1"]);
  assert.equal(ctx.seleccion, null);
  const x = a.x + a.width / 2,
    y = a.y + a.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 50, y + 25, { steps: 4 });
  await p.mouse.up();
  assert.equal(await p.locator("button.nodo[aria-pressed=true]").count(), 2);
  const moved = await caja("p1").boundingBox();
  assert.equal(moved.x - b.x, 50);
  assert.equal(moved.y - b.y, 25);
  await p.keyboard.press("Backspace");
  assert.equal(await p.locator(".nodo").count(), 2);
  assert.equal(await p.locator(".edge").count(), 1);
  await caja("p2").click();
  await p.getByLabel("Nombre del paso").focus();
  await p.keyboard.press("End");
  await p.keyboard.press("Backspace");
  assert.equal(await p.getByLabel("Nombre del paso").inputValue(), "Envia");
  await p.locator('[data-conexion="e2"]').click();
  await p.keyboard.press("Backspace");
  assert.equal(await p.locator(".edge").count(), 0);
  await caja("p2").click();
  await p.keyboard.press("Backspace");
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  assert.deepEqual(
    JSON.parse(await readFile(archivo)).pasos.map((p) => p.id),
    ["p3"],
  );
});
test("Codex perfila el rombo expandido y termina la flecha en su borde", async (t) => {
  const { p, url } = await ejemplo(t);
  const call = await cliente(url),
    v = JSON.parse(await call("contexto"));
  const destino = {
    ...v.documento.pasos[0],
    id: "largo",
    nombre: pregunta,
    x: 115,
    y: 360,
  };
  await p.evaluate(() => {
    new MutationObserver(() => {
      const svg = document.querySelector(".trazo-codex");
      if (svg?.dataset.gesto === "crear" && !window.alCrear)
        window.alCrear = performance.now();
      if (svg?.dataset.gesto === "conectar" && !window.alConectar)
        window.alConectar = performance.now();
    }).observe(document.querySelector("#espacio"), {
      childList: true,
      attributes: true,
      attributeFilter: ["data-gesto"],
      subtree: true,
    });
  });
  await call("proponer", {
    documento_id: v.documento.id,
    version: v.version,
    resumen: "Comprobar el correo",
    pasos: [destino],
    conexiones: [
      { id: "correo", desde: "p0", hasta: "largo", etiqueta: "Comprobar" },
    ],
  });
  const rect = p.locator('[data-paso="largo"]');
  const contorno = await p
    .locator('[data-gesto="crear"] > path')
    .getAttribute("d");
  const limites = await rect.evaluate((n) => ({
    x: n.offsetLeft,
    y: n.offsetTop,
    w: n.offsetWidth,
    h: n.offsetHeight,
  }));
  assert.ok(
    contorno.includes(
      "L" + (limites.x + limites.w) + " " + (limites.y + limites.h / 2),
    ),
  );
  const extremo = await p
    .locator('[data-gesto="conectar"] > path')
    .evaluate((path) => {
      const punto = path.getPointAtLength(path.getTotalLength());
      return { x: punto.x, y: punto.y };
    });
  assert.ok(
    Math.abs(
      Math.abs((2 * (extremo.x - limites.x)) / limites.w - 1) +
        Math.abs((2 * (extremo.y - limites.y)) / limites.h - 1) -
        1,
    ) < 0.001,
  );
  const observado = await p.evaluate(() =>
    Math.round(window.alConectar - window.alCrear),
  );
  t.diagnostic(
    "Fase de creación observada en el navegador: " + observado + " ms.",
  );
  assert.ok(observado > 650, "Tiempo de creación observable");
});

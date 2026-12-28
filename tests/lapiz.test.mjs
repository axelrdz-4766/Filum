import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const decision = {
  id: "texto",
  tipo: "decision",
  nombre: "¿Tiene texto?",
  x: 78,
  y: 112,
  regla: "Comprobar el contenido",
  motivo: "",
  fuente: "",
  borrador: "",
};
const nuevo = {
  ...decision,
  id: "volver",
  tipo: "accion",
  nombre: "Volver al editor",
  x: 378,
  y: 215,
};
const salida = {
  id: "salida",
  desde: "texto",
  hasta: "volver",
  etiqueta: "Vacío",
};
async function escenario(t, opciones) {
  const repo = await proyecto(t),
    archivo = join(repo, "dibujo.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      id: "dibujo",
      formato: 1,
      pasos: [decision],
      conexiones: [],
    }),
  );
  const taller = await abrir(t, archivo, "/", opciones);
  const p = taller.pagina;
  await p.getByText("Pizarra MCP · dibujo.filum").waitFor();
  const call = await cliente(taller.url);
  async function dibujar(datos) {
    await p.waitForTimeout(120); // selección y edición se publican con debounce de 35 ms
    const v = JSON.parse(await call("contexto"));
    await call("proponer", {
      documento_id: v.documento.id,
      version: v.version,
      resumen: "Si está vacío, vuelve al editor.",
      ...datos,
    });
  }
  return { ...taller, p, archivo, dibujar };
}

for (const [nombre, viewport] of [
  ["escritorio", { width: 1240, height: 900 }],
  ["movil", { width: 390, height: 780 }],
]) {
  test(
    "Seguir la punta, guardar durante el trazo y leer la salida en " + nombre,
    async (t) => {
      const capturas = process.env.FILUM_GRABACIONES;
      const repoVideo = capturas ? await proyecto(t) : null;
      if (capturas) await mkdir(capturas, { recursive: true });
      const { p, dibujar, archivo } = await escenario(t, {
        viewport,
        ...(capturas
          ? { recordVideo: { dir: repoVideo, size: viewport } }
          : {}),
      });
      const video = p.video();
      const movil = nombre === "movil";
      const destino = { ...nuevo, ...(movil ? { x: 90, y: 261 } : {}) };
      await p
        .getByRole("button", { name: "¿Tiene texto?", exact: true })
        .click();
      await p
        .getByRole("button", {
          name: movil ? "Alejar" : "Acercar",
          exact: true,
        })
        .click();
      const scroll = p.locator(".papel .scroll");
      await scroll.evaluate((e) => e.scrollTo(24, 30));
      const camara = () => scroll.evaluate((e) => [e.scrollLeft, e.scrollTop]);
      const posicion = await camara();
      await p.getByLabel("Nombre del paso").focus();
      await dibujar({ pasos: [destino], conexiones: [salida] });
      // Observar los dos gestos en pantalla sin condicionar su duración
      // a la latencia del disco ni a la confirmación de Guardar.
      const campo = await p.getByLabel("Nombre del paso").elementHandle();
      const durante = await p.waitForFunction((campo) => {
        const svg = document.querySelector('.trazo-codex[data-gesto="crear"]');
        const path = svg?.querySelector("path");
        if (!path) return false;
        const l = path.getTotalLength(),
          pos = l - Number.parseFloat(path.style.strokeDashoffset);
        if (pos < 2 || pos > l - 2) return false;
        const punto = path.getPointAtLength(pos),
          m = svg
            .querySelector(".punta-codex")
            .transform.baseVal.getItem(0).matrix;
        if (!(Math.hypot(punto.x - m.e, punto.y - m.f) < 0.1)) return false;
        const papel = document.querySelector(".papel .scroll");
        const estado = {
          camara: [papel.scrollLeft, papel.scrollTop],
          foco: campo === document.activeElement,
        };
        document.querySelector("#save").click();
        return estado;
      }, campo);
      await p.locator('[data-gesto="conectar"]').waitFor({ state: "visible" });
      assert.deepEqual(await durante.jsonValue(), { camara: posicion, foco: true });
      if (capturas)
        await p.screenshot({
          path: join(capturas, "C-008-" + nombre + ".png"),
        });
      await p.getByText("Documento guardado.", { exact: true }).waitFor();
      const guardado = JSON.parse(await readFile(archivo));
      assert.deepEqual(guardado.conexiones, [salida]);
      assert.equal(guardado.pasos.length, 2);
      await p.locator(".trazo-codex").waitFor({ state: "detached" });
      assert.deepEqual(await camara(), posicion);
      await p.getByRole("button", { name: "Conexión Vacío" }).waitFor();
      if (video) {
        await p.waitForTimeout(320);
        await p.context().close();
        await video.saveAs(join(capturas, "C-008-" + nombre + ".webm"));
      }
    },
  );
}

test("El primer arrastre toma la caja mientras Codex la dibuja; teclado interrumpe el gesto", async (t) => {
  const { p, dibujar, archivo } = await escenario(t);
  await dibujar({ pasos: [nuevo], conexiones: [salida] });
  await p.waitForFunction(
    () => document.querySelector('[data-gesto="crear"]') !== null,
  );
  const caja = await p.locator('[data-paso="volver"]').boundingBox();
  const punto = { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 };
  await p.mouse.move(punto.x, punto.y);
  await p.mouse.down();
  await p.mouse.move(punto.x + 38, punto.y + 19, { steps: 2 });
  await p.mouse.up();
  await p.locator(".trazo-codex").waitFor({ state: "detached" });
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const guardado = JSON.parse(await readFile(archivo));
  const movido = guardado.pasos.find((v) => v.id === nuevo.id);
  assert.deepEqual([movido.x, movido.y], [nuevo.x + 38, nuevo.y + 19]);
  await p.getByLabel("Nombre del paso").focus();
  await dibujar({ pasos: [{ ...movido, nombre: "Regresar" }] });
  await p.waitForFunction(
    () => document.querySelector('[data-gesto="señalar"]') !== null,
  );
  await p.keyboard.press("End");
  await p.keyboard.type(" ahora");
  assert.equal(
    await p.getByLabel("Nombre del paso").inputValue(),
    "Regresar ahora",
  );
  await dibujar({ eliminar: ["volver"] });
  await p.waitForFunction(
    () => document.querySelector('[data-gesto="retirar"]') !== null,
  );
  await p.locator(".trazo-codex").waitFor({ state: "detached" });
  assert.equal(await p.locator('[data-paso="volver"]').count(), 0);
});

test("Movimiento reducido, localización voluntaria y cambio de documento", async (t) => {
  const { p, dibujar } = await escenario(t, { reducedMotion: "reduce" });
  const scroll = p.locator(".papel .scroll");
  await dibujar({ pasos: [{ ...nuevo, x: 2000 }] });
  await p.locator('[data-paso="volver"].resaltado').waitFor();
  assert.equal(await p.locator(".trazo-codex").count(), 0);
  assert.equal(await scroll.evaluate((e) => e.scrollLeft), 0);
  await p.getByRole("button", { name: "Ver cambio", exact: true }).click();
  assert.ok((await scroll.evaluate((e) => e.scrollLeft)) > 1000);
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await dibujar({ pasos: [{ ...nuevo, x: 2015 }] });
  await p.waitForFunction(
    () => document.querySelector('[data-gesto="mover"]') !== null,
  );
  await p.locator("#menuArchivos").click();
  await p.locator("#nombre").fill("otro");
  p.once("dialog", (d) => d.accept());
  await p.getByText("Crear documento").click();
  await p.getByText("Pizarra MCP · otro.filum").waitFor();
  assert.equal(await p.locator(".trazo-codex,.papel .nodo").count(), 0);
});

test("Un lote grande dibuja primero la rama seleccionada y un segundo lote reemplaza el deshacer", async (t) => {
  const { p, dibujar, archivo } = await escenario(t);
  await p.locator('[data-paso="texto"]').click();
  await p.evaluate(() => {
    window.gestosObservados = [];
    let activo = false;
    new MutationObserver(() => {
      const gesto = document.querySelector(".trazo-codex");
      if (gesto && !activo) {
        window.inicioTrazo = performance.now();
        activo = true;
      }
      if (gesto) {
        const trazo = gesto.querySelector("path").getAttribute("d");
        if (window.gestosObservados.at(-1) !== trazo)
          window.gestosObservados.push(trazo);
      } else if (activo) {
        window.finTrazo = performance.now();
        activo = false;
      }
    }).observe(document.querySelector("#espacio"), {
      childList: true,
      attributes: true,
      attributeFilter: ["data-elemento"],
      subtree: true,
    });
  });
  const extras = Array.from({ length: 8 }, (_, i) => ({
    ...nuevo,
    id: "extra" + i,
    x: 700 + i * 220,
  }));
  await dibujar({ pasos: [...extras, nuevo], conexiones: [salida] });
  await p.waitForFunction(() => window.finTrazo > 0);
  const observado = await p.evaluate(() => ({
    duracion: window.finTrazo - window.inicioTrazo,
    gestos: window.gestosObservados,
  }));
  assert.ok(observado.duracion > 2500, JSON.stringify(observado));
  assert.ok(
    observado.gestos[0].startsWith("M378 215"),
    "Comienza en la salida de la decisión seleccionada",
  );
  assert.equal(observado.gestos.length, 10);
  assert.equal(await p.locator("button.nodo").count(), 10);
  await dibujar({ pasos: [{ ...nuevo, nombre: "Otro destino" }] });
  await p.getByRole("button", { name: "Otro destino", exact: true }).waitFor();
  await p
    .getByRole("button", { name: "Deshacer último cambio de Codex" })
    .click();
  await p.locator("#save").click();
  await p.getByText("Documento guardado.", { exact: true }).waitFor();
  const d = JSON.parse(await readFile(archivo));
  assert.equal(d.pasos.find((v) => v.id === nuevo.id).nombre, nuevo.nombre);
  assert.equal(d.pasos.length, 10);
  assert.deepEqual(d.conexiones, [salida]);
});

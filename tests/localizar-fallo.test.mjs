// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import { ejemplo } from "./autonomia-ayudas.mjs";
import { saludo, prueba } from "./entrega-ayudas.mjs";
import { seleccionado, identidad, paso } from "./contratos-ayudas.mjs";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";

const objetivo = { nivel: "pizarra", elemento: "guardar", salida: "negativa" };
const muestra = {
  id: "hola",
  formato: 7,
  pasos: [
    {
      ...paso,
      nombre: "¿Hay lugar?",
      tipo: "decision",
      x: 240,
      y: 180,
      fuente: "saludo.js",
    },
    { ...paso, id: "ocupada", nombre: "Mensaje", x: 35, y: 445 },
    { ...paso, id: "libre", nombre: "Mensaje", x: 390, y: 445 },
    { ...paso, id: "otra", nombre: "Mensaje", x: 760, y: 445 },
  ],
  conexiones: [
    {
      id: "negativa",
      desde: "guardar",
      hasta: "ocupada",
      etiqueta: "Sin lugares",
    },
    { id: "positiva", desde: "guardar", hasta: "libre", etiqueta: "Queda uno" },
    {
      id: "vuelta",
      desde: "ocupada",
      hasta: "guardar",
      etiqueta: "Reintentar",
    },
  ],
};
const taquilla =
  "module.exports = cupos => cupos > 0 ? 'Entrada reservada' : 'anterior';\n";
const fijar = async (repo) => {
  await writeFile(join(repo, "saludo.js"), taquilla);
  await writeFile(join(repo, "taller.filum"), JSON.stringify(muestra));
  await writeFile(
    join(repo, "testigo.cjs"),
    "require('node:test')('última butaca',()=>require('node:assert/strict').equal(require('./saludo.js')(1),'Entrada reservada'));\n",
  );
};
const opciones = {
  configurar: fijar,
  pruebaJS:
    "require('node:test')('sin butacas',()=>require('node:assert/strict').equal(require('./saludo.js')(0),'Sala llena'));\n",
  contenido: {
    cambio: "Avisar cuando la sala está llena.",
    conservar: "Reservar la última butaca.",
    criterios: [
      "Sin lugares se ve Sala llena.",
      "Con una butaca se reserva la entrada.",
    ],
    impacto: [
      {
        ruta: "saludo.js",
        uso: "modificar",
        razon: "Decide el mensaje de la sala.",
      },
    ],
    ubicaciones: { K1: objetivo, K2: { ...objetivo, salida: "positiva" } },
  },
  procedimientos: { K1: prueba, K2: [...prueba.slice(0, -1), "testigo.cjs"] },
  propuesta: (_, n) => ({
    cambios: [{ ...saludo, despues: n === 1 ? "inténtalo" : "Sala llena" }],
  }),
};
async function iniciar(s, reintentar) {
  const sha = (v) => createHash("sha256").update(v).digest("hex");
  const texto = await readFile(join(s.repo, "saludo.js"), "utf8");
  assert.equal(texto, taquilla);
  const fuentes_revisadas = sha(JSON.stringify([["saludo.js", sha(texto)]]));
  return s.arrancar("asistido", { reintentar, fuentes_revisadas });
}
async function cuadro(s) {
  await s.activar();
  const i = await iniciar(s);
  const r = await s.resultado();
  assert.equal(r.intento.id, i.intento.id);
  assert.deepEqual(
    r.recibo.criterios.map((k) => k.estado),
    ["falló", "pasó"],
  );
  assert.equal(r.recibo.traza.modo, "asistido");
  assert.equal(r.recibo.traza.conexion, "api");
  assert.equal(r.recibo.traza.ubicaciones.K1.salida, "negativa");
  await s.p
    .locator('[data-conexion="negativa"][data-evidencia="fallo"]')
    .waitFor();
  return r;
}

if (process.platform === "linux")
  for (const canal of ["ratón", "teclado", "tacto"])
    test(
      "Ubicar · fallo de una salida con testigo, ciclo y homónimos · " + canal,
      async (t) => {
        const movil = canal === "tacto";
        const s = await ejemplo(t, {
          ...opciones,
          opciones: movil
            ? {
                viewport: { width: 390, height: 852 },
                isMobile: true,
                hasTouch: true,
                reducedMotion: "reduce",
              }
            : {},
        });
        const { p, call } = s;
        const r = await cuadro(s);
        const elegir = async (x) =>
          canal === "teclado" ? x.press("Enter") : movil ? x.tap() : x.click();
        assert.equal(
          await p.locator('[data-evidencia="fallo"][data-conexion]').count(),
          1,
        );
        assert.equal(
          await p
            .locator('[data-paso="ocupada"]')
            .getAttribute("data-evidencia"),
          "revisar",
        );
        for (const id of ["otra", "libre"])
          assert.equal(
            await p
              .locator('[data-paso="' + id + '"]')
              .getAttribute("data-evidencia"),
            null,
          );
        assert.equal(
          await p
            .locator('[data-conexion="positiva"]')
            .getAttribute("data-evidencia"),
          null,
        );
        const zona = p.locator(".resultado-contrato").first();
        await elegir(zona.locator("summary").first());
        await zona
          .getByText(/Propuesta aislada disponible/)
          .first()
          .waitFor();
        if (process.env.FILUM_FALLOS)
          await p.screenshot({
            path: join(process.env.FILUM_FALLOS, canal + ".png"),
          });
        await elegir(zona.getByRole("button", { name: /Ver el fallo de K1/ }));
        const ctx = await seleccionado(call, "negativa");
        const flecha = p.locator('[data-conexion="negativa"]');
        await p.waitForFunction(
          () => {
            const f = document.querySelector('[data-conexion="negativa"]');
            const b = f.getBoundingClientRect(),
              z = f.closest(".scroll").getBoundingClientRect();
            return (
              b.top > z.top + 28 &&
              b.bottom < z.bottom - 42 &&
              b.left >= z.left &&
              b.right <= z.right
            );
          },
          null,
          { timeout: 2500 },
        );
        const a = await flecha.boundingBox(),
          b = await p.locator('[data-conexion="vuelta"]').boundingBox();
        assert.ok(
          a.x + a.width < b.x ||
            b.x + b.width < a.x ||
            a.y + a.height < b.y ||
            b.y + b.height < a.y,
          "Las etiquetas de ida y vuelta se pisan",
        );
        if (process.env.FILUM_FALLOS)
          await p.screenshot({
            path: join(process.env.FILUM_FALLOS, canal + "-seleccion.png"),
          });
        assert.equal(ctx.origen.tipo, "conexion");
        assert.equal(ctx.contratos[0].id, "prueba");
        await p.locator(".resultado-contrato").first().waitFor();
        assert.equal(ctx.fallos[0].criterio, "K1");
        assert.equal(ctx.fallos[0].ubicacion.salida, ctx.origen.elemento);
        assert.equal(ctx.fallos[0].intento, r.intento.id);
        await s.guardar();
        const bytes = await readFile(s.archivo, "utf8");
        const d = JSON.parse(bytes);
        assert.equal(d.formato, 9);
        assert.equal(d.ejecuciones[0].aceptacion_humana, undefined);
        assert.equal(d.ejecuciones[0].traza.modo, "asistido");
        for (const dato of [
          s.repo,
          "/tmp/",
          "filum-ejecuciones",
          "Agente de ensayo",
          "module.exports",
          "clave_temporal",
          "127.0.0.1",
        ])
          assert.ok(!bytes.includes(dato), dato);
        if (canal === "teclado") {
          const cambio = structuredClone(d);
          cambio.ejecuciones[0].traza.ubicaciones.K1.salida = "positiva";
          for (const contenido of [cambio, { ...d, formato: 8 }]) {
            const res = await fetch(s.url + "/api/documentos/guardar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                nombre: "taller.filum",
                rama: "main",
                documento: contenido,
                base: bytes,
              }),
            });
            assert.equal(res.status, 400);
          }
          assert.equal(await readFile(s.archivo, "utf8"), bytes);
          const repo = await proyecto(t),
            archivo = join(repo, "copia.filum");
          await copyFile(s.archivo, archivo);
          const h = await abrir(t, archivo, "/"),
            c = await cliente(h.url);
          const a = h.pagina;
          a.setDefaultTimeout(11000);
          await a.locator('[data-paso="guardar"]').press("Enter");
          const selec = await seleccionado(c, "guardar");
          assert.equal(selec.fallos[0].intento, r.intento.id);
          await a.locator(".resultado-contrato summary").first().press("Enter");
          await a
            .getByText(/La copia aislada no está en este equipo/)
            .first()
            .waitFor();
          assert.equal(
            (await (await fetch(h.url + "/api/agentes")).json()).modo,
            "controlado",
          );
          assert.equal(await readFile(archivo, "utf8"), bytes);
        }
        if (canal === "ratón") {
          await elegir(p.locator('[data-paso="guardar"]'));
          await elegido(s);
          const ficha = p.locator(".resultado-contrato").first();
          if (!(await ficha.evaluate((e) => e.open)))
            await elegir(ficha.locator("summary").first());
          await elegir(
            ficha.getByRole("button", { name: /Preparar corrección de K1/ }),
          );
          for (let j = 0; j < 60; j++) {
            const ctx = await seleccionado(s.call, "guardar");
            if (ctx.contratos.length === 2) break;
            await pausa(100);
          }
          const consulta = await seleccionado(call, "guardar");
          const nueva = consulta.contratos.find((c) => c.id !== "prueba");
          assert.ok(nueva);
          const rev = nueva.revisiones[0];
          assert.ok(!rev.sello);
          assert.match(rev.contenido.cambio, /Sin lugares se ve Sala llena/);
          assert.match(rev.contenido.motivo, /falló/i);
          assert.match(rev.contenido.motivo, new RegExp(r.intento.id));
          assert.match(
            rev.contenido.motivo,
            new RegExp(r.recibo.probado.commit.slice(0, 8)),
          );
          assert.equal(rev.origenes[0].fuentes[0].ruta, "saludo.js");
          assert.equal(s.peticiones.length, 1);
        }
        await iniciar(s, r.intento.id);
        const final = await s.resultado();
        assert.equal(final.intento.estado, "comprobado", final.intento.detalle);
        await p
          .locator('[data-evidencia="fallo"]')
          .first()
          .waitFor({ state: "detached" });
        await s.guardar();
        const historial = JSON.parse(
          await readFile(s.archivo, "utf8"),
        ).ejecuciones;
        assert.equal(historial.length, 2);
        assert.equal(
          historial.find((h) => h.intento === r.intento.id).criterios[0].estado,
          "falló",
        );
      },
    );
const elegido = (s) => seleccionado(s.call, "guardar");
test("Ubicar · sin vínculo de criterio el resultado orienta al recorrido sin culpar un paso", async (t) => {
  const s = await ejemplo(t, {
    propuesta: () => ({ cambios: [{ ...saludo, despues: "error" }] }),
  });
  await s.arrancar("controlado");
  const r = await s.resultado();
  assert.equal(r.recibo.estado, "pruebas_fallidas");
  await s.p.locator(".resultado-contrato summary").first().click();
  await s.p
    .getByText(/Falta ubicar el paso/)
    .first()
    .waitFor();
  assert.equal(await s.p.locator('[data-evidencia="fallo"]').count(), 0);
  assert.deepEqual(r.recibo.traza.ubicaciones, {});
  const ctx = await elegido(s);
  await assert.rejects(
    s.call("proponer_contrato", {
      ...identidad(ctx),
      operacion: "ajena",
      contenido: {
        cambio: "Sin origen",
        criterios: ["ejemplo"],
        ubicaciones: { K1: objetivo },
      },
    }),
    /salida|origen|ubicaci/i,
  );
});

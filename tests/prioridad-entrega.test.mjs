// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import test from "node:test";
import { taller } from "./entrega-ayudas.mjs";
import { acuerdoSesion, conMapa, identidad, seleccionado } from "./contratos-ayudas.mjs";

const consultas = [
  "/api/mapa/estado",
  "/api/ejecuciones/estado",
  "/api/ejecuciones/actividad",
];
const ruta = (req) => new URL(req.url()).pathname;

test("C-125 · el chat sigue disponible durante una lectura y el proyecto vuelve a actualizarse al fallar o cerrar", async (t) => {
  const { p, ejecutar, guardar } = await taller(t);
  await ejecutar();
  await guardar();
  const d = p.getByRole("dialog", { name: "Revisar entrega" });
  const verSondeos = () => Promise.all(consultas.map((url) =>
    p.waitForRequest((req) => ruta(req) === url),
  ));
  async function retener(abrir, cancelar) {
    const solicitud = "**/api/ejecuciones/revisar";
    let liberar;
    const pausa = new Promise((resolver) => { liberar = resolver; });
    await p.route(solicitud, async (r) => {
      await pausa;
      if (cancelar) await r.continue();
      else await r.abort("failed");
    });
    try {
      await Promise.all([p.waitForRequest(solicitud), abrir()]);
      const fondo = [];
      const registrar = (req) => {
        if (consultas.includes(ruta(req))) fondo.push(ruta(req));
      };
      p.on("request", registrar);
      try {
        // Seis consultas del chat abarcan más de un periodo de cada reloj del proyecto.
        for (let i = 0; i < 6; i++) {
          await p.waitForRequest((req) => ruta(req) === "/api/propuesta");
        }
        assert.deepEqual(fondo, []);
      } finally {
        p.off("request", registrar);
      }
      if (cancelar) {
        await p.keyboard.press("Escape");
        await d.waitFor({ state: "hidden" });
        await verSondeos();
      }
    } finally {
      liberar();
      await p.unrouteAll({ behavior: "wait" });
    }
  }
  await verSondeos();
  await retener(() => p.getByRole("button", { name: "Revisar entrega" }).click(), false);
  await d.getByRole("alert").waitFor();
  await verSondeos();
  await d.getByRole("button", { name: "Reintentar" }).click();
  const diferencia = d.getByRole("button", { name: "Ver diferencia en saludo.js" });
  await diferencia.waitFor();
  await verSondeos();
  await retener(() => diferencia.click(), true);
  assert.equal(await d.isVisible(), false);
});

test("C-125 · volver a revisar retira la aprobación anterior antes de recibir el texto nuevo", async (t) => {
  const { p, call, mostrar } = await conMapa(t);
  const q = await mostrar("consultar-dibujo-compartido", "vigencia-sesion", "¿Hay una sesión compartida vigente?");
  await call("proponer_contrato", {
    ...identidad(q), operacion: "caducidad", contenido: acuerdoSesion,
  });
  const ficha = p.getByRole("article", { name: /Contrato · Explicar cómo/ });
  const revisar = ficha.getByRole("button", { name: "Revisar para aprobar" });
  const aprobar = ficha.getByRole("button", { name: "Aprobar r1", exact: true });
  await ficha.waitFor();
  const estado = await seleccionado(call, "vigencia-sesion");
  await call("revisar_contrato", {
    ...identidad(estado), contrato_id: "caducidad", revision: 1, solicitar_aprobacion: true,
  });
  await aprobar.waitFor();
  const nuevo = "Explicar la caducidad al volver";
  await call("proponer_contrato", {
    ...identidad(estado), operacion: "corregir", contrato_id: "caducidad",
    contenido: { ...acuerdoSesion, cambio: nuevo },
  });
  await ficha.getByRole("heading", { name: nuevo }).waitFor();
  await aprobar.click();
  await ficha.getByRole("alert").filter({ hasText: /cambió/ }).waitFor();

  const lecturas = "**/api/contratos/revision";
  let liberar;
  const pausa = new Promise((resolver) => { liberar = resolver; });
  await p.route(lecturas, async (r) => { await pausa; await r.continue(); });
  try {
    await Promise.all([p.waitForRequest(lecturas), revisar.click()]);
    assert.equal(await aprobar.isVisible(), false);
    assert.equal(await ficha.getByRole("button", { name: "Aprobar y ejecutar" }).isVisible(), false);
    assert.equal(await ficha.getByRole("status").filter({ hasText: /Leyendo/ }).isVisible(), true);
  } finally {
    liberar();
    await p.unrouteAll({ behavior: "wait" });
  }
  await aprobar.waitFor();
  assert.equal(await ficha.getByText("Aprobado · por implementar · r1").count(), 0);
  await aprobar.click();
  await ficha.getByText("Aprobado · por implementar · r1").waitFor();
});

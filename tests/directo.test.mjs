// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import { ejemplo } from "./autonomia-ayudas.mjs";
import { saludo } from "./entrega-ayudas.mjs";
import { git } from "./ayudas.mjs";

const texto = (s, ruta = "saludo.js") => readFile(join(s.repo, ruta), "utf8");
const raiz = (id) => ".git/filum-ejecuciones/" + id + "/";
const registro = async (s, id) =>
  JSON.parse(await texto(s, raiz(id) + "directo.json"));
const orden = { accion: "sintaxis_js", ruta: "saludo.js" };
const directo = async (s) => {
  await s.activar("directo");
  return (await s.arrancar("directo")).intento;
};

test("Directo · una elección activa el modo en esta copia y una entrega ejecuta código en ella", async (t) => {
  const s = await ejemplo(t, {
    propuesta: () => ({ cambios: [saludo], comandos: [orden] }),
    pruebaJS:
      "const fs=require('node:fs');require('node:test')('se ejecuta en el proyecto',()=>{require('node:assert/strict').equal(require('./saludo.js'),'hola');require('node:assert')(fs.existsSync('.git'));require('node:assert/strict').equal(process.env.FILUM_API_TEST,undefined)});\n",
    entorno: { FILUM_API_TEST: "señuelo" },
  });
  const { p } = s;
  const cabeza = git(s.repo, "rev-parse", "HEAD");
  await assert.rejects(s.arrancar("directo"), /modo|autoriz/);
  const panel = p.locator("#ajustes");
  const elegir = panel.getByRole("button", { name: /YOLO directo/ });
  // El perfil cambió desde otra vista. La decisión debe esperar al destino actual.
  let liberar;
  const lectura = new Promise((resolver) => { liberar = resolver; });
  await p.route("**/api/agentes", async (ruta) => {
    await lectura;
    await ruta.continue();
  }, { times: 1 });
  try {
    await Promise.all([
      p.waitForRequest("**/api/agentes"),
      p.locator("#configuracion").click(),
    ]);
    await panel.getByRole("button", { name: "Permisos" }).click();
    assert.equal(await elegir.count(), 0, "La vista todavía está leyendo el perfil vigente");
    assert.ok(await panel.getByText("Consultando perfiles…").isVisible());
  } finally {
    liberar();
  }
  await panel.getByText("Agente de ensayo", { exact: true }).waitFor();
  assert.equal(await elegir.getAttribute("aria-pressed"), "false");
  await elegir.click();
  await panel.getByText(/YOLO directo activo solo/).waitFor();
  assert.equal(await panel.locator(".autonomia input").count(), 0);
  if (process.env.FILUM_CAPTURAS_AUTONOMIA)
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS_AUTONOMIA, "directo.png"),
    });
  assert.equal(await elegir.getAttribute("aria-pressed"), "true");
  await panel.getByRole("button", { name: "Cerrar configuración" }).click();
  assert.equal(await p.locator("#modoActivo").innerText(), "YOLO directo");
  await assert.rejects(
    s.call("iniciar_ejecucion", { ...s.q, modo: "directo" }),
    /controlado/,
  );
  const i = (await s.arrancar("directo")).intento;
  assert.equal((await s.arrancar("directo")).intento.id, i.id);
  const r = await s.resultado();
  assert.equal(r.intento.estado, "comprobado", r.intento.detalle);
  assert.equal(r.intento.modo, "directo");
  assert.equal(s.peticiones.length, 1);
  assert.equal(await texto(s), "module.exports = 'hola';\n");
  assert.equal(git(s.repo, "rev-parse", "HEAD"), cabeza);
  const evidencia = await registro(s, i.id);
  assert.deepEqual(evidencia.diferencias, ["saludo.js"]);
  assert.equal(evidencia.comandos[0].estado, "pasó");
  assert.equal(evidencia.exteriores, "desconocidos");
  assert.notEqual(evidencia.antes, evidencia.despues);
  assert.ok(r.recibo.artefactos["directo.json"]);
  await s.guardar();
  await p.reload();
  await p.getByText(/Pizarra MCP · taller.filum/).waitFor();
  await p.locator("#modoActivo").waitFor({ state: "hidden" });
  await assert.rejects(s.arrancar("directo"), /otra vista/i);
  const e = await (await fetch(s.url + "/api/agentes")).json();
  assert.equal(e.modo, "controlado");
  assert.notEqual(e.alcance_modo.sesion, s.q.sesion);
  await assert.rejects(
    s.arrancar("directo", { sesion: e.alcance_modo.sesion }),
    /autoriz|modo/,
  );
});

test("Directo · fallar la comprobación conserva la edición y el resultado sin repetirla", async (t) => {
  const s = await ejemplo(t, {
    propuesta: () => ({ cambios: [{ ...saludo, despues: "adiós" }] }),
  });
  const i = await directo(s);
  const r = await s.resultado();
  assert.equal(r.intento.estado, "pruebas_fallidas", r.intento.detalle);
  assert.equal(r.recibo.criterios[0].estado, "falló");
  assert.match(await texto(s), /adiós/);
  assert.match(r.intento.detalle, /carpeta/);
  assert.equal((await s.arrancar("directo")).intento.id, i.id);
  assert.equal(s.peticiones.length, 1);
});

test("Directo · detener al comprobar mantiene lo escrito e impide acreditar un éxito", async (t) => {
  const s = await ejemplo(t, {
    pruebaJS: `
      const fs = require("node:fs");
      require("node:test")("espera", async () => {
        fs.writeFileSync("../iniciando", String(process.pid));
        fs.renameSync("../iniciando", "../comprobando");
        await new Promise(r => setTimeout(r, 30000));
        fs.writeFileSync("../terminada", "fin");
      });
    `,
  });
  const i = await directo(s);
  // El log se abre antes de lanzar la prueba. La señal la escribe la prueba
  // en la carpeta temporal, fuera de los archivos que Filum compara.
  const limite = AbortSignal.timeout(45_000);
  let pid;
  while (!pid) {
    limite.throwIfAborted();
    try {
      pid = Number(await texto(s, "../comprobando"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await pausa(80);
    }
  }
  assert.ok(Number.isSafeInteger(pid) && pid > 0);
  assert.ok(process.kill(pid, 0), "La prueba debe estar en curso al pedir detener");
  await texto(s, raiz(i.id) + "K1.log");
  const e = await (await fetch(s.url + "/api/agentes")).json();
  await s.control({ accion: "detener", id: e.operaciones[0].id });
  const r = await s.resultado();
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  await assert.rejects(texto(s, "../terminada"), { code: "ENOENT" });
  assert.equal(r.recibo.criterios[0].estado, "pendiente");
  assert.match(r.intento.detalle, /cancel|detuv/i);
  assert.equal(await texto(s), "module.exports = 'hola';\n");
  assert.deepEqual((await registro(s, i.id)).diferencias, ["saludo.js"]);
});

test("Directo · una edición durante la respuesta suspende la entrega antes de escribir", async (t) => {
  const s = await ejemplo(t, {
    antesDeResponder: (x) => writeFile(join(x.repo, "otra.js"), "// humano\n"),
  });
  const i = await directo(s);
  const r = await s.resultado();
  assert.equal(r.intento.estado, "conflicto", r.intento.detalle);
  assert.match(await texto(s), /anterior/);
  assert.equal(await texto(s, "otra.js"), "// humano\n");
  assert.deepEqual((await registro(s, i.id)).diferencias, ["otra.js"]);
});
test("Directo · una orden de publicación o escritura de la prueba se rechaza antes de aplicar", async (t) => {
  const casos = [
    {
      propuesta: {
        cambios: [saludo],
        comandos: [{ accion: "git push", ruta: "saludo.js" }],
      },
      motivo: /diagnóstico solicitado no está autorizado/,
    },
    {
      propuesta: {
        cambios: [{ ruta: "prueba.cjs", antes: "hola", despues: "anterior" }],
      },
      motivo: /comprobación protegida/,
    },
    {
      propuesta: {
        cambios: [saludo],
        comandos: [{ accion: "sintaxis_js", ruta: "../ajeno.js" }],
      },
      motivo: /ruta de la orden/,
    },
  ];
  const s = await ejemplo(t, { propuesta: (_, n) => casos[n - 1].propuesta });
  const prueba = await texto(s, "prueba.cjs");
  await s.activar("directo");
  let reintentar;
  for (const [n, { motivo }] of casos.entries()) {
    const { intento } = await s.arrancar("directo", { reintentar });
    assert.notEqual(intento.id, reintentar);
    const r = await s.resultado();
    assert.equal(s.peticiones.length, n + 1);
    assert.equal(r.intento.id, intento.id);
    assert.equal(r.intento.estado, "fallo", r.intento.detalle);
    assert.match(r.intento.detalle, motivo);
    assert.equal(await texto(s), "module.exports = 'anterior';\n");
    assert.equal(await texto(s, "prueba.cjs"), prueba);
    assert.deepEqual((await registro(s, intento.id)).diferencias, []);
    reintentar = intento.id;
  }
});
test(
  "Directo · el bloqueo de la copia detiene a otro escritor y se libera al terminar",
  { skip: process.platform !== "linux" },
  async (t) => {
    const { spawnSync } = await import("node:child_process");
    let durante;
    const candado = (x) =>
      spawnSync("flock", [
        "-sn",
        join(x.repo, ".git/filum-ejecuciones/escritor.lock"),
        "true",
      ]).status;
    const s = await ejemplo(t, {
      antesDeResponder: (x) => {
        durante = candado(x);
      },
    });
    await directo(s);
    await s.resultado();
    assert.equal(durante, 1);
    for (let i = 0; i < 50 && candado(s) !== 0; i++) await pausa(30);
    assert.equal(candado(s), 0);
  },
);
test("Directo · un cambio de rama antes de escribir se registra como interrupción y no toca la nueva rama", async (t) => {
  const s = await ejemplo(t, {
    antesDeResponder: (x) => {
      git(x.repo, "switch", "-qc", "otra");
    },
  });
  const i = await directo(s);
  for (let n = 0; n < 160; n++) {
    if (await texto(s, raiz(i.id) + "recibo.json").catch(() => "")) break;
    await pausa(45);
  }
  const r = JSON.parse(await texto(s, raiz(i.id) + "recibo.json"));
  assert.notEqual(r.estado, "comprobado");
  assert.equal((await registro(s, i.id)).rama_final, "otra");
  assert.match(await texto(s), /anterior/);
});
test("Directo · pedir una orden a Controlado no ejecuta la orden ni escribe el parche", async (t) => {
  const s = await ejemplo(t, {
    propuesta: () => ({ cambios: [saludo], comandos: [orden] }),
  });
  await s.arrancar("controlado");
  const r = await s.resultado();
  assert.equal(s.peticiones.length, 1, r.intento.detalle);
  assert.notEqual(r.intento.estado, "comprobado");
  assert.match(await texto(s), /anterior/);
});
test("Directo · cancelar desde la pizarra antes del primer parche deja el intento sin parche", async (t) => {
  let liberar;
  const espera = new Promise((r) => {
    liberar = r;
  });
  const s = await ejemplo(t, { antesDeResponder: () => espera });
  t.after(liberar);
  await s.p.locator("#configuracion").click();
  const panel = s.p.locator("#ajustes");
  await panel.getByRole("button", { name: "Permisos" }).click();
  await panel.getByRole("button", { name: /YOLO directo/ }).click();
  await panel.getByText(/YOLO directo activo solo/).waitFor();
  await panel.getByRole("button", { name: "Cerrar configuración" }).click();
  await s.p.getByRole("button", { name: /Ejecutar r1 en/ }).click();
  const boton = s.p.getByRole("button", { name: "Detener ejecución" });
  await boton.waitFor();
  await boton.click();
  const r = await s.resultado();
  liberar();
  assert.notEqual(r.intento.estado, "comprobado", r.intento.detalle);
  assert.equal(r.intento.primer_envio, null);
  assert.equal((await registro(s, r.intento.id)).primer_parche, null);
  assert.match(await texto(s), /anterior/);
});
test("Directo · la prueba no acredita cambios hechos durante la verificación", async (t) => {
  const s = await ejemplo(t, {
    pruebaJS:
      "require('node:test')('escribe',()=>{require('node:fs').writeFileSync('desde-prueba.js','// archivo descubierto')});\n",
  });
  const i = await directo(s);
  const r = await s.resultado();
  assert.equal(r.recibo.criterios[0].estado, "pendiente", r.intento.detalle);
  assert.equal(r.recibo.arbol, null);
  assert.deepEqual((await registro(s, i.id)).diferencias, [
    "desde-prueba.js",
    "saludo.js",
  ]);
});

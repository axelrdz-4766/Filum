// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { abrir, git, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { identidad, seleccionado } from "./contratos-ayudas.mjs";
import { dosSalas } from "./salas-ayudas.mjs";

const orden = ["node", "--test", "--test-reporter=tap", "butacas.cjs"];
const pruebaDeSala = [
  'const test = require("node:test");',
  'const assert = require("node:assert/strict");',
  'const reservar = require("./Norte.js");',
  'test("Sin cupo", () => assert.equal(reservar(0), "Agotado"));',
  'test("Con cupo", () => assert.equal(reservar(1), "Reserva"));',
].join("\n");

async function cine(t) {
  const repo = await proyecto(t);
  const { archivo, norte } = await dosSalas(repo);
  // Incluso una ejecución que no cambia el repositorio debe dejar rastro.
  const testigo = await mkdtemp(join(tmpdir(), "filum-testigo-"));
  t.after(() => rm(testigo, { recursive: true, force: true }));
  const marca = join(testigo, "ejecutada");
  const prueba = pruebaDeSala + '\nrequire("node:fs").appendFileSync(' + JSON.stringify(marca) + ', "x");';
  const sinEjecucion = () => assert.rejects(readFile(marca), { code: "ENOENT" });
  await writeFile(join(repo, "butacas.cjs"), prueba);
  await writeFile(join(repo, "otra.cjs"), prueba.replace("Norte.js", "Sur.js"));
  git(repo, "add", "Norte.js", "Sur.js", "butacas.cjs", "otra.cjs");
  git(repo, "commit", "-m", "Dos salas y dos pruebas");
  const { pagina, url } = await abrir(t, archivo, "/", { reducedMotion: "reduce" });
  await pagina.getByText(/Pizarra MCP/).waitFor();
  const call = await cliente(url);
  const rpc = async (n, q) => JSON.parse(await call(n, q));
  const { documento_id, version } = await rpc("contexto", { alcance: "orientacion" });
  const paso = norte.negativa.hasta;
  await rpc("mostrar_flujo", {
    documento_id, version, consulta: "Sala llena", accion_id: norte.accion.id, paso_id: paso,
  });
  const ctx = await seleccionado(call, paso);
  const guiar = async (opciones) =>
    (await rpc("contexto", { alcance: "cambio", ...opciones })).guia_chat;
  const boton = (name) => pagina.getByRole("button", { name, exact: true });
  return { repo, rpc, pagina, boton, guiar, ctx, norte, prueba, marca, sinEjecucion };
}

test("C-125 · descubre una prueba por su relación con el paso sin ejecutarla", async (t) => {
  const { rpc, ctx, repo, sinEjecucion } = await cine(t);
  const ficha = await rpc("localizar_cambio", {
    documento_id: ctx.documento_id, version: ctx.version, consulta: "Repáralo",
  });
  const pruebas = ficha.otras_pruebas_del_gesto;
  assert.deepEqual(pruebas.map(p => p.ruta), ["butacas.cjs"]);
  assert.equal(pruebas[0].ejecutor, "node:test");
  assert.deepEqual(pruebas[0].casos.map(c => c.nombre), ["Sin cupo", "Con cupo"]);
  await sinEjecucion();
  assert.equal(git(repo, "diff", "--name-only"), "");
});

for (const permitir of [false, true]) {
  test("C-125 · " + (permitir ? "autorizar las pruebas para el chat" : "aprobar sólo la revisión") + " espera al agente", async (t) => {
    const { repo, rpc, pagina, boton, guiar, norte, prueba, marca, sinEjecucion } = await cine(t);
    const guia = await guiar({ peticion: "Sin cupo quiero leer Agotado" });
    const propuesta = guia.argumentos;
    Object.assign(propuesta.contenido, {
      conservar: "Reservar con plazas",
      criterios: ["Sin plazas muestra Agotado", "Con plazas responde Reserva"],
      procedimientos: { K1: orden },
      impacto: [
        { ruta: "Norte.js", uso: "modificar", razon: "Aviso" },
        { ruta: "butacas.cjs", uso: "comprobar", razon: "Probar ambas salidas" },
      ],
    });
    const { retomar } = await rpc("proponer_contrato", propuesta);
    await boton("Revisar para aprobar").click();
    const destino = pagina.locator(".destino-revision");
    await destino.getByText(repo,{exact:true}).waitFor();
    assert.match(await destino.innerText(),/Codex [0-9a-f]{6} · Controlado/);
    assert.match(await destino.innerText(),/Desde Filum · .*Controlado/);
    assert.match(await destino.innerText(),/main/);
    const manual = pagina.locator(".revision-contrato .botones-contrato");
    assert.equal(await manual.getByRole("button").first().innerText(), "Aprobar y ejecutar");
    if (!permitir) {
      const lectura = await rpc("revisar_contrato", {
        ...identidad(await rpc("contexto", { alcance: "cambio" })),
        contrato_id: retomar.contrato_id, revision: 1,
        autorizar_pruebas_en: "main",
      });
      assert.equal(lectura.aprobada, false);
    }
    assert.equal((await guiar({ retomar })).paso, "esperar_aprobacion");
    const conPruebas = "Aprobar con pruebas para el chat";
    await boton(permitir ? conPruebas : "Aprobar r1").click({ timeout: 12000 });
    await pagina.getByText("Aprobado · por implementar · r1").waitFor();
    if (permitir) await pagina.getByText(/En espera del chat\. Pídele/).waitFor();
    const q = (await guiar({ retomar })).argumentos;
    const estado = await rpc("consultar_ejecucion", q);
    assert.equal(estado.intento, null);
    await sinEjecucion();
    assert.equal(git(repo, "diff", "--name-only"), "");
    const { intento } = await rpc("iniciar_ejecucion", q);
    await rpc("entregar_parche", {
      ...q, intento: intento.id,
      cambios: [{ ruta: "Norte.js", antes: norte.codigo, despues: "Agotado" }],
    });
    const final = await rpc("consultar_ejecucion", q);
    if (permitir) assert.equal(await readFile(marca, "utf8"), "x");
    else await sinEjecucion();
    assert.deepEqual(final.recibo.criterios.map(c => c.estado),
      [permitir ? "pasó" : "pendiente", "pendiente"]);
    assert.equal(await readFile(join(repo, "butacas.cjs"), "utf8"), prueba);
    assert.equal(git(repo, "diff", "--name-only"), "Norte.js");
  });
}

for (const pruebas of [true, false]) {
  test("C-125 · el chat nombra el primer botón para continuar " + (pruebas ? "con pruebas" : "sin pruebas"), async (t) => {
    const { pagina, rpc, guiar, boton, sinEjecucion, repo } = await cine(t);
    const { argumentos } = await guiar({ peticion: "Avisa si no hay plazas" });
    Object.assign(argumentos.contenido, {
      conservar: "Seguir reservando si hay plazas",
      criterios: ["Sin plazas muestra Agotado"],
      procedimientos: pruebas ? { K1: orden } : {},
    });
    const { retomar } = await rpc("proponer_contrato", argumentos);
    const abrir = boton("Revisar para aprobar");
    await abrir.waitFor();
    const esperado = pruebas ? "Aprobar con pruebas para el chat" : "Aprobar r1";
    // «Dale» llega antes de que la persona haya abierto la revisión.
    const previa = await guiar({ retomar });
    assert.equal(previa.paso, "esperar_aprobacion");
    assert.equal(previa.autoriza_ejecucion, false);
    const entrada = previa.instruccion.indexOf(await abrir.innerText());
    assert.ok(entrada >= 0 && entrada < previa.instruccion.indexOf(esperado), previa.instruccion);
    assert.equal(await boton(esperado).count(), 0);
    await sinEjecucion();
    const acuse = await rpc("revisar_contrato", {
      ...identidad(await rpc("contexto", { alcance: "cambio" })),
      contrato_id: retomar.contrato_id, revision: 1, solicitar_aprobacion: true,
    });
    assert.equal(acuse.estado, "revision_en_el_pizarron");
    const opciones = pagina.locator(".revision-contrato .botones-contrato");
    await opciones.waitFor();
    const primera = opciones.getByRole("button").first();
    assert.equal(await primera.innerText(), esperado);
    assert.equal(await opciones.locator(".accion-principal").innerText(), esperado);
    assert.ok((await primera.boundingBox()).y < (await boton("Aprobar y ejecutar").boundingBox()).y);
    const espera = await guiar({ retomar });
    assert.equal(espera.paso, "esperar_aprobacion");
    assert.equal(espera.autoriza_ejecucion, false);
    for (const indicacion of [acuse.control, espera]) {
      assert.ok(indicacion.instruccion.includes(esperado), indicacion.instruccion);
      assert.equal(indicacion.instruccion.includes("Aprobar con pruebas para el chat"), pruebas);
    }
    await primera.focus();
    await pagina.keyboard.press("Enter");
    await pagina.getByText("Aprobado · por implementar · r1").waitFor();
    const q = (await guiar({ retomar })).argumentos;
    assert.equal((await rpc("consultar_ejecucion", q)).intento, null);
    await sinEjecucion();
    assert.equal(git(repo, "diff", "--name-only"), "");
  });
}

test("C-125 · una aprobación con otra huella no autoriza las pruebas", async (t) => {
  const { rpc, pagina, boton, guiar, sinEjecucion } = await cine(t);
  const { argumentos } = await guiar({ peticion: "Avisar sin plazas" });
  Object.assign(argumentos.contenido, {
    conservar: "Reservar con plazas", criterios: ["Avisa al llenarse"],
    procedimientos: { K1: orden },
  });
  const { retomar } = await rpc("proponer_contrato", argumentos);
  await boton("Revisar para aprobar").click();
  await pagina.route("**/api/contratos/aprobar", route => {
    const datos = route.request().postDataJSON();
    return route.continue({ postData: JSON.stringify({ ...datos, sha256: "0".repeat(64) }) });
  }, { times: 1 });
  await boton("Aprobar con pruebas para el chat").click();
  await pagina.getByText(/El texto cambió desde que lo revisaste/).first().waitFor({ timeout: 9000 });
  assert.equal((await guiar({ retomar })).paso, "esperar_aprobacion");
  await sinEjecucion();
});

test("C-125 · si cambió la rama no se aprueba ni se entregan pruebas al chat", async (t) => {
  const { rpc, pagina, boton, guiar, repo } = await cine(t);
  const { argumentos } = await guiar({ peticion: "Avisar sin plazas" });
  Object.assign(argumentos.contenido, {
    conservar: "Reservar con plazas", criterios: ["Avisa al llenarse"],
    procedimientos: { K1: orden },
  });
  const { retomar } = await rpc("proponer_contrato", argumentos);
  await boton("Revisar para aprobar").click();
  const autorizar = boton("Aprobar con pruebas para el chat");
  await autorizar.waitFor();
  git(repo, "switch", "-q", "-c", "otra");
  const respuesta = pagina.waitForResponse(r => r.url().endsWith("/api/contratos/aprobar"));
  await autorizar.click();
  assert.equal((await respuesta).status(), 409);
  git(repo, "switch", "-q", "main");
  assert.equal((await guiar({ retomar })).paso, "esperar_aprobacion");
});

test("C-125 · si no se pueden asociar las pruebas, el acuerdo sigue en borrador", async (t) => {
  const { rpc, pagina, boton, guiar } = await cine(t);
  const { argumentos } = await guiar({ peticion: "Avisar sin plazas" });
  Object.assign(argumentos.contenido, {
    conservar: "Reservar con plazas", criterios: ["Avisa al llenarse"],
    procedimientos: { K2: orden },
  });
  const { retomar } = await rpc("proponer_contrato", argumentos);
  await boton("Revisar para aprobar").click();
  await boton("Aprobar con pruebas para el chat").click();
  await pagina.getByText(/Cada procedimiento necesita/).first().waitFor({ timeout: 9000 });
  assert.equal((await guiar({ retomar })).paso, "esperar_aprobacion");
});

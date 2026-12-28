// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { identidad, guardar, seleccionado } from "./contratos-ayudas.mjs";
import { setTimeout as pausa } from "node:timers/promises";

import { acciones, portada, lineal, recorrido } from "./sala-mapa.mjs";
async function iniciar(t, archivo) {
  const { pagina: p, url, cerrar } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(9000);
  await p.getByText(/Pizarra MCP/).waitFor();
  const call = await cliente(url),
    ctx = async () =>
      JSON.parse(await call("contexto", { alcance: "orientacion" }));
  const pedir = async (args = {}) =>
    JSON.parse(await call("mapear_repo", args));
  const entregar = async ({ documento_id, version, lote_id }, contenido) =>
    JSON.parse(
      await call("entregar_mapa", {
        documento_id,
        version,
        lote_id,
        contenido,
      }),
    );
  const ampliar = async (accion_id = "sala", extra = {}) =>
    pedir({ ampliar: { ...identidad(await ctx()), accion_id, ...extra } });
  return { p, call, cerrar, pedir, entregar, ampliar, ctx };
}

test("C-124 · al esperar el primer dibujo distingue consultas, pausa y entrega del chat", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "cine.filum");
  const original = JSON.stringify({ id: "cine", formato: 2, pasos: [], conexiones: [] });
  await writeFile(archivo, original);
  await writeFile(join(repo, "sala.js"), "export function reservar() {}\n");
  git(repo, "add", "sala.js");
  git(repo, "-c", "commit.gpgSign=false", "commit", "-qm", "Cine");
  const s = await iniciar(t, archivo);
  const lote = await s.pedir();
  const aviso = s.p.locator("#estadoMapa");
  const tarjeta = s.p.locator("#preparandoMapa");
  const boton = s.p.locator("#mapear");
  await tarjeta.waitFor();
  const pedido = {
    lectura_id: lote.lectura.id,
    fuente: { ruta: "sala.js", sha256: lote.lectura.fuentes["sala.js"], desde: 1, hasta: 1 },
  };
  await assert.rejects(s.call("leer_fuente_mapa", { ...pedido, lectura_id: "otra" }));
  await s.call("leer_fuente_mapa", pedido);
  await aviso.filter({ hasText: "1 fragmento consultado" }).waitFor();
  // El reloj de Rust se comprueba aparte. Simula el aviso que recibe la vista.
  const url = "**/api/mapa/estado**";
  const pausa = (r) => r.fulfill({
    json: { estado: "parcial", chat: { cliente: "Codex", etapa: "sin_novedades" } },
  });
  await s.p.route(url, pausa);
  await tarjeta.getByRole("heading", { name: "Aún falta la portada" }).waitFor();
  assert.match(await tarjeta.innerText(), /Si el chat terminó/);
  assert.equal(await tarjeta.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  assert.ok(await boton.isEnabled());
  await s.p.unroute(url, pausa);
  await s.call("leer_fuente_mapa", pedido);
  await aviso.filter({ hasText: "2 fragmentos consultados" }).waitFor();
  await tarjeta.getByRole("heading", { name: "Preparando la portada" }).waitFor();
  assert.ok(await boton.isDisabled());
  await s.entregar(lote, portada);
  await aviso.filter({ hasText: /Avance recibido.*0\/2/ }).waitFor();
  assert.ok(await tarjeta.isHidden());
  assert.doesNotMatch(await aviso.innerText(), /pulsa Actualizar mapa/);
  assert.equal(await readFile(archivo, "utf8"), original);
});

async function comprobarEntrada(p, escala) {
  const rombo = p.getByRole("button", { name: "¿Quedan asientos?", exact: true });
  await rombo.getByText("Entrada", { exact: true }).waitFor();
  const { centro, limite, espacio } = await rombo.evaluate((nodo) => {
    const caja = nodo.getBoundingClientRect();
    const rol = nodo.querySelector(".rol-flujo").getBoundingClientRect();
    const titulo = nodo.querySelector("span:not(.guia-mcp)").getBoundingClientRect();
    const cx = caja.x + caja.width / 2, cy = caja.y + caja.height / 2;
    const borde = (r) =>
      (2 * Math.max(cx - r.left, r.right - cx)) / caja.width +
      (2 * Math.max(cy - r.top, r.bottom - cy)) / caja.height;
    return {
      centro: Math.abs(titulo.y + titulo.height / 2 - cy),
      limite: Math.max(borde(rol), borde(titulo)),
      espacio: titulo.top - rol.bottom,
    };
  });
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({ path: join(process.env.FILUM_CAPTURAS, "entrada-" + escala + ".png") });
  assert.ok(centro < 1, "Centro de la pregunta desplazado " + centro + " px");
  assert.ok(limite < 1, "Ambos textos deben quedar dentro del rombo");
  assert.ok(espacio > 1, "El título necesita espacio debajo de Entrada");
}

test("C-093 · ampliar una sola ficha sin crear otra pizarra y recuperarla en una copia", async (t) => {
  const repo = await proyecto(t),
    archivo = join(repo, "cine.filum"),
    vecino = join(repo, "otro.filum");
  const original = JSON.stringify({
    id: "cine",
    formato: 2,
    pasos: [],
    conexiones: [],
  });
  await writeFile(archivo, original);
  await writeFile(vecino, original);
  await writeFile(
    join(repo, "sala.js"),
    "export function reservar(n){ return n>0?'Reserva':'Llena' }\n",
  );
  git(repo, "add", "sala.js");
  git(repo, "-c", "commit.gpgSign=false", "commit", "-qm", "Cine");
  const s = await iniciar(t, archivo);
  const primero = await s.pedir();
  const aviso = s.p.locator("#estadoMapa");
  const tarjeta = s.p.locator("#preparandoMapa");
  await aviso.filter({ hasText: /Esperando a Codex/ }).waitFor();
  await tarjeta.waitFor();
  assert.ok(
    await tarjeta.evaluate(
      (el) => el.getAnimations({ subtree: true }).length > 0,
    ),
  );
  if (process.env.FILUM_CAPTURAS)
    await s.p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "espera-chat.png"),
    });
  await s.p.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await tarjeta.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
  );
  assert.ok(await s.p.locator("#mapear").isDisabled());
  await s.entregar(primero, portada);
  for (let i = 0; i < 2; i++) {
    const lote = await s.pedir();
    assert.equal(lote.fase, "profundidad");
    await aviso
      .filter({
        hasText: new RegExp(
          "Esperando a Codex.*" + i + "/2 acciones revisadas",
        ),
      })
      .waitFor();
    assert.ok(await tarjeta.isHidden());
    await s.entregar(lote, { acciones: { [lote.accion_pendiente]: lineal } });
  }
  await s.p
    .locator("#estadoMapa")
    .filter({ hasText: "Mapa disponible" })
    .waitFor();
  await guardar(s.p);
  assert.ok(await s.p.locator("#mapear").isEnabled());
  const antes = JSON.parse(await readFile(archivo));
  assert.equal(antes.mapa.acciones.sala.profundidad.tipo, "lineal");
  await assert.rejects(s.ampliar("sala", { version: "anterior" }), /Confirma/);
  const previa = await s.ctx();
  const lote = await s.ampliar();
  assert.equal(lote.accion_pendiente, "sala");
  assert.equal(lote.ficha_pendiente.nombre, "Reservar");
  assert.deepEqual(lote.archivos, ["sala.js"]);
  const ref = {
    lectura_id: lote.lectura.id,
    fuente: { ruta: "sala.js", sha256: lote.lectura.fuentes["sala.js"], desde: 1, hasta: 1 },
  };
  const linea = JSON.parse(await s.call("leer_fuente_mapa",ref));
  assert.equal(linea.texto,await readFile(join(repo,"sala.js"),"utf8"));
  await assert.rejects(
    s.entregar(lote, { acciones: { consulta: recorrido } }),
    /acción/,
  );
  const entrega = { acciones: { sala: recorrido } };
  await s.entregar(lote, entrega);
  await assert.rejects(s.call("leer_fuente_mapa",ref),/lote/i);
  await s.entregar(lote, entrega);
  for (let i = 0; i < 70 && (await s.ctx()).version === previa.version; i++)
    await pausa(50);
  await s.p.locator("#save:not([disabled])").waitFor();
  const q = await s.ctx();
  await s.call("mostrar_flujo", {
    documento_id: q.documento_id,
    version: q.version,
    accion_id: "sala",
    consulta: "Reservar",
    relaciones: ["no"],
  });
  await seleccionado(s.call, "llena");
  await s.p.locator('[data-conexion="mapa:relacion:no"].resaltado').waitFor();
  await comprobarEntrada(s.p, "normal");
  await s.p.getByRole("button", { name: "Alejar", exact: true }).click();
  await s.p.locator('.zoom [title="Restablecer zoom"]').filter({ hasText: "75%" }).waitFor();
  await comprobarEntrada(s.p, "reducida");
  await guardar(s.p);
  const despues = JSON.parse(await readFile(archivo));
  assert.equal(despues.id, antes.id);
  assert.equal(despues.mapa.acciones.sala.flujo.pasos.length, 3);
  assert.deepEqual(
    despues.mapa.acciones.consulta,
    antes.mapa.acciones.consulta,
  );
  assert.equal(await readFile(vecino, "utf8"), original);
  await assert.rejects(
    s.entregar(await s.ampliar(), { acciones: { sala: lineal } }),
    /conservar/,
  );
  await s.cerrar();
  const padre = await proyecto(t);
  const copia = join(padre, "otro clon");
  git(padre, "clone", "--quiet", repo, copia);
  await copyFile(archivo, join(copia, "cine.filum"));
  const otro = await iniciar(t, join(copia, "cine.filum"));
  const nuevo = await otro.ampliar();
  assert.equal(nuevo.ficha_pendiente.flujo.inicio, "hay");
  await writeFile(join(copia, "sala.js"), "// cambio local");
  await assert.rejects(otro.entregar(nuevo, entrega), /copia de trabajo/);
  await otro.p
    .locator("#estadoMapa")
    .filter({ hasText: /No se incorporó/ })
    .waitFor();
  assert.ok(await otro.p.locator("#mapear").isEnabled());
});

test("C-094 · la actividad de un chat no sigue al usuario a otra pizarra", async (t) => {
  const repo = await proyecto(t);
  for (const id of ["uno", "dos"])
    await writeFile(
      join(repo, id + ".filum"),
      JSON.stringify({ id, formato: 2, pasos: [], conexiones: [] }),
    );
  await writeFile(join(repo, "sala.js"), "export const sala=1;");
  const s = await iniciar(t, join(repo, "uno.filum"));
  await s.pedir();
  await s.p.locator("#preparandoMapa").waitFor();
  await s.p.locator("#menuArchivos").click();
  await s.p.getByRole("button", { name: "dos.filum" }).click();
  await s.p.getByText("Pizarra MCP · dos.filum").waitFor();
  await s.p.waitForResponse((r) =>
    r.url().includes("mapa/estado?documento_id=dos"),
  );
  assert.ok(await s.p.locator("#preparandoMapa").isHidden());
  assert.equal(await s.p.locator("#estadoMapa").textContent(), "");
});

test("C-095 · un cambio en el código puede conservar o cambiar la salida de un flujo", async (t) => {
  const repo = await proyecto(t);
  const archivo = join(repo, "cine.filum");
  const js = join(repo, "sala.js");
  await writeFile(
    archivo,
    JSON.stringify({ id: "cine", formato: 2, pasos: [], conexiones: [] }),
  );
  await writeFile(
    js,
    "export function reservar(n){ return n>0?'Reserva':'Llena' }\n",
  );
  const s = await iniciar(t, archivo);
  const p = s.p;
  const estado = p.locator("#estadoMapa");
  const barra = p.locator("#cambiosMapa");
  const panel = p.locator("#detalleCambiosMapa");
  const revisar = async (salida) => {
    const lote = await s.pedir();
    assert.equal(lote.fase, "fuentes");
    const fichaSala = { ...acciones.sala };
    const actual = structuredClone(recorrido);
    actual.flujo.pasos[2].nombre = salida;
    if(lote.actualizacion) fichaSala.flujo=actual.flujo;
    await s.entregar(lote, {
      ...portada,
      acciones: { sala: fichaSala },
      raices: ["sala"],
      responsabilidades: [
        { ...portada.responsabilidades[0], acciones: ["sala"] },
      ],
    });
    const profundidad = await s.pedir();
    assert.equal(profundidad.fase, "profundidad");
    await s.entregar(profundidad, { acciones: { sala: actual } });
    await estado.filter({ hasText: /Mapa disponible/ }).waitFor();
  };
  await revisar("Avisar que está llena");
  await guardar(p);
  const q = await s.ctx();
  await s.call("mostrar_flujo", {
    documento_id: q.documento_id,
    version: q.version,
    accion_id: "sala",
    consulta: "Reservar",
    relaciones: ["no"],
  });
  await seleccionado(s.call, "llena");
  await writeFile(
    js,
    "export function reservar(n){return n>0 ? 'Reserva' : 'Llena'}\n",
  );
  await revisar("Avisar que está llena");
  await barra.filter({ hasText: /Cambió el código/ }).waitFor();
  const compararMcp=async estado=>{
    for(let i=0;i<30;i++){
      const dato=(await s.ctx()).comparacion_mapa;
      if(dato?.estado===estado) return dato;
      await pausa(80);
    }
    assert.fail("La comparación aún no llegó al MCP: "+estado);
  };
  async function elegirIdioma(valor) {
    await p.locator("#configuracion").click();
    await p.locator("#idioma").selectOption(valor);
    await p.waitForFunction(() => !document.querySelector("#idioma").disabled);
    await p.keyboard.press("Escape");
    for (let i=0; i<35; i++) {
      const contexto = await s.ctx();
      if (contexto.idioma === valor) return contexto;
      await pausa(80);
    }
    assert.fail("El idioma nuevo no llegó a MCP");
  }
  const simple=await compararMcp("codigo");
  assert.deepEqual(simple.rutas,["sala.js"]);
  assert.deepEqual(simple.acciones,[]);
  assert.equal((await s.ctx()).nivel.id, "sala");
  await barra.getByText("Ver cambios").click();
  await panel.getByText("sala.js", { exact: true }).waitFor();
  assert.equal(await panel.locator("section button").count(), 0);
  await p.keyboard.press("Escape");
  await barra.getByLabel("Ocultar comparación").click();
  await p.waitForResponse((r) => r.url().includes("/api/mapa/estado?"));
  assert.ok(await barra.isHidden());
  await writeFile(
    js,
    "export function reservar(n){return n>0 ? 'Reserva' : 'Espera'}\n",
  );
  await revisar("Ofrecer lista de espera");
  await barra.filter({ hasText: /Cambió un recorrido/ }).waitFor();
  assert.deepEqual((await compararMcp("recorrido")).acciones,["sala"]);
  const previa = await s.ctx();
  const actual = await elegirIdioma("en");
  assert.equal(actual.version, previa.version);
  assert.equal(actual.nivel.id, previa.nivel.id);
  assert.equal(actual.comparacion_mapa.resumen, "One flow changed");
  assert.deepEqual(actual.comparacion_mapa.acciones, ["sala"]);
  assert.match(await barra.innerText(), /One flow changed/);
  await barra.getByText("View changes").click();
  assert.match(await panel.innerText(), /Before · Avisar que está llena[\s\S]*Now · Ofrecer lista de espera/);
  await p.keyboard.press("Escape");
  assert.equal((await elegirIdioma("es")).comparacion_mapa.resumen, "Cambió un recorrido");
  await barra.getByText("Ver cambios").click();
  await panel
    .getByText(/Avisar que está llena[\s\S]*Ofrecer lista de espera/)
    .first()
    .waitFor();
  if (process.env.FILUM_CAPTURAS)
    await p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "cambios.png"),
    });
  await panel.getByRole("button", { name: "Reservar" }).click();
  await p
    .locator('[data-paso="llena"]')
    .filter({ hasText: "Ofrecer lista de espera" })
    .waitFor();
  await guardar(p);
  const bytes = await readFile(archivo);
  await p.locator("#mapear").click();
  await barra.filter({ hasText: /ya está al día/ }).waitFor();
  assert.deepEqual(await readFile(archivo), bytes);
});

test("C-098 · vincular una pizarra suelta no confunde el mapa de una copia homónima en Git", async (t) => {
  const repo = await proyecto(t);
  const fuera = join(repo, "..", "cine.filum");
  const dentro = join(repo, "cine.filum");
  const original = JSON.stringify({
    id: "cine",
    formato: 2,
    pasos: [],
    conexiones: [],
  });
  await Promise.all([
    writeFile(fuera, original),
    writeFile(dentro, original),
    writeFile(
      join(repo, "sala.js"),
      "export function reservar(n){ return n>0?'Reserva':'Llena' }\n",
    ),
  ]);
  git(repo, "add", "sala.js");
  git(repo, "-c", "commit.gpgSign=false", "commit", "-qm", "Sala");
  const exterior = await iniciar(t, fuera);
  const p = exterior.p;
  assert.equal((await exterior.ctx()).repositorio_disponible, false);
  await p.locator("#estadoMcp").click();
  const vinculo = p.locator("#conexionLocal .vincular-proyecto");
  await vinculo.locator("summary").click();
  await vinculo.getByLabel("Carpeta del proyecto").fill(repo);
  await vinculo.getByRole("button", { name: "Usar esta carpeta" }).click();
  await p
    .locator("#conexionLocal")
    .getByText(/Proyecto vinculado.*main/)
    .waitFor();
  await p
    .locator("#conexionLocal")
    .getByRole("button", { name: "Cerrar", exact: true })
    .click();
  assert.ok(await p.locator("#mapear").isVisible());
  assert.equal((await exterior.ctx()).rama_destino, "main");
  const inicios = [];
  await p.route("**/api/mapa/iniciar", async (r) => {
    const q = r.request().postDataJSON();
    inicios.push(q);
    // Sólo el cliente de prueba entregará los lotes, sin invocar otro modelo.
    await r.continue({ postData: JSON.stringify({ ...q, automatico: false }) });
  });
  const inicio = p.waitForResponse((r) =>
    r.url().endsWith("/api/mapa/iniciar"),
  );
  await p.locator("#mapear").click();
  assert.ok((await inicio).ok());
  assert.deepEqual(inicios, [
    { automatico: true, documento_id: "cine", rama: "main" },
  ]);
  const lote = await exterior.pedir();
  assert.equal(lote.archivo, "cine.filum");
  await exterior.entregar(lote, portada);
  for (let i = 0; i < 2; i++) {
    const f = await exterior.pedir();
    await exterior.entregar(f, { acciones: { [f.accion_pendiente]: lineal } });
  }
  await p
    .locator("#estadoMapa")
    .filter({ hasText: "Mapa disponible" })
    .waitFor();
  await guardar(p);
  const antes = JSON.parse(await readFile(fuera));
  assert.equal(antes.mapa.acciones.sala.profundidad.tipo, "lineal");
  assert.ok(!JSON.stringify(antes).includes(repo));
  const ampliar = await exterior.ampliar();
  const contenido = { acciones: { sala: recorrido } };
  git(repo, "switch", "-qc", "otra");
  await assert.rejects(exterior.entregar(ampliar, contenido), /rama/i);
  git(repo, "switch", "-q", "main");
  const v = await exterior.ctx();
  await exterior.entregar(ampliar, contenido);
  for (let i = 0; i < 70 && (await exterior.ctx()).version === v.version; i++)
    await pausa(70);
  await guardar(p);
  const despues = JSON.parse(await readFile(fuera));
  assert.equal(despues.mapa.acciones.sala.flujo.inicio, "hay");
  assert.deepEqual(
    despues.mapa.acciones.consulta,
    antes.mapa.acciones.consulta,
  );
  const interior = await iniciar(t, dentro);
  const distinto = await interior.pedir();
  assert.notEqual(distinto.documento_id, lote.documento_id);
  await assert.rejects(interior.entregar(ampliar, contenido));
  await interior.cerrar();
  assert.equal(await readFile(dentro, "utf8"), original);
  await exterior.cerrar();
  const nueva = await iniciar(t, fuera);
  assert.equal((await nueva.ctx()).repositorio_disponible, false);
  await assert.rejects(nueva.entregar(ampliar, contenido));
  assert.ok(await nueva.p.locator("#mapear").isHidden());
  assert.deepEqual(JSON.parse(await readFile(fuera)), despues);
  // Simular sólo el diálogo nativo de carpetas. La vista y el MCP siguen siendo reales.
  await nueva.p.evaluate((repo) => {
    window.filumEscritorio = { libre: false };
    let contar = 0;
    window.__TAURI__ = {
      core: {
        invoke: async (cmd) => {
          if (cmd !== "elegir_proyecto") throw new Error(cmd);
          return ++contar === 1 ? null : repo;
        },
      },
    };
  }, repo);
  await nueva.p.locator("#estadoMcp").click();
  const dialogo = nueva.p.locator("#conexionLocal");
  await dialogo.getByText("Vincular repositorio", { exact: true }).click();
  const elegir = dialogo.getByRole("button", { name: "Elegir carpeta…" });
  if (process.env.FILUM_CAPTURAS)
    await nueva.p.screenshot({
      path: join(process.env.FILUM_CAPTURAS, "vinculo-escritorio.png"),
    });
  await elegir.click();
  assert.equal((await nueva.ctx()).repositorio_disponible, false);
  await elegir.click();
  await dialogo.getByText(/Proyecto vinculado.*main/).waitFor();
  await dialogo.getByRole("button", { name: "Cerrar", exact: true }).click();
  assert.equal((await nueva.ampliar()).ficha_pendiente.flujo.inicio, "hay");
  await nueva.cerrar();
  // Al cambiar de carpeta y de clon la ampliación debe nacer del dibujo externo.
  const base = await proyecto(t);
  const clon = join(base, "copia");
  git(base, "clone", "-q", repo, clon);
  const portadaExterna = join(base, "..", "otra.filum");
  await copyFile(fuera, portadaExterna);
  await writeFile(join(clon, "otra.filum"), original);
  const copia = await iniciar(t, portadaExterna);
  const q = await copia.ctx();
  const vincular = await copia.p.request.post(
    new URL("/api/fuentes/vincular", copia.p.url()).href,
    { data: { sesion: q.sesion, carpeta: clon } },
  );
  assert.ok(vincular.ok());
  assert.equal((await copia.ampliar()).ficha_pendiente.flujo.inicio, "hay");
});

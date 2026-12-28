// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { laboratorio, boton, stdio } from "./canal-proyecto.mjs";
import { git } from "./ayudas.mjs";
import { guardar } from "./contratos-ayudas.mjs";

async function activar(p) {
  await p.locator("#estadoMcp").click();
  await boton(p, "Conectar mi agente").click();
  await p.getByLabel("Activación").selectOption("permanente");
  const plazo = p.getByLabel("Duración del acceso");
  assert.equal(await plazo.inputValue(), "minutos");
  assert.deepEqual(await plazo.locator("option").allTextContents(), ["30 minutos", "Hasta que lo desconecte"]);
  await boton(p, "Activar para este proyecto").click();
  await p.getByText("Consultar al cerrar", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
}
test(
  "C-113 · cerrar Filum mantiene sólo la versión guardada y permite retomar su revisión",
  { timeout: 30000 },
  async (t) => {
    const { repo, otro, archivo, env, abrirEn } = await laboratorio(t);
    const f = await abrirEn(),
      p = f.pagina;
    await activar(p);
    const x = await stdio(t, repo, env);
    const v = await x("contexto", { alcance: "cambio" });
    const cambio = "Explicar dónde quedó el pago";
    const id = "guardado";
    await x("proponer_contrato", {
      documento_id: v.documento_id,
      sesion: v.sesion,
      version: v.version,
      operacion: id,
      contenido: { cambio },
    });
    await p.getByRole("heading", { name: cambio }).waitFor();
    await guardar(p);
    const antes = await readFile(archivo, "utf8");
    const version = await x("contexto", { alcance: "orientacion" });
    await x("proponer", {
      documento_id: version.documento_id,
      version: version.version,
      resumen: "No guardado",
      eliminar: ["guardar"],
    });
    await p.locator("[data-paso=guardar]").waitFor({ state: "detached" });
    await f.cerrar();
    const y = await stdio(t, repo, env);
    const [q, q2] = await Promise.all([x("contexto"), y("contexto")]);
    assert.equal(q.estado, "guardado · sin pizarra abierta");
    assert.equal(q.version, q2.version);
    assert.equal(q.seleccion, null);
    assert.deepEqual(q.documento.pasos, JSON.parse(antes).pasos);
    assert.equal(
      q.documento.contratos[0].revisiones[0].contenido.cambio,
      cambio,
    );
    assert.equal(q.documento.contratos[0].revisiones[0].sello, undefined);
    const lectura = await y("revisar_contrato", {
      documento_id: q.documento_id,
      version: q.version,
      sesion: q.sesion,
      contrato_id: id,
      revision: 1,
    });
    assert.equal(lectura.aprobada, false);
    assert.match(lectura.texto, /dónde quedó el pago/);
    for (const op of [
      "iniciar_ejecucion",
      "entregar_parche",
      "proponer_contrato",
      "proponer",
    ]) {
      await assert.rejects(
        y(op, { documento_id: q.documento_id }),
        /abre|reabre/i,
      );
    }
    assert.equal(await readFile(archivo, "utf8"), antes);
    assert.equal(git(repo, "status", "--porcelain").trim(), "M pagos.filum");
    const vecino = await stdio(t, otro, env);
    await assert.rejects(vecino("contexto"));
    git(repo, "switch", "-qc", "otro");
    await assert.rejects(x("contexto"), /rama/i);
    git(repo, "switch", "-q", "main");
    const g = await abrirEn();
    const nuevo = await y("contexto");
    assert.notEqual(nuevo.sesion, q.sesion);
    assert.equal(nuevo.documento.contratos[0].id, id);
    await g.pagina.locator("#estadoMcp").click();
    await boton(g.pagina, "Detener al cerrar").click();
    await g.pagina.getByText("Automática", { exact: true }).waitFor();
    await g.cerrar();
    await assert.rejects(y("contexto"), /proyecto|pizarra/i);
  },
);
test("C-113 · detectar reemplazo sin transferir la consulta", async (t) => {
  const { repo, archivo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await activar(f.pagina);
  await f.cerrar();
  const x = await stdio(t, repo, env);
  const q = await x("contexto", { alcance: "orientacion" });
  assert.equal(q.documento_id, "pagos");
  await writeFile(
    archivo,
    JSON.stringify({ formato: 7, id: "otra", pasos: [], conexiones: [] }),
  );
  await assert.rejects(x("contexto"), /identidad|reemplaz|reabr/i);
});

test("C-113 · cerrar sólo la pestaña retira la selección aunque el servidor continúe", async (t) => {
  const { repo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  await activar(f.pagina);
  const x = await stdio(t, repo, env);
  assert.equal((await x("contexto")).seleccion, "guardar");
  const vecina = await f.pagina.context().newPage();
  await f.pagina.close();
  assert.equal(vecina.isClosed(), false);
  for (let i = 0; i < 30; i++) {
    const q = await x("contexto");
    if (q.modo === "permanente") {
      assert.equal(q.seleccion, null);
      assert.ok((await fetch(f.url + "/api/documentos")).ok);
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail("La selección quedó expuesta tras cerrar la pestaña");
});

test("El chat sigue el idioma de la pizarra y al cerrar mantiene sólo la consulta guardada", async t => {
  const { repo, archivo, env, abrirEn } = await laboratorio(t);
  const f = await abrirEn();
  const p = f.pagina;
  const datos = await readFile(archivo);
  await activar(p);
  await p.locator("#configuracion").click();
  await p.locator("#idioma").selectOption("en");
  await p.waitForFunction(() => document.documentElement.lang === "en");
  await p.keyboard.press("Escape");
  const chat = await stdio(t, repo, env);
  const evento = { carpeta:repo, conversacion:"chat-prueba", turno:"inicio" };
  const inicio = await chat("turno_filum", { ...evento, evento:"mensaje" });
  const texto = inicio.hookSpecificOutput.additionalContext;
  assert.match(texto, /MCP filum_proyecto/);
  assert.match(texto, /human approval/);
  assert.doesNotMatch(texto, /La pizarra|De A|pagos.filum/);
  const bloqueo = await chat("turno_filum", { ...evento, evento:"herramienta", herramienta:"apply_patch" });
  assert.equal(bloqueo.hookSpecificOutput.permissionDecision, "deny");
  assert.match(bloqueo.hookSpecificOutput.permissionDecisionReason,/This chat/);
  await f.cerrar();
  const nuevo = await stdio(t, repo, env);
  const guardado = await nuevo("contexto");
  assert.equal(guardado.idioma,"en");
  assert.match(guardado.siguiente,/Open/);
  assert.equal(guardado.seleccion,null);
  assert.equal(guardado.documento.pasos[0].regla, "De A");
  assert.equal((await nuevo("capacidades")).permiso,"explorar");
  await assert.rejects(nuevo("proponer",{}), /Open/);
  assert.deepEqual(await readFile(archivo), datos);
});

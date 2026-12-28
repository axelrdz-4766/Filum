// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { instalar, laboratorio, boton } from "./canal-proyecto.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { dosSalas } from "./salas-ayudas.mjs";

test("C-123 · conectar otra carpeta respeta las decisiones de confianza de Codex", async (t) => {
  const { otro, config, abrirEn } = await laboratorio(t);
  const fuera = '# Perfil de prueba\nmodel = "ejemplo"\n';
  await writeFile(config, fuera);
  const { pagina: a } = await abrirEn();
  await instalar(a);
  const seccion = await readFile(config, "utf8");
  // Codex Desktop escribe al final de las tablas, antes del comentario final.
  const propias = [
    "", '[hooks.state."mensaje de prueba"]', 'trusted_hash = "uno"', "",
    '[hooks.state."herramienta de prueba"]', 'trusted_hash = "dos"', "",
    '[projects."C:/Mi proyecto"]', 'trust_level = "trusted"', "",
  ].join("\n");
  const fin = "# Fin Filum proyecto v1";
  const perfil = seccion.replace(fin, propias + fin);
  assert.notEqual(perfil, seccion);
  await writeFile(config, perfil);
  const { pagina: b } = await abrirEn(otro);
  await instalar(b);
  assert.equal(await readFile(config, "utf8"), perfil);
  for (const p of [a, b]) {
    await p.locator("#estadoMcp").click();
    await boton(p, "Desconectar proyecto").click();
    await boton(p, "Conectar mi agente").waitFor();
    assert.equal(await readFile(config, "utf8"), p === a ? perfil : fuera + propias);
  }
});

test("C-123 · preguntar por el mismo rótulo identifica la acción abierta en cada sala", async (t) => {
  const repo = await proyecto(t);
  const { archivo, norte, sur } = await dosSalas(repo);
  const { pagina, url } = await abrir(t, archivo, "/", { reducedMotion: "reduce" });
  await pagina.getByText(/Pizarra MCP/).waitFor();
  const llamar = await cliente(url);
  const leer = async () => JSON.parse(await llamar("contexto", { alcance: "orientacion" }));
  const portada = await leer();
  assert.equal(portada.accion_nombre, null);
  for (const { accion } of [norte, sur]) {
    const { documento_id, version } = await leer();
    const publicada = pagina.waitForResponse((r) => {
      if (!r.url().endsWith("/api/sesion") || !r.ok()) return false;
      const vista = r.request().postDataJSON()?.vista;
      return vista?.nivel?.id === accion.id && vista.seleccion;
    });
    await llamar("mostrar_flujo", {
      documento_id, version, consulta: "¿Hay asientos?",
      accion_id: accion.id, paso_id: accion.flujo.inicio,
    });
    await publicada;
    await pagina.getByRole("navigation", { name: "Ruta del mapa" })
      .getByRole("button", { name: accion.nombre, exact: true }).waitFor();
    const seleccion = await leer();
    assert.equal(seleccion.archivo, "cine.filum");
    assert.equal(seleccion.nivel.id, accion.id);
    assert.equal(seleccion.accion_nombre, accion.nombre);
    assert.equal(seleccion.nombre, "¿Hay asientos?");
    assert.equal(JSON.parse(await llamar("contexto", {})).accion_nombre, accion.nombre);
  }
});

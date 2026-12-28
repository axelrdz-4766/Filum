// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Dos salas con los mismos rótulos. El segundo cliente no conoce los IDs de la
// primera sesión. No necesita un agente, una cuenta ni el historial de este repo.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { abrir, proyecto } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { seleccionado, guardar } from "./contratos-ayudas.mjs";
import { dosSalas } from "./salas-ayudas.mjs";

test("Relevo · buscar con homónimos, abrir la salida exacta y recuperar el criterio en otra carpeta", async (t) => {
  const repo = await proyecto(t);
  const { sur, norte, archivo, raices } = await dosSalas(repo);
  const s = await abrir(t, archivo, "/"),
    p = s.pagina;
  p.setDefaultTimeout(10000);
  await p.getByText("Pizarra MCP · cine.filum", { exact: true }).waitFor();
  const a = await cliente(s.url, undefined, { nombre: "Buscador" });
  const guia = await readFile(".agents/skills/filum-usar/SKILL.md","utf8");
  assert.equal(a.instrucciones,guia.split("\n---\n")[1].trim());
  assert.ok(!a.instrucciones.includes(norte.codigo));
  const original=await readFile(archivo);
  const ctx = JSON.parse(await a("contexto", { alcance: "orientacion" }));
  const q = {
    documento_id: ctx.documento_id,
    version: ctx.version,
    consulta: "Sin lugares",
    compacto: true,
  };
  const buscar = async (args) => JSON.parse(await a("buscar_en_mapa", args));
  const dos = await buscar(q);
  assert.deepEqual(
    new Set(dos.resultados.map((r) => r.accion_id)),
    new Set(raices),
  );
  const n = dos.resultados.find((r) => r.accion_nombre.endsWith("Norte"));
  const una = await buscar({ ...q, accion_id: n.accion_id });
  assert.ok(una.resultados.length);
  assert.ok(una.resultados.every((r) => r.accion_id === norte.accion.id));
  assert.ok(!JSON.stringify(una).includes(sur.codigo));
  await a("mostrar_flujo", {
    ...q,
    compacto: undefined,
    accion_id: n.accion_id,
    relaciones: [norte.negativa.id],
  });
  const r = await seleccionado(a, norte.negativa.hasta);
  assert.ok(r.origen.nombre.includes(norte.codigo));
  await p
    .locator(
      '[data-conexion="mapa:relacion:' + norte.negativa.id + '"].resaltado',
    )
    .waitFor();
  const visible=JSON.parse(await a("contexto",{alcance:"orientacion"}));
  assert.equal(visible.documento_id,ctx.documento_id);
  assert.equal(visible.sesion,ctx.sesion);
  assert.equal(visible.nivel.id,norte.accion.id);
  assert.deepEqual(visible.resaltado.relaciones,[norte.negativa.id]);
  assert.deepEqual(await readFile(archivo),original);
  const boton = (nombre) =>
    p.getByRole("button", { name: nombre, exact: true });
  await boton("Proponer cambio").click();
  await p
    .getByLabel("Qué cambia")
    .fill("Mostrar el aviso de aforo en la taquilla norte");
  await p.getByText("Detalles del acuerdo", { exact: true }).click();
  await p
    .getByLabel("Cómo lo comprobaremos")
    .fill("Con el cupo completo aparece el aviso de la sala");
  await p.locator(".vinculo-criterio summary").click();
  await p.getByLabel("Ubicación de K1").selectOption("0");
  await boton("Crear borrador").click();
  await p.locator(".punto-criterio").first().waitFor();
  await guardar(p);
  const bytes = await readFile(archivo);
  await s.cerrar();
  const carpeta = await proyecto(t);
  const otra = join(carpeta, "mapa.filum");
  await writeFile(otra, bytes);
  const nuevo = await abrir(t, otra, "/");
  await nuevo.pagina
    .getByText("Pizarra MCP · mapa.filum", { exact: true })
    .waitFor();
  const b = await cliente(nuevo.url, undefined, { nombre: "Lector" });
  const vista = JSON.parse(await b("contexto", { alcance: "orientacion" }));
  assert.notEqual(vista.sesion, ctx.sesion);
  await b("mostrar_flujo", {
    documento_id: vista.documento_id,
    version: vista.version,
    consulta: norte.codigo,
    accion_id: norte.accion.id,
    paso_id: norte.negativa.hasta,
  });
  const ficha = await seleccionado(b, norte.negativa.hasta);
  const [revision] = ficha.contratos[0].revisiones;
  assert.equal(revision.sello, undefined);
  assert.deepEqual(revision.contenido.ubicaciones.K1, {
    nivel: "interior:" + norte.accion.id,
    elemento: norte.negativa.hasta,
  });
  assert.deepEqual(await readFile(otra), bytes);
});

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, proyecto, git } from "./ayudas.mjs";
import { cliente } from "./cliente-mcp.mjs";
import { paso, seleccionado, identidad } from "./contratos-ayudas.mjs";

async function sala(t) {
  const repo = await proyecto(t);
  const archivo = join(repo, "taquilla.filum");
  await writeFile(
    archivo,
    JSON.stringify({
      id: "cine",
      formato: 7,
      pasos: [
        { ...paso, fuente: "sala.js" },
        { ...paso, id: "otro", x: 450 },
      ],
      conexiones: [],
    }),
  );
  const ruta = join(repo, "sala.js");
  await writeFile(ruta, "module.exports = 'Error'\n");
  const { pagina: p, url } = await abrir(t, archivo, "/");
  p.setDefaultTimeout(8000);
  // initialize fija el idioma de la guía. Antes de compartir la vista rige el idioma del sistema.
  await p.getByText(/Pizarra MCP/).waitFor();
  const call = await cliente(url);
  const rpc = async (n, q) => JSON.parse(await call(n, q));
  const guiar = async (args) =>
    (await rpc("contexto", { alcance: "cambio", ...args })).guia_chat;
  const elegir = async (id) => {
    await p.locator("[data-paso=" + id + "]").click();
    return seleccionado(call, id);
  };
  const boton = (name) => p.getByRole("button", { name, exact: true });
  return { p, boton, url, call, rpc, guiar, elegir, repo, ruta };
}
const peticion = "Si no hay asientos, avisa que la sala está llena";
test("C-103 · la entrada de MCP distingue leer, preparar y esperar desde el primer turno", async (t) => {
  const { call, guiar, elegir, url, p } = await sala(t);
  const inicio = Array.from(call.instrucciones).slice(0, 512).join("");
  for (const clave of [
    "contexto",
    "proponer_contrato",
    "retomar",
    "Computer Use",
    "aprobación",
    "MCP",
  ])
    assert.ok(inicio.includes(clave), clave);
  assert.equal((await guiar({ peticion })).paso, "seleccionar");
  const otro = await cliente(url, null, { autorizar: false });
  const cap = JSON.parse(await otro("capacidades"));
  assert.ok(
    (
      await p.request.post(url + "/api/conexion/clientes", {
        data: { id: cap.id, permiso: "explorar" },
      })
    ).ok(),
  );
  await elegir("guardar");
  const vista = JSON.parse(
    await otro("contexto", { alcance: "cambio", peticion }),
  );
  assert.equal(vista.guia_chat.paso, "pedir_acceso");
  assert.equal(vista.guia_chat.argumentos, undefined);
  await assert.rejects(call("contexto", { peticion }), /cambio/);
});
test("C-103 · repara esto, revisión, dale y entrega sobre el paso exacto", async (t) => {
  const { rpc, call, guiar, elegir, boton, ruta, repo, p } = await sala(t);
  const ctx = await elegir("guardar"),
    datos = await guiar({ peticion });
  assert.equal(datos.paso, "preparar_borrador");
  assert.equal(datos.elemento, "guardar");
  const args = datos.argumentos;
  assert.equal(args.contenido.cambio, peticion);
  assert.deepEqual(args.contenido.criterios, []);
  assert.equal(args.contenido.impacto[0].ruta, "sala.js");
  assert.equal((await seleccionado(call, "guardar")).contratos.length, 0);
  args.contenido.impacto[0].uso = "modificar";
  args.contenido.conservar = "Conservar el nombre";
  args.contenido.criterios = ["Muestra Sala llena"];
  const { retomar } = await rpc("proponer_contrato", args);
  assert.ok(retomar.huella);
  await boton("Revisar para aprobar").click();
  await boton("Aprobar r1").waitFor();
  assert.equal((await guiar({ retomar })).paso, "esperar_aprobacion");
  await assert.rejects(
    call("iniciar_ejecucion", {
      ...identidad(ctx),
      contrato_id: retomar.contrato_id,
      revision: 1,
      rama: "main",
    }),
    /revisión vigente/,
  );
  await boton("Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const q = await guiar({ retomar });
  assert.equal(q.paso, "consultar_ejecucion");
  assert.equal(q.argumentos.rama, "main");
  assert.equal((await rpc("consultar_ejecucion", q.argumentos)).intento, null);
  await elegir("otro");
  assert.equal((await guiar({ retomar })).paso, "revisar_referencia");
  await assert.rejects(call("iniciar_ejecucion", q.argumentos), /referencia/);
  await elegir("guardar");
  assert.equal(
    (await guiar({ retomar: { ...retomar, huella: "otra" } })).paso,
    "revisar_referencia",
  );
  assert.equal(await readFile(ruta, "utf8"), "module.exports = 'Error'\n");
  const inicio = await rpc("iniciar_ejecucion", q.argumentos);
  const repetido = await rpc("iniciar_ejecucion", q.argumentos);
  assert.equal(inicio.intento.id, repetido.intento.id);
  assert.equal(
    inicio.encargo.guia,
    await readFile(".agents/skills/filum-ejecutar/references/intento.md", "utf8"),
  );
  const parche = {
    ...q.argumentos,
    intento: inicio.intento.id,
    cambios: [{ ruta: "sala.js", antes: "'Error'", despues: "'Sala llena'" }],
  };
  const r = await rpc("entregar_parche", parche);
  assert.ok(r.primer_envio);
  assert.equal(await readFile(ruta, "utf8"), "module.exports = 'Sala llena'\n");
  assert.equal(
    (await rpc("consultar_ejecucion", q.argumentos)).intento.id,
    inicio.intento.id,
  );
  assert.equal(git(repo, "diff", "--cached", "--name-only"), "");
});
test("C-103 · el mismo número de borrador editado o una rama distinta invalidan el dale", async (t) => {
  const { guiar, elegir, call, rpc, repo, p, boton } = await sala(t);
  await elegir("guardar");
  const q = (await guiar({ peticion })).argumentos;
  q.contenido.criterios = ["Avisa"];
  const { retomar } = await rpc("proponer_contrato", q);
  await boton("Revisar para aprobar").waitFor();
  const ctx = await seleccionado(call, "guardar");
  const actual = await rpc("proponer_contrato", {
    ...identidad(ctx),
    operacion: "cambiado",
    contrato_id: retomar.contrato_id,
    contenido: {
      cambio: "Corregir el mensaje",
      criterios: ["Indica que no hay lugares"],
    },
  });
  await p.getByRole("heading", { name: "Corregir el mensaje" }).waitFor();
  assert.equal(actual.revision, retomar.revision);
  assert.equal((await guiar({ retomar })).paso, "revisar_referencia");
  git(repo, "switch", "-qc", "nueva");
  await assert.rejects(guiar({ retomar: actual.retomar }), /main.*nueva/);
});

test("C-103 · una referencia manual modificada después de leer no se acredita como si fuera la inicial", async (t) => {
  const { guiar, elegir, call, ruta } = await sala(t);
  await elegir("guardar");
  const q = (await guiar({ peticion })).argumentos;
  await writeFile(ruta, "module.exports = 'Distinto'\\n");
  await assert.rejects(call("proponer_contrato", q), /Cambió la fuente/);
  assert.equal((await seleccionado(call, "guardar")).contratos.length, 0);
});

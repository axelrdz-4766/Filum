// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Ejemplo autocontenido. El cliente de prueba presenta una petición y un parche fijos por MCP.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { abrir, git, proyecto } from "../../../tests/ayudas.mjs";
import {
  guardar,
  identidad,
  seleccionado,
} from "../../../tests/contratos-ayudas.mjs";
import { cliente } from "../../../tests/cliente-mcp.mjs";

const dibujo = {
  formato: 7,
  id: "taquilla",
  pasos: [
    {
      id: "pedir",
      tipo: "accion",
      x: 305,
      y: 95,
      nombre: "Pedir una entrada",
      regla: "La persona elige una película.",
    },
    {
      id: "lugares",
      tipo: "decision",
      x: 284,
      y: 266,
      nombre: "¿Quedan lugares?",
      regla: "Consultar las butacas disponibles antes de confirmar.",
    },
    {
      id: "reservar",
      tipo: "resultado",
      x: 90,
      y: 522,
      nombre: "Reservar la entrada",
      regla: "Con al menos una butaca libre, se confirma la reserva.",
    },
    {
      id: "llena",
      tipo: "resultado",
      x: 515,
      y: 522,
      nombre: "Avisar si se llena",
      regla:
        "Sin butacas libres, la persona necesita saber que no puede reservar.",
      fuente: "taquilla.cjs",
    },
  ],
  conexiones: [
    { id: "solicita", desde: "pedir", hasta: "lugares", etiqueta: "" },
    { id: "disponible", desde: "lugares", hasta: "reservar", etiqueta: "Sí" },
    { id: "agotado", desde: "lugares", hasta: "llena", etiqueta: "No" },
  ],
};
const programa = `module.exports = function reservar(lugares) {
  if (lugares > 0) return "Entrada reservada";
  return "Entrada reservada";
};
`;
const ensayo = (n, mensaje) => `const test = require("node:test");
const assert = require("node:assert/strict");
const reservar = require("./taquilla.cjs");
test("${mensaje}", () => assert.equal(reservar(${n}), "${mensaje}"));
`;
const pruebas = {
  "sin-lugares.cjs": ensayo(0, "Sala llena"),
  "ultimo-lugar.cjs": ensayo(1, "Entrada reservada"),
};
const prueba = (f) => ["node", "--test", "--test-reporter=tap", f];
const acuerdo = {
  cambio: "Avisar cuando la sala esté llena",
  motivo: "Nadie debería llegar al cine con una reserva que no existe.",
  conservar: "Con un lugar libre, la entrada se puede reservar.",
  fase: "Taquilla",
  etapa: "Reservar una entrada",
  criterios: [
    "Sin lugares, la persona lee «Sala llena».",
    "Con el último lugar libre, lee «Entrada reservada».",
  ],
  impacto: [
    {
      ruta: "taquilla.cjs",
      uso: "modificar",
      razon: "Decide la respuesta según las butacas libres.",
    },
  ],
};

export async function abrirTaquilla(t, repo) {
  const s = await abrir(t, join(repo, "taquilla.filum"), "/");
  const p = s.pagina,
    call = await cliente(s.url);
  p.setDefaultTimeout(14000);
  await p.locator("[data-paso=llena]").click();
  const ctx = await seleccionado(call, "llena");
  return { ...s, p, call, ctx };
}

export async function crearTaquilla(t, padre) {
  for (const variable of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
  ]) {
    if (process.env[variable]) throw Error("Abre la prueba sin " + variable);
  }
  const repo = await proyecto(t);
  for (const [ruta, texto] of Object.entries({
    "taquilla.filum": JSON.stringify(dibujo),
    "taquilla.cjs": programa,
    ...pruebas,
  }))
    await writeFile(join(repo, ruta), texto);
  git(repo, "add", "taquilla.cjs", ...Object.keys(pruebas));
  git(repo, "commit", "-qm", "Abrir la taquilla");
  const { p, call, ctx, url, cerrar } = await abrirTaquilla(t, repo);
  await call("proponer_contrato", {
    ...identidad(ctx),
    operacion: "sala-llena",
    contenido: acuerdo,
  });
  const boton = (name) => p.getByRole("button", { name, exact: true });
  await boton("Revisar para aprobar").click();
  await boton("Aprobar r1").click();
  await p.getByText("Aprobado · por implementar · r1").waitFor();
  const sesion = { sesion: ctx.sesion, documento_id: dibujo.id };
  const q = { ...sesion, contrato_id: "sala-llena", revision: 1, rama: "main" };
  async function enviar(accion, data) {
    const r = await p.request.post(url + "/api/ejecuciones/" + accion, {
      data,
    });
    assert.equal(r.status(), 200, await r.text());
  }
  await enviar("procedimientos", {
    ...q,
    procedimientos: {
      K1: prueba("sin-lugares.cjs"),
      K2: prueba("ultimo-lugar.cjs"),
    },
  });
  // Una cita a mano todavía no tiene huella. Confirmar únicamente el programa de este ejemplo.
  const actual = await readFile(join(repo, "taquilla.cjs"), "utf8");
  assert.equal(actual, programa);
  const sha = (texto) => createHash("sha256").update(texto).digest("hex");
  const fuentes_revisadas = sha(
    JSON.stringify([["taquilla.cjs", sha(actual)]]),
  );
  const { intento } = JSON.parse(
    await call("iniciar_ejecucion", { ...q, fuentes_revisadas }),
  );
  const cambios = [
    {
      ruta: "taquilla.cjs",
      antes: '  return "Entrada reservada";',
      despues: '  return "Sala llena";',
    },
  ];
  await call("entregar_parche", { ...q, intento: intento.id, cambios });
  const { recibo } = JSON.parse(await call("consultar_ejecucion", q));
  assert.deepEqual(
    recibo.criterios.map((k) => k.estado),
    ["pasó", "pasó"],
  );
  await boton("Revisar entrega").waitFor();
  await guardar(p);
  await enviar("exportar", { ...sesion, intento: intento.id });
  await cerrar();

  // Conservar sólo el pequeño repo de ejemplo, su dibujo y los archivos de evidencia exportados.
  const copia = await mkdtemp(join(padre, "Cine-Filum-"));
  git(repo, "clone", "-q", "--no-local", "--", repo, copia);
  git(copia, "remote", "remove", "origin");
  for (const nombre of ["taquilla.cjs", "taquilla.filum"])
    await copyFile(join(repo, nombre), join(copia, nombre));
  await cp(join(repo, ".filum"), join(copia, ".filum"), { recursive: true });
  return copia;
}

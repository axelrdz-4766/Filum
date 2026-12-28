// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { calificar, resumen, serie } from "../metodo/evaluacion/sistemas/medir.mjs";

const carpeta = fileURLToPath(new URL("../metodo/evaluacion/sistemas/", import.meta.url));
const matriz = (ms = 80) =>
  serie({}).map(({ id, r, clave, brazo }) => ({
    id,
    r,
    clave,
    brazo,
    ms: brazo === "A" ? 100 : ms,
    ok: true,
    valores: [],
    inventada: false,
    inconcluso: false,
  }));

test("Límites del piloto, empates, inconclusos, pérdidas críticas y parejas duplicadas", () => {
  assert.equal(resumen(matriz()).ampliar, true);
  assert.equal(resumen(matriz(81)).ampliar, false);
  const filas = matriz(101);
  filas.find((f) => f.brazo === "A" && f.clave === "A1").ok = false;
  assert.equal(resumen(filas).ampliar, false);
  filas.find((f) => f.brazo === "A" && f.clave === "B1").ok = false;
  assert.equal(resumen(filas).ampliar, true);
  filas[7].inconcluso = true;
  assert.equal(resumen(filas).ampliar, false);
  const critico = matriz(50);
  Object.assign(critico[1], { ok: false, inventada: true });
  critico[3].ok = false;
  assert.equal(resumen(critico).diferencia, 0);
  assert.equal(resumen(critico).criticas, 1);
  assert.equal(resumen(critico).ampliar, false);
  const sinMuestra = matriz(50);
  for (const f of sinMuestra.slice(10)) f.ok = false;
  assert.equal(resumen(sinMuestra).clases.ambos, 5);
  assert.equal(resumen(sinMuestra).ampliar, false);
  assert.throws(() => resumen([...filas.slice(0, -1), filas[0]]), /24 observaciones/);
});

test("La primera entrega conserva su resultado aunque lo corrija un mensaje posterior", () => {
  const t = { esperado: { valor: 1 }, citas: ["q.mjs:1", "q.mjs:2"] };
  const fuente = new Map([["q.mjs", ["a", "b"]]]);
  const respuesta = JSON.stringify({
    valor: 1,
    condicion: { ruta: "q.mjs", linea: 1, codigo: "a" },
    receptor: { ruta: "q.mjs", linea: 2, codigo: "b" },
  });
  const lectura = { n: "leer", out: "q.mjs:1 a\nq.mjs:2 b" };
  const fin = { respuesta, codigo: 0, llamadas: 14, ms: 120000 };
  const evaluar = (f = fin, traza = [lectura], b = "A") => calificar(t, b, f, traza, fuente);
  assert.ok(evaluar().ok);
  assert.ok(!evaluar({ ...fin, llamadas: 15 }).ok);
  assert.ok(!evaluar({ ...fin, ms: 120001 }).ok);
  assert.ok(!evaluar(fin, [lectura], "B").ok);
  assert.ok(
    !evaluar(fin, [
      lectura,
      { tipo: "respuesta", texto: '{"valor":0}', ms: 40 },
      { tipo: "respuesta", texto: respuesta, ms: 80 },
    ]).ok,
  );
  assert.ok(evaluar(fin, [lectura, { tipo: "error_proxy" }]).inconcluso);
});

test("El paquete aislado recalifica las 24 sesiones y detecta cambios de código, cita y respuesta", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "filum-relectura-"));
  t.after(() => rm(tmp, { force: true, recursive: true }));
  await cp(carpeta, tmp, { recursive: true });
  const repetir = () =>
    spawnSync(process.execPath, ["reproducir.mjs"], { cwd: tmp, encoding: "utf8", timeout: 15000 });
  const base = repetir();
  assert.equal(base.status, 0, base.stderr);
  assert.match(base.stdout, /40 controles negativos detectados/);
  assert.match(base.stdout, /¿Supera el umbral previo\? No/);
  const alterar = async (archivo, cambiar, patron) => {
    const ruta = join(tmp, archivo);
    const original = await readFile(ruta);
    const dato = JSON.parse(original);
    cambiar(dato);
    await writeFile(ruta, JSON.stringify(dato));
    const fallo = repetir();
    assert.equal(fallo.status, 1);
    assert.match(fallo.stderr, patron);
    await writeFile(ruta, original);
  };
  await alterar(
    "aplicacion.json",
    (v) => {
      v["mesa.mjs"] += "\n";
    },
    /Cambió la fuente/,
  );
  await alterar(
    "preguntas.json",
    (v) => {
      v.A1.citas[0] = "datos.mjs:16";
    },
    /Se modificaron las preguntas/,
  );
  await alterar(
    "lecturas.json",
    (v) => {
      v[1].contenido.condicion.linea = 1;
    },
    /Cambió la respuesta/,
  );
  await alterar(
    "consultas.json",
    (v) => {
      for (const r of Object.values(v)) r.total++;
    },
    /buscar_en_mapa/,
  );
  await alterar(
    "resultado.json",
    (v) => {
      v.ampliar = true;
    },
    /ampliar/,
  );
});

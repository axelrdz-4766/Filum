// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Auditoría sin modelo, sin credenciales y sin red.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { leer, serie, calificar, fuentes, resumen } from "./medir.mjs";

const archivo = (f) => fileURLToPath(new URL(f, import.meta.url));
const digest = (b) => createHash("sha256").update(b).digest("hex");
const origen = leer(archivo("aplicacion.json"));
const casos = leer(archivo("preguntas.json"));
const series = leer(archivo("lecturas.json"));
const esperado = leer(archivo("resultado.json"));
const previas = leer(archivo("previas.json"));
const consultas = leer(archivo("consultas.json"));
assert.equal(Object.keys(origen).length, 5);
assert.equal(Object.keys(casos).length, 6);
assert.equal(
  digest(readFileSync(archivo("preguntas.json"))),
  previas["preguntas.json"],
  "Se modificaron las preguntas",
);
const tmp = mkdtempSync(join(tmpdir(), "filum-pedidos-"));

function solicitud(t, conMapa) {
  return (
    "En este repositorio tienes una consola de pedidos. " +
    t.pregunta +
    "\nLa entrada para mesa.mjs es " +
    JSON.stringify(t.entrada) +
    ".\n" +
    (conMapa ? "Empieza consultando el mapa de Filum con contexto y buscar_en_mapa. " : "") +
    'Consulta las fuentes con archivos, buscar o leer. No ejecutes nada. Antes de responder verifica las dos líneas en el repositorio. Tienes 14 llamadas y 120 segundos. Devuelve solo un objeto JSON con estas claves y los valores exactos del último evento: resultado, bandeja, estado, unidades, destino, rotulo, condicion, receptor y explicacion. Usa números para las cantidades y null si corresponde. Tanto condicion como receptor tienen el formato {"ruta":"archivo.mjs","linea":1,"codigo":"línea literal completa sin número"}. En condicion identifica la guardia o condición que decide el resultado del evento final, o la que activa un reintento en ese evento si lo hay. En receptor cita la línea que elige la bandeja final del evento. En explicacion describe la consecuencia para la persona en una frase.'
  );
}

// Las cajas y las citas de cada búsqueda se recuperan de la respuesta histórica.
// El contexto inicial contiene identificadores privados. Solo guardamos su huella.
function reconstruir(l, archivos) {
  const numerar = (ruta, filas) => filas.map((fila, i) => ruta + ":" + (i + 1) + " " + fila);
  let out;
  switch (l.n) {
    case "archivos":
      out = [...archivos.keys()].join("\n");
      break;
    case "leer":
      out = archivos.has(l.ruta)
        ? numerar(l.ruta, archivos.get(l.ruta)).join("\n")
        : "Sin ese archivo.";
      break;
    case "buscar":
      out = [...archivos]
        .flatMap(([ruta, filas]) =>
          numerar(ruta, filas).filter((_, i) =>
            filas[i].toLowerCase().includes(l.texto.toLowerCase()),
          ),
        )
        .join("\n");
      break;
    case "buscar_en_mapa": {
      const respuesta = consultas[l.huella];
      assert.ok(respuesta, "Falta una búsqueda registrada");
      out = JSON.stringify(respuesta);
      break;
    }
    case "contexto":
      assert.match(l.huella, /^[0-9a-f]{64}$/);
      return { n: l.n, out: "" };
    default:
      assert.fail("Herramienta no acreditada");
  }
  assert.equal(digest(out), l.huella, l.n);
  return { n: l.n, out };
}
try {
  for (const [nombre, codigo] of Object.entries(origen)) {
    assert.match(nombre, /^[a-z]+\.mjs$/);
    assert.equal(digest(codigo), previas[nombre], "Cambió la fuente " + nombre);
    writeFileSync(join(tmp, nombre), codigo, { flag: "wx" });
  }
  const archivos = fuentes(tmp);
  for (const [clave, prueba] of Object.entries(casos)) {
    const lineas = execFileSync(process.execPath, ["mesa.mjs", JSON.stringify(prueba.entrada)], {
      cwd: tmp,
      encoding: "utf8",
      timeout: 5000,
    });
    const resultados = lineas
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(resultados, prueba.reales, clave + " · eventos");
    const salida = resultados.at(-1);
    for (const [k, v] of Object.entries(prueba.esperado))
      assert.deepEqual(salida[k], v, clave + " " + k);
    for (const [i, cita] of prueba.citas.entries()) {
      const [ruta, n] = cita.split(":");
      assert.equal(archivos.get(ruta)[+n - 1].trim(), prueba.fuentes[i]);
    }
  }
  console.log("6 casos contrastados por la entrada del programa");
  const orden = serie(casos);
  assert.deepEqual(
    series.map((s) => s.id),
    orden.map((s) => s.id),
  );
  let controles = 0;
  const sensibles = [];
  const filas = orden.map(({ tarea, brazo, r, id, clave }, i) => {
    const a = series[i];
    assert.equal(digest(solicitud(tarea, brazo === "B")), a.prompt, id);
    assert.equal(
      digest(JSON.stringify(a.contenido, null, 2)),
      a.respuesta,
      "Cambió la respuesta " + id,
    );
    assert.ok(Number.isFinite(a.ms) && a.ms > 0 && a.ms <= 120000, id + " · tiempo");
    const traza = a.lecturas.map((l) => reconstruir(l, archivos));
    const delMapa = traza.filter((l) => ["contexto", "buscar_en_mapa"].includes(l.n));
    if (brazo === "A") assert.equal(delMapa.length, 0);
    else
      assert.deepEqual(
        traza.slice(0, 2).map((x) => x.n),
        ["contexto", "buscar_en_mapa"],
        id + " · acceso inicial",
      );
    const fin = {
      codigo: 0,
      ms: a.ms,
      llamadas: traza.length,
      respuesta: JSON.stringify(a.contenido),
      uso: {
        input_tokens: a.uso.entrada,
        cached_input_tokens: a.uso.cache,
        output_tokens: a.uso.salida,
      },
    };
    const v = calificar(tarea, brazo, fin, traza, archivos);
    // El enunciado de A1 también admite la condición que activa el reintento.
    // Recalificar por separado sin cambiar el criterio ni el resultado originales.
    const alternativa =
      clave === "A1"
        ? calificar(
            { ...tarea, citas: ["datos.mjs:16", tarea.citas[1]] },
            brazo,
            fin,
            traza,
            archivos,
          )
        : v;
    sensibles.push({ id, r, clave, brazo, ...(alternativa.ok ? alternativa : v) });
    if (v.ok) {
      controles += 2;
      const trampa = structuredClone(a.contenido);
      trampa.receptor.ruta = "inventada.mjs";
      const erronea = calificar(
        tarea,
        brazo,
        { ...fin, respuesta: JSON.stringify(trampa) },
        traza,
        archivos,
      );
      assert.ok(erronea.inventada && !erronea.ok);
      assert.ok(
        !calificar(
          tarea,
          brazo,
          fin,
          traza.filter((l) => !["leer", "buscar"].includes(l.n)),
          archivos,
        ).ok,
      );
    }
    console.log(id, v.ok ? "acierto" : "revisar", v.valores.concat(v.problemas).join(", "));
    return { id, r, clave, brazo, ...v };
  });
  const actual = resumen(filas);
  assert.deepEqual(actual, esperado);
  const sensibilidad = resumen(sensibles);
  assert.equal(sensibilidad.clases.ambos, 12);
  assert.equal(sensibilidad.ampliar, false);
  assert.equal(controles, 40);
  console.log(controles, "controles negativos detectados");
  console.table(actual.brazos);
  console.log("Pares", actual.clases, "Pérdidas críticas", actual.criticas);
  console.log("¿Supera el umbral previo?", actual.ampliar ? "Sí" : "No");
  console.log(
    "Sensibilidad al aceptar la condición de reintento de A1",
    sensibilidad.clases,
    "Medianas en ms",
    sensibilidad.duraciones,
  );
  console.log("¿Cambia la decisión?", actual.ampliar === sensibilidad.ampliar ? "No" : "Sí");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

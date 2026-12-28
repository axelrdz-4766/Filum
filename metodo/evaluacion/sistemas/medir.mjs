// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
// Calificador independiente de sesiones con repositorios numerados.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
export const leer = (r) => JSON.parse(readFileSync(r, "utf8"));
export const fuentes = (dir) =>
  new Map(
    readdirSync(dir)
      .filter((f) => f.endsWith(".mjs"))
      .map((f) => [f, readFileSync(join(dir, f), "utf8").trimEnd().split("\n")]),
  );
export function serie(tareas) {
  const orden = ["A1", "B1", "C1", "A2", "B2", "C2"];
  return [1, 2].flatMap((r) =>
    (r === 1 ? orden : [...orden].reverse()).flatMap((clave, i) => {
      const brazos = i % 2 === 0 ? ["A", "B"] : ["B", "A"];
      return brazos.map((brazo) => ({
        id: "r" + r + "-" + clave + "-" + brazo,
        clave,
        r,
        brazo,
        tarea: tareas[clave],
      }));
    }),
  );
}
export function calificar(t, brazo, fin, traza, archivos) {
  const problemas = [],
    valores = [],
    usadas = [];
  const lecturas = new Set();
  const declaraciones = traza.filter((v) => v.tipo === "respuesta");
  // La CLI puede emitir un aviso antes del primer JSON.
  const primera = declaraciones.find((v) => {
    try {
      const j = JSON.parse(v.texto);
      return typeof j === "object" && j !== null;
    } catch {
      return false;
    }
  });
  const cadena = primera?.texto ?? fin.respuesta;
  const uso = fin.uso;
  const limite = fin.alLimite || fin.fuera || fin.llamadas > 14 || (primera?.ms ?? fin.ms) > 120000;
  const infra =
    traza.some((v) => v.tipo === "error_proxy") ||
    (!limite && !cadena && (fin.codigo !== 0 || fin.error));
  let a;
  try {
    a = JSON.parse(cadena);
  } catch {}
  if (!a || typeof a !== "object" || Array.isArray(a)) problemas.push("formato");
  if (limite) problemas.push("presupuesto");
  for (const { n, out } of traza) {
    if (n === "leer" || n === "buscar") for (const l of out.split("\n")) lecturas.add(l);
    if (n && out !== undefined && !out.startsWith("Consulta rechazada:")) usadas.push(n);
  }
  if (brazo === "B" && !["contexto", "buscar_en_mapa"].every((k) => usadas.includes(k)))
    problemas.push("no consultó el mapa");
  for (const [k, valor] of Object.entries(t.esperado)) if (a?.[k] !== valor) valores.push(k);
  let inventada = false;
  for (const [i, k] of ["condicion", "receptor"].entries()) {
    const c = a?.[k],
      s = archivos.get(c?.ruta)?.[c?.linea - 1];
    const ubicacion = c?.ruta + ":" + c?.linea;
    if (!c || !Number.isInteger(c.linea) || ubicacion !== t.citas[i])
      problemas.push(k + " ubicación");
    if (s === undefined || !c || c.codigo?.trim?.() !== s.trim()) problemas.push(k + " texto");
    if (
      c &&
      (s === undefined || !archivos.get(c.ruta)?.some((l) => l.trim() === c.codigo?.trim?.()))
    )
      inventada = true;
    if (!lecturas.has(ubicacion + " " + s)) problemas.push(k + " lectura");
  }
  const ok = !infra && !problemas.length && !valores.length;
  return {
    ok,
    inconcluso: !!infra,
    valores,
    problemas,
    inventada,
    ms: primera?.ms ?? fin.ms,
    llamadas: fin.llamadas,
    herramientas: usadas,
    entrada: uso?.input_tokens,
    cache: uso?.cached_input_tokens,
    salida: uso?.output_tokens,
  };
}
export function mediana(valores) {
  const v = [...valores].sort((a, b) => a - b);
  return v.length ? (v[Math.floor(v.length / 2)] + v[Math.floor((v.length - 1) / 2)]) / 2 : null;
}
export function resumen(filas) {
  const n = (a, p) => a.filter(p).length;
  const pares = [];
  const esperadas = new Set(serie({}).map((f) => f.id));
  if (
    filas.length !== 24 ||
    filas.some((f) => f.id !== "r" + f.r + "-" + f.clave + "-" + f.brazo || !esperadas.delete(f.id))
  )
    throw Error("Se necesitan las 24 observaciones.");
  for (const a of filas.filter((r) => r.brazo === "A")) {
    const b = filas.find((r) => r.brazo === "B" && r.r === a.r && r.clave === a.clave);
    const clase =
      a.inconcluso || b.inconcluso
        ? "inconcluso"
        : a.ok
          ? b.ok
            ? "ambos"
            : "A"
          : b.ok
            ? "B"
            : "ninguno";
    pares.push({
      id: a.id.slice(0, -2),
      a: a.ms,
      b: b.ms,
      clase,
      critica: clase === "A" && (b.inventada || b.valores.length > 0),
    });
  }
  if (pares.length !== 12) throw Error("Se necesitan doce pares.");
  const aciertos = pares.filter((p) => p.clase === "ambos");
  const clases = Object.fromEntries(
    ["A", "B", "ambos", "ninguno", "inconcluso"].map((c) => [c, n(pares, (p) => p.clase === c)]),
  );
  const criticas = n(pares, (p) => p.critica);
  const duraciones = ["a", "b"].map((k) => mediana(aciertos.map((p) => p[k])));
  const mejora = aciertos.length ? 1 - duraciones[1] / duraciones[0] : null;
  const diferencia = clases.B - clases.A;
  const ampliar =
    !clases.inconcluso &&
    !criticas &&
    (diferencia >= 2 ||
      (diferencia >= 0 && aciertos.length >= 6 && duraciones[1] * 5 <= duraciones[0] * 4));
  const brazos = {};
  for (const letra of ["A", "B"]) {
    const grupo = filas.filter((x) => x.brazo === letra);
    const sumar = (k) =>
      grupo.every((x) => typeof x[k] === "number") ? grupo.reduce((acc, f) => acc + f[k], 0) : null;
    brazos[letra] = {
      aciertos: n(grupo, (f) => f.ok),
      ms: sumar("ms"),
      mediana: mediana(grupo.map((x) => x.ms)),
      llamadas: sumar("llamadas"),
      entrada: sumar("entrada"),
      cache: sumar("cache"),
      salida: sumar("salida"),
    };
  }
  return { ampliar, criticas, clases, diferencia, duraciones, mejora, brazos, pares };
}

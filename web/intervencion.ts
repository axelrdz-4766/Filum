import { t } from "./idioma.ts";
import type { Conexion, Documento, Grafo, Paso, Propuesta } from "./beta";

type Elemento = Paso | Conexion;
export type Intervencion = Propuesta & { editados: Record<string, string[]> };
const elementos = (g: Grafo) => [...g.pasos, ...g.conexiones];
export const indice = (g: Grafo) => new Map(elementos(g).map((e) => [e.id, e]));
export function iguales(a?: Elemento, b?: Elemento) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((k) => Reflect.get(a, k) === Reflect.get(b, k)))
  );
}

// Una marca persiste incluso si la persona vuelve a escribir el valor de Codex.
export function anotarEdicion(d: Documento) {
  const u = d.ultima;
  if (!u) return;
  const actuales = indice(d);
  const antes = indice(u.base);
  for (const e of elementos(u.resultado)) {
    if (iguales(e, antes.get(e.id))) continue;
    const actual = actuales.get(e.id);
    const distintos = actual
      ? Object.keys(e).filter(
          (k) => Reflect.get(e, k) !== Reflect.get(actual, k),
        )
      : ["*"];
    if (!distintos.length) continue;
    const previos = Object.hasOwn(u.editados, e.id) ? u.editados[e.id] : [];
    Object.defineProperty(u.editados, e.id, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: [...new Set([...previos, ...distintos])],
    });
  }
}

export function revertir(d: Documento, interiores: string[] = []): string[] {
  const u = d.ultima;
  if (!u) return [];
  const antes = indice(u.base),
    despues = indice(u.resultado);
  const { editados } = u;
  const protegidos = new Set<string>();
  const nombre = (e: Elemento) =>
    "nombre" in e ? e.nombre : e.etiqueta || t("Conexión", "Connection");
  function invertir<T extends Elemento>(
    actuales: T[],
    originales: T[],
    mantener: Set<string>,
  ): T[] {
    const resultado: T[] = [];
    for (const actual of actuales) {
      const a = antes.get(actual.id),
        b = despues.get(actual.id);
      if (!b || iguales(a, b)) {
        resultado.push(actual);
        continue;
      }
      const tocados = Object.hasOwn(editados, actual.id)
        ? editados[actual.id]
        : [];
      if (!a) {
        if (tocados.length || !iguales(actual, b) || mantener.has(actual.id)) {
          resultado.push(actual);
          protegidos.add(nombre(actual));
        }
        continue;
      }
      const copia = { ...actual };
      for (const k of Object.keys(a)) {
        if (Reflect.get(a, k) === Reflect.get(b, k)) continue;
        if (
          tocados.includes(k) ||
          tocados.includes("*") ||
          Reflect.get(actual, k) !== Reflect.get(b, k)
        )
          protegidos.add(nombre(actual));
        else Reflect.set(copia, k, Reflect.get(a, k));
      }
      resultado.push(copia);
    }
    // Restituye las capas eliminadas junto a sus vecinas originales.
    const ocupados = indice(d);
    const presentes = new Set(resultado.map((e) => e.id));
    const insertar = new Map<string, T[]>();
    let pendientes: T[] = [];
    for (const original of originales) {
      if (!despues.has(original.id) && !ocupados.has(original.id))
        pendientes.push(original);
      else if (pendientes.length && presentes.has(original.id)) {
        insertar.set(original.id, pendientes);
        pendientes = [];
      }
    }
    return resultado
      .flatMap((e) => [...(insertar.get(e.id) ?? []), e])
      .concat(pendientes);
  }
  const conexiones = invertir(d.conexiones, u.base.conexiones, new Set());
  const mantener = new Set([...interiores, ...conexiones.flatMap((c) => [c.desde, c.hasta])]);
  const pasos = invertir(d.pasos, u.base.pasos, mantener);
  const ids = new Set(pasos.map((p) => p.id));
  const validas = (c: Conexion) => ids.has(c.desde) && ids.has(c.hasta);
  d.conexiones = conexiones.flatMap((c) => {
    if (validas(c)) return [c];
    protegidos.add(nombre(c));
    const actual = d.conexiones.find((v) => v.id === c.id);
    return actual && validas(actual) ? [actual] : [];
  });
  d.pasos = pasos;
  delete d.ultima;
  return [...protegidos];
}

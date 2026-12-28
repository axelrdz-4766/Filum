import { t } from "./idioma";
import type { Documento, Grafo, Conexion, Paso } from "./beta";
import { indice, iguales } from "./intervencion";

export type Diseno = NonNullable<Documento["disenos"]>[string];
type Figura = Paso | Conexion;
export type Conflicto = {
  id: string;
  campo: string;
  anterior: string;
  actual: string;
  propuesta: string;
};
export type Capa = "actual" | "propuesta" | "comparar";
export function cambios(a: Grafo, b: Grafo) {
  const antes = indice(a),
    despues = indice(b);
  const claves = new Set([...antes.keys(), ...despues.keys()]);
  const salida = new Map<string, "añadido" | "retirado" | "editado">();
  for (const id of claves) {
    const x = antes.get(id),
      y = despues.get(id);
    if (!iguales(x, y))
      salida.set(id, !x ? "añadido" : !y ? "retirado" : "editado");
  }
  return salida;
}

// Un extremo sin cambios acompaña a la flecha en las dos vistas, nunca se interpreta como alta.
export function recortar(a: Grafo, b: Grafo) {
  const ids = new Set(cambios(a, b).keys());
  for (const g of [a, b])
    for (const c of g.conexiones)
      if (ids.has(c.id)) {
        ids.add(c.desde);
        ids.add(c.hasta);
      }
  const parte = (g: Grafo) =>
    structuredClone({
      pasos: g.pasos.filter((p) => ids.has(p.id)),
      conexiones: g.conexiones.filter((c) => ids.has(c.id)),
    });
  return { antes: parte(a), despues: parte(b) };
}

const titulo = (f?: Figura) =>
  f ? ("nombre" in f ? f.nombre : f.etiqueta || t("Conexión", "Connection")) : t("Ausente", "Missing");
export function combinar(
  actual: Grafo,
  diseno: Diseno,
  resolver?: "actual" | "propuesta",
) {
  const original = indice(diseno.antes),
    propuesto = indice(diseno.despues);
  const resultado = indice(structuredClone(actual));
  const conflictos: Conflicto[] = [];
  const ignorar = resolver === "actual";
  for (const id of cambios(diseno.antes, diseno.despues).keys()) {
    const a = original.get(id),
      b = propuesto.get(id),
      hoy = resultado.get(id);
    if (iguales(hoy, b)) continue;
    if (
      !a ||
      !b ||
      !hoy ||
      "nombre" in a !== "nombre" in hoy ||
      "nombre" in a !== "nombre" in b
    ) {
      if (!iguales(a, hoy)) {
        conflictos.push({
          id,
          campo: "elemento",
          anterior: titulo(a),
          actual: titulo(hoy),
          propuesta: titulo(b),
        });
        if (ignorar) continue;
      }
      if (b) resultado.set(id, structuredClone(b));
      else resultado.delete(id);
      continue;
    }
    for (const campo of Object.keys(b)) {
      const previo = Reflect.get(a, campo),
        cambio = Reflect.get(b, campo),
        vigente = Reflect.get(hoy, campo);
      if (previo === cambio || vigente === cambio) continue;
      if (vigente !== previo) {
        conflictos.push({
          id,
          campo,
          anterior: String(previo),
          actual: String(vigente),
          propuesta: String(cambio),
        });
        if (ignorar) continue;
      }
      Reflect.set(hoy, campo, cambio);
    }
  }
  for (const e of resultado.values()) {
    if ("nombre" in e) continue;
    for (const id of [e.desde, e.hasta]) {
      const extremo = resultado.get(id);
      if (extremo && "nombre" in extremo) continue;
      const respaldo = ignorar ? indice(actual).get(id) : propuesto.get(id);
      conflictos.push({
        id: e.id,
        campo: "extremo",
        anterior: titulo(original.get(id)),
        actual: titulo(indice(actual).get(id)),
        propuesta: titulo(propuesto.get(id)),
      });
      if (respaldo && "nombre" in respaldo)
        resultado.set(id, structuredClone(respaldo));
      else resultado.delete(e.id);
    }
  }
  const figuras = [...resultado.values()];
  const grafo: Grafo = {
    pasos: figuras.filter((e): e is Paso => "nombre" in e),
    conexiones: figuras.filter((e): e is Conexion => "desde" in e),
  };
  return { grafo, conflictos };
}

export function guardarDiseno(
  doc: Documento,
  id: string,
  base: Grafo,
  vista: Documento,
) {
  if (!doc.mapa) return;
  const diferencia = recortar(base, vista);
  if (
    !diferencia.antes.pasos.length &&
    !diferencia.despues.pasos.length &&
    !vista.ultima
  ) {
    if (doc.disenos) delete doc.disenos[id];
    return;
  }
  let ultima = vista.ultima;
  if (ultima) {
    const delta = recortar(ultima.base, ultima.resultado);
    ultima = { ...ultima, base: delta.antes, resultado: delta.despues };
  }
  if (doc.formato < 7) doc.formato = 7;
  doc.disenos = {
    ...doc.disenos,
    [id]: { version: doc.mapa.version, ...diferencia, ultima },
  };
}

export function compararGrafos(hoy: Grafo, propuesta: Grafo): Grafo {
  const posteriores = indice(propuesta);
  return {
    pasos: [
      ...propuesta.pasos,
      ...hoy.pasos.filter((p) => !posteriores.has(p.id)),
    ],
    conexiones: [
      ...propuesta.conexiones,
      ...hoy.conexiones.filter((c) => !posteriores.has(c.id)),
    ],
  };
}

export function intencion(a: Grafo, b: Grafo) {
  const antes = indice(a),
    despues = indice(b);
  const describir = (g: Map<string, Figura>, e?: Figura) => {
    if (!e) return "";
    if ("nombre" in e) return e.nombre + (e.regla ? " · " + e.regla : "");
    return [titulo(g.get(e.desde)), e.etiqueta, titulo(g.get(e.hasta))]
      .filter(Boolean)
      .join(" → ");
  };
  return [...cambios(a, b)]
    .flatMap(([id, tipo]) => {
      const original = describir(antes, antes.get(id)),
        futuro = describir(despues, despues.get(id));
      if (original === futuro) return [];
      return [
        tipo === "añadido"
          ? t("Añadir ", "Add ") + futuro
          : tipo === "retirado"
            ? t("Retirar ", "Remove ") + original
            : t("Cambiar «", "Change “") + original + t("» por «", "” to “") + futuro + t("»","”"),
      ];
    })
    .join("\n");
}

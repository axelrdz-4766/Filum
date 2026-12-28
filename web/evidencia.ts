// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t } from "./idioma";
import type { Documento } from "./beta";
import type { Origen, Ubicacion } from "./contratos";
import type { Recibo } from "./recibos";

export type Marca = "fallo" | "revisar";

export function marcasDePrueba(
  doc: Documento,
  nivel: string,
  vista: Documento,
) {
  const marcas = new Map<string, Marca>();
  if (!doc.ejecuciones?.length) return marcas;
  const recientes = new Map<string, Recibo>();
  for (const r of doc.ejecuciones) {
    const previo = recientes.get(r.sello);
    if (
      !previo ||
      (r.captura?.cuando_ms ?? 0) > (previo.captura?.cuando_ms ?? 0)
    )
      recientes.set(r.sello, r);
  }
  const salidas = new Map(vista.conexiones.map((c) => [c.id, c]));
  const pasos = new Set(vista.pasos.map((p) => p.id));
  for (const acuerdo of doc.contratos ?? []) {
    const revision = [...acuerdo.revisiones].reverse().find((x) => x.sello);
    const r = revision?.sello ? recientes.get(revision.sello) : undefined;
    if (!r?.traza || !revision) continue;
    for (const k of r.criterios) {
      const u = r.traza.ubicaciones[k.id];
      if (!u || u.nivel !== nivel || k.estado !== "falló") continue;
      const id = u.salida ?? u.elemento;
      const o = origenDe(revision.origenes, u);
      if (!o) continue;
      const enlace = salidas.get(id);
      // Si la flecha cambió de destino, el recibo conserva su significado
      // histórico y no se debe colorear la rama que la reemplazó.
      if (u.salida || o.tipo === "conexion") {
        if (
          !enlace ||
          !o.salidas.some(
            (s) => s.conexion === id && s.destino_id === enlace.hasta,
          ) ||
          (o.tipo === "paso" && enlace.desde !== u.elemento)
        )
          continue;
      } else if (!pasos.has(id)) continue;
      marcas.set(id, "fallo");
      // Sólo vecinos inmediatos que realmente reciben esa salida. Una vuelta
      // no debe propagar la alerta a la decisión y a sus otras alternativas.
      const siguientes = enlace
        ? [enlace.hasta]
        : vista.conexiones.filter((c) => c.desde === id).map((c) => c.hasta);
      for (const p of siguientes)
        if (pasos.has(p) && !marcas.has(p)) marcas.set(p, "revisar");
    }
  }
  return marcas;
}
export function origenDe(origenes: Origen[], u?: Ubicacion) {
  return u
    ? origenes.find((o) => o.nivel === u.nivel && o.elemento === u.elemento)
    : origenes[0];
}

export function destinoDe(o: Origen, u?: Ubicacion): Origen {
  if (!u?.salida) return o;
  const salida = o.salidas.find((s) => s.conexion === u.salida);
  return salida
    ? {
        ...o,
        tipo: "conexion",
        elemento: salida.conexion,
        nombre: salida.etiqueta,
        salidas: [salida],
      }
    : o;
}
export const tonoDeMarca = (marca?: Marca) =>
  marca === "fallo" ? "#bc3149" : marca === "revisar" ? "#995508" : undefined;
export const nombreDeMarca = (marca?: Marca) =>
  marca === "fallo"
    ? t("Falló la comprobación", "Check failed")
    : marca === "revisar"
      ? t("Revisar dependencia", "Review dependency")
      : undefined;

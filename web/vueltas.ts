// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma.ts";
import type { Conexion } from "./beta";

// Sólo interesa el nivel abierto. Una vuelta es un camino de regreso al mismo
// ID. Nunca deducimos que un programa vaya a seguirlo o que no pueda terminar.
export function analizarVuelta(actual: string, enlaces: Conexion[]) {
  const entran = new Map<string, Conexion[]>(),
    salen = new Map<string, Conexion[]>();
  function poner(indice: Map<string, Conexion[]>, id: string, c: Conexion) {
    const anteriores = indice.get(id);
    if (anteriores) anteriores.push(c);
    else indice.set(id, [c]);
  }
  for (const c of enlaces) {
    poner(entran, c.hasta, c);
    poner(salen, c.desde, c);
  }
  const opciones = salen.get(actual);
  if (!opciones || !entran.has(actual)) return;

  const hayEleccion = opciones.length > 1;

  // Recorremos las flechas al revés una vez. El primer encuentro da el
  // regreso más corto. Si en medio hay otra elección, sólo es una posibilidad.
  const regresos = new Map<string, { seguro: boolean; via?: Conexion }>();
  regresos.set(actual, { seguro: true });
  for (const [hasta, ruta] of regresos) {
    for (const c of entran.get(hasta) ?? []) {
      if (regresos.has(c.desde)) continue;
      regresos.set(c.desde, { seguro: ruta.seguro && salen.get(c.desde)?.length === 1, via: c });
    }
  }
  if (!opciones.some((c) => regresos.has(c.hasta))) return;

  // También puede haber una salida en otra decisión del mismo ciclo.
  const zona = new Set([actual]);
  function tieneSalida() {
    for (const id of zona) {
      for (const c of salen.get(id) ?? []) {
        if (!regresos.has(c.hasta)) return true;
        zona.add(c.hasta);
      }
    }
    return false;
  }
  function rotulo(destino: string) {
    if (!hayEleccion) return;
    const regreso = regresos.get(destino);
    return !regreso ? tr("Sale del ciclo","Leaves the loop") : regreso.seguro ? tr("Vuelve aquí","Returns here") : tr("Puede volver","May return");
  }
  function anticipo(destino?: string) {
    if (!destino || !hayEleccion || !regresos.get(destino)?.seguro) return;
    const vuelta = new Map<string, number>();
    let c = regresos.get(destino)?.via;
    while (c) {
      // Un nivel largo se sigue paso a paso. Evitar una vuelta visual incompleta.
      if (vuelta.size === 8) return;
      vuelta.set(c.id, vuelta.size);
      c = regresos.get(c.hasta)?.via;
    }
    return vuelta;
  }
  return { cerrada: !tieneSalida(), rotulo, anticipo };
}
export type Vuelta = ReturnType<typeof analizarVuelta>;

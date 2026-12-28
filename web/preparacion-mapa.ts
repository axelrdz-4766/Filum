// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import type { Documento } from "./beta";

let revisando: { documento: Documento; accion: string } | undefined;
const oyentes = new Set<() => void>();

export function escucharLectura(fn: () => void) {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

export function lecturaEnCurso(documento: Documento, accion?: string) {
  if (!accion && !revisando) return;
  if (revisando?.documento === documento && revisando.accion === accion) return;
  revisando = accion ? { documento, accion } : undefined;
  for (const fn of oyentes) fn();
}

export function leyendoAccion(documento: Documento | null, accion?: string) {
  return (
    !!accion &&
    revisando?.documento === documento &&
    revisando.accion === accion
  );
}

// Un formulario puede cerrarse y abrirse en otro paso mientras llega la primera respuesta.
// Cada solicitud libera únicamente su propia reserva.
const pendientes = new WeakMap<Documento, Set<{ accion: string }>>();

export function reservarLectura(documento: Documento | null, accion?: string) {
  if (!documento || !accion) return;
  const reserva = { accion };
  const activas = pendientes.get(documento) ?? new Set();
  activas.add(reserva);
  pendientes.set(documento, activas);
  return () => {
    activas.delete(reserva);
    if (!activas.size) pendientes.delete(documento);
  };
}

export function esperandoBorrador(
  d: Documento,
  mismaFicha: (id: string) => boolean,
) {
  const activas = pendientes.get(d);
  return (
    !!activas?.size &&
    Array.from(activas).every(({ accion }) => mismaFicha(accion))
  );
}

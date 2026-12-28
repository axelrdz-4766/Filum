// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import type { Documento } from "./beta";
import type { Recibo } from "./recibos";
import { t } from "./idioma";

function diseno(d: Documento) {
  return JSON.stringify([d.pasos,d.conexiones,d.niveles,d.subflujos,d.mapa,d.disenos,d.pendiente,d.ultima]);
}

// Una escritura reconoce solo lo que salió en esa solicitud, aunque entretanto
// haya llegado un recibo o la persona haya editado el dibujo.
export function foto(d: Documento) {
  return {
    diseno: diseno(d),
    acuerdos: new Set(d.contratos?.flatMap(c => c.revisiones.map(r => r.sello))),
    resultados: new Map(d.ejecuciones?.map(r => [r.intento, r.aceptacion_humana ?? "pendiente"])),
  };
}

const disco = new WeakMap<Documento, ReturnType<typeof foto>>();
const actual = new WeakMap<Documento, string>();

export function confirmarFoto(d: Documento, guardada: ReturnType<typeof foto>) {
  disco.set(d, guardada);
  actual.delete(d);
}
export function invalidarDiseno(d: Documento) {
  actual.delete(d);
}

export function estadoDiseno(d: Documento) {
  if (!actual.has(d)) actual.set(d, diseno(d));
  return actual.get(d) === disco.get(d)?.diseno
    ? t("Diseño guardado", "Design saved")
    : t("Diseño pendiente de guardar", "Design not saved yet");
}
export function estadoAcuerdo(d: Documento, sello: string) {
  return disco.get(d)?.acuerdos.has(sello)
    ? t("Acuerdo guardado", "Agreement saved")
    : t("Acuerdo pendiente de guardar", "Agreement not saved yet");
}
export function resultadoPendiente(d: Documento, r: Recibo) {
  return disco.get(d)?.resultados.get(r.intento) !== (r.aceptacion_humana ?? "pendiente");
}
export function estadoResultado(d: Documento, r: Recibo) {
  return resultadoPendiente(d, r)
    ? t("Resultado pendiente de guardar", "Result not saved yet")
    : t("Resultado guardado", "Result saved");
}

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import mensajes from "../src/idioma/motor.json" with { type: "json" };
import { idioma } from "./idioma.ts";

// Sólo para avisos del motor. Los criterios, los nombres, las rutas y la
// salida de los procesos se muestran literalmente. Un recibo no se reescribe.
const catalogo: Readonly<Record<string, string>> = mensajes;
const campo = /\{[a-z_]*(?::\?)?\}/;
const plantillas = Object.entries(catalogo)
  .filter(([es]) => campo.test(es))
  .map(([es, en]) => ({ original: es.split(campo), traducido: en.split(campo) }))
  .sort((a, b) => b.original.join("").length - a.original.join("").length);

export function avisoMotor(texto: string, estado?: string): string {
  if (idioma() === "es" || !texto || estado === "decision_pendiente") return texto;
  if (Object.hasOwn(catalogo, texto)) return catalogo[texto];
  for (const { original, traducido } of plantillas) {
    const fin = original.length - 1;
    if (original[0].length + original[fin].length > texto.length) continue;
    if (!texto.startsWith(original[0]) || !texto.endsWith(original[fin])) continue;
    let resto = texto.slice(original[0].length, texto.length - original[fin].length);
    let salida = traducido[0];
    let i = 1;
    for (; i < fin; i++) {
      const corte = resto.indexOf(original[i]);
      if (corte < 0) break;
      salida += resto.slice(0, corte) + traducido[i];
      resto = resto.slice(corte + original[i].length);
    }
    if (i === fin) return salida + resto + traducido[fin];
  }
  return texto;
}

// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import assert from "node:assert/strict";
import { test } from "node:test";
import { analizarVuelta } from "../web/vueltas.ts";

// Oráculo independiente. Cierre transitivo sobre una matriz pequeña en lugar
// de la búsqueda inversa que utiliza el pizarrón. Incluye las autoconexiones.
test("Todas las vueltas de tres pasos y los recorridos de cuatro pasos sin autoconexión", (t) => {
  t.mock.getter(Object.getPrototypeOf(navigator), "language", () => "es-MX");
  let casos = 0;
  for (const n of [3, 4]) {
    const pasos = Array.from({ length: n }, (_, i) => String(i));
    const posibles = pasos.flatMap((desde) =>
      pasos
        .filter((hasta) => n === 3 || desde !== hasta)
        .map((hasta) => ({ id: desde + hasta, desde, hasta, etiqueta: "" })),
    );
    for (let bits = 0; bits < 1 << posibles.length; bits++) {
      const enlaces = posibles.filter((_, i) => bits & (1 << i));
      const opciones = pasos.map((a) => enlaces.filter((c) => c.desde === a));
      const llega = pasos.map((a) => pasos.map((b) => opciones[a].some((c) => c.hasta === b)));
      for (const k of pasos)
        for (const i of pasos) for (const j of pasos) llega[i][j] ||= llega[i][k] && llega[k][j];
      for (const id of pasos) {
        casos++;
        const dato = analizarVuelta(id, enlaces);
        const contexto = () => JSON.stringify({ id, enlaces });
        if (Boolean(dato) !== llega[id][id]) assert.fail(contexto());
        if (!dato) continue;
        const abierta = pasos.some((p) => llega[id][p] && !llega[p][id]);
        if (dato.cerrada === abierta) assert.fail(contexto());
        for (const c of opciones[id]) {
          let siguiente = c.hasta;
          const cadena = [];
          while (siguiente !== id && opciones[siguiente].length === 1 && cadena.length < n) {
            cadena.push(opciones[siguiente][0].id);
            siguiente = opciones[siguiente][0].hasta;
          }
          const eleccion = opciones[id].length > 1;
          const esperado = !eleccion
            ? undefined
            : siguiente === id
              ? "Vuelve aquí"
              : llega[c.hasta][id]
                ? "Puede volver"
                : "Sale del ciclo";
          if (dato.rotulo(c.hasta) !== esperado) assert.fail(contexto());
          const trazo = dato.anticipo(c.hasta);
          if (esperado === "Vuelve aquí") assert.deepEqual([...trazo.keys()], cadena);
          else assert.equal(trazo, undefined);
        }
      }
    }
  }
  assert.equal(casos, 3 * 512 + 4 * 4096);
  t.diagnostic(casos + " combinaciones de grafo y punto de partida.");
});

test("El regreso largo conserva la indicación sin animar una fracción engañosa", (t) => {
  let idioma = "es";
  t.mock.getter(Object.getPrototypeOf(navigator), "language", () => idioma);
  const enlaces = Array.from({ length: 10000 }, (_, n) => ({
    id: "c" + n,
    desde: String(n),
    hasta: String((n + 1) % 10000),
  }));
  enlaces.push({ id: "fin", desde: "0", hasta: "salir" });
  const ciclo = analizarVuelta("0", enlaces);
  assert.equal(ciclo.rotulo("1"), "Vuelve aquí");
  assert.equal(ciclo.anticipo("1"), undefined);
  assert.equal(ciclo.rotulo("salir"), "Sale del ciclo");
  idioma = "en-GB";
  assert.equal(ciclo.rotulo("1"), "Returns here");
  assert.equal(ciclo.rotulo("salir"), "Leaves the loop");
});

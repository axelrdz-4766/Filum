import test from "node:test";
import assert from "node:assert/strict";
import { anotarEdicion, revertir } from "../web/intervencion.ts";

const paso = (id) => ({
  id,
  tipo: "accion",
  nombre: id,
  regla: "",
  motivo: "",
  fuente: "",
  borrador: "",
  x: 0,
  y: 0,
});
const flecha = (id, desde, hasta) => ({ id, desde, hasta, etiqueta: id });
const grafo = (pasos, conexiones = []) => ({ pasos, conexiones });
function aplicado(base, resultado) {
  return {
    formato: 2,
    id: "prueba",
    ...structuredClone(resultado),
    ultima: { id: "cambio", resumen: "Prueba", base, resultado, editados: {} },
  };
}
const a = paso("A"),
  b = paso("B"),
  c = paso("C"),
  ab = flecha("ab", "A", "B");
test("Retira caja y flecha, respeta movimiento de otra caja", () => {
  const d = aplicado(grafo([a]), grafo([a, b], [ab]));
  d.pasos[0].x = 27;
  anotarEdicion(d);
  assert.deepEqual(revertir(d), []);
  assert.deepEqual(d.pasos, [{ ...a, x: 27 }]);
  assert.deepEqual(d.conexiones, []);
});
test("Deshace campos independientes incluso si la persona reescribe el nombre original de Codex", () => {
  const nuevo = { ...a, nombre: "Propuesto", regla: "Temporal" };
  const d = aplicado(grafo([a]), grafo([nuevo]));
  d.pasos[0].nombre = "Mío";
  anotarEdicion(d);
  d.pasos[0].nombre = "Propuesto";
  anotarEdicion(d);
  assert.deepEqual(revertir(d), ["Propuesto"]);
  assert.deepEqual(d.pasos, [{ ...a, nombre: "Propuesto" }]);
});
test("Conserva la caja reutilizada por una flecha humana", () => {
  const d = aplicado(grafo([a, c]), grafo([a, c, b], [ab]));
  const mia = flecha("mia", "C", "B");
  d.conexiones.push(mia);
  anotarEdicion(d);
  revertir(d);
  assert.deepEqual(d.pasos, [a, c, b]);
  assert.deepEqual(d.conexiones, [mia]);
});
test("Repone un paso eliminado, solo con destinos que siguen disponibles", () => {
  const ac = flecha("ac", "A", "C");
  const d = aplicado(grafo([a, b, c], [ab, ac]), grafo([b, c]));
  d.pasos.shift();
  anotarEdicion(d);
  assert.deepEqual(revertir(d), ["ab"]);
  assert.deepEqual(d.pasos, [a, c]);
  assert.deepEqual(d.conexiones, [ac]);
});

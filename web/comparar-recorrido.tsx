// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma";
import React, { useRef } from "react";
import type { Conexion, Grafo } from "./beta";
import type { Visita } from "./recorrido-mapa";

export type Referencia = { ruta: Visita[]; firma: string };

// Una rama se puede retirar o renombrar mientras llega un cambio por MCP.
// Mover figuras, editar notas o agregar una rama ajena no invalida la comparación.
export function firmaDeRuta(d: Grafo, secuencias: Conexion[], ruta: Visita[]) {
  const pasos = new Map(d.pasos.map((p) => [p.id, p]));
  const flechas = new Map(secuencias.map((c) => [c.id, c]));
  return JSON.stringify(
    ruta.map((v) => {
      const p = pasos.get(v.id);
      const c = v.mediante && flechas.get(v.mediante);
      return [p?.id, p?.tipo, p?.nombre, p?.regla, c && [c.id, c.desde, c.hasta, c.etiqueta]];
    }),
  );
}

// Es el índice de la visita, no el ID del nodo. La misma pregunta puede repetirse.
function desvio(actual: Visita[], anterior: Visita[]) {
  const i = actual.findIndex(
    (v, i) => v.id !== anterior[i]?.id || v.mediante !== anterior[i]?.mediante,
  );
  return i < 0 ? actual.length - 1 : i - 1;
}

export function compartirRuta(actual: Visita[], anterior?: Visita[]) {
  if (!actual.length) return;
  const limite = 12;
  const desde = anterior ? desvio(actual, anterior) : -1;
  // Sólo se comparte si caben la decisión y su consecuencia, sin inventar saltos.
  const referencia =
    anterior &&
    desde >= 0 &&
    desde + 1 < anterior.length &&
    desde >= actual.length - limite &&
    desde >= anterior.length - limite
      ? { desde: desde + 1, visitas: anterior.slice(desde) }
      : undefined;
  return { total: actual.length, visitas: actual.slice(-limite), referencia };
}

export function destacarRutas(anterior: Visita[], actual: Visita[]) {
  const antes = new Set(anterior.flatMap((v) => (v.mediante ? [v.mediante] : [])));
  const ahora = new Set(actual.flatMap((v) => (v.mediante ? [v.mediante] : [])));
  const color = new Map<string, "referencia" | "elegida">();
  for (const id of antes) if (!ahora.has(id)) color.set(id, "referencia");
  for (const id of ahora) if (!antes.has(id)) color.set(id, "elegida");
  // Tras una vuelta se puede tomar la salida inicial. Marca dónde se separaron
  // aunque esa misma flecha también aparezca más tarde en el segundo camino.
  const k = desvio(actual, anterior) + 1;
  const original = anterior[k]?.mediante,
    nueva = actual[k]?.mediante;
  if (original && nueva && original !== nueva) {
    color.set(original, "referencia");
    color.set(nueva, "elegida");
  }
  return color;
}

export function Contraste({
  actual,
  anterior,
  salidas,
  fin,
  pasos,
  reglas,
  flechas,
  cambiar,
}: {
  actual: Visita[];
  anterior?: Visita[];
  salidas: Conexion[];
  fin: boolean;
  pasos: Map<string, string>;
  reglas: Map<string, string>;
  flechas: Map<string, string>;
  cambiar: (ruta: Visita[], comparar?: Visita[]) => void;
}) {
  const elegir = useRef<HTMLSelectElement>(null);
  const cuenta = new Map<string, number>();
  for (const c of salidas) cuenta.set(c.desde, (cuenta.get(c.desde) ?? 0) + 1);
  const decisiones = actual.flatMap((v, i) =>
    i + 1 < actual.length && (cuenta.get(v.id) ?? 0) > 1 ? [i] : [],
  );
  if (!anterior && (!fin || !decisiones.length)) return null;
  const i = anterior ? desvio(actual, anterior) : -1;
  const salida = (v: Visita) => flechas.get(v.mediante ?? "") || pasos.get(v.id);
  const previa = anterior?.[i + 1];
  const hoy = actual[i + 1];
  const diferencia = actual.length - (anterior?.length ?? 0);
  const n = Math.abs(diferencia);
  const antes = anterior?.at(-1);
  const ahora = actual.at(-1)!;
  const mismo = antes?.id === ahora.id;
  const explicar = (v: Visita, final?: Visita) => {
    const nombre = pasos.get(v.id);
    const etiqueta = flechas.get(v.mediante ?? "");
    const destino = final && !mismo ? pasos.get(final.id) : nombre;
    const regla =
      fin &&
      !mismo &&
      antes &&
      pasos.get(antes.id) === pasos.get(ahora.id) &&
      final &&
      reglas.get(final.id);
    return (
      <>
        {etiqueta ? <>{etiqueta} → </> : null}
        {destino}
        {regla && <small>{regla}</small>}
      </>
    );
  };
  return (
    <>
      {anterior && antes && (
        <div role="group" aria-label={tr("Comparación de los recorridos","Flow comparison")} className="contraste-rutas">
          <div role="status">
            {fin && (
              <strong>
                {!previa ? tr("Mismo recorrido","Same flow") : mismo ? tr("Mismo destino","Same destination") : tr("Destinos distintos","Different destinations")}
              </strong>
            )}
            {previa && hoy ? (
              <>
                <div className="punto-decision">
                  {tr("Paso","Step")} {i + 1} · {pasos.get(actual[i].id)}
                </div>
                <div className="opcion-antes">
                  <b>{tr("Antes","Before")}</b> · {explicar(previa, fin ? antes : undefined)}
                </div>
                <div className="opcion-ahora">
                  <b>{tr("Ahora","Now")}</b> · {explicar(hoy, fin ? ahora : undefined)}
                </div>
              </>
            ) : (
              previa && (
                <div className="opcion-antes">
                  {tr("Antes elegiste","You previously chose")} <b>{explicar(previa)}</b>
                </div>
              )
            )}
            {fin && (
              <div className="diferencia-rutas">
                {n
                  ? tr(n + " paso" + (n === 1 ? "" : "s") + (diferencia > 0 ? " más" : " menos"), n + " " + (diferencia > 0 ? "more" : "fewer") + " step" + (n === 1 ? "" : "s"))
                  : tr("Igual número de pasos","Same number of steps")}{" "}
                {tr("· de","· from")} {anterior.length} {tr("a","to")} {actual.length}
              </div>
            )}
          </div>
          <div className="volver-rutas">
            {previa && (
              <button type="button" onClick={() => cambiar(anterior)}>
                {tr("Ver recorrido anterior","View previous flow")}
              </button>
            )}
            <button type="button" onClick={() => cambiar([...actual])}>
              {tr("Quitar comparación","Remove comparison")}
            </button>
          </div>
        </div>
      )}
      {fin && !!decisiones.length && (
        <div className="repetir-ruta">
          {decisiones.length > 1 && (
            <label>
              {tr("Volver al paso","Back to step")}
              <select
                key={actual.length}
                ref={elegir}
                aria-label={tr("Decisión para volver a probar","Decision to try again")}
                defaultValue={decisiones.at(-1)}
              >
                {decisiones.map((k) => (
                  <option key={k} value={k}>
                    {k + 1} · {pasos.get(actual[k].id)} · {salida(actual[k + 1])}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => {
              const k = Number(elegir.current?.value ?? decisiones[0]);
              cambiar(actual.slice(0, k + 1), actual);
            }}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              width="17"
              height="17"
            >
              <path d="M10 18V12Q10 8 5 6L2.5 5M3 9 2 4l5-1M10 12Q10 8 15 6l2.5-1M17 9l1-5-5-1" />
            </svg>
            {tr("Probar otra salida","Try another outcome")}
          </button>
        </div>
      )}
    </>
  );
}

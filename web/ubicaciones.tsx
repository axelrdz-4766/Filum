import { avisoMotor } from "./diagnostico";
// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t as tr } from "./idioma";
import React, { useState } from "react";
import { doc } from "./beta";
import { seleccion } from "./editor";
import {
  abrirOrigen,
  mismoOrigen,
  origenSeleccionado,
  proponerContrato,
  type Contenido,
  type Origen,
  type Ubicacion,
} from "./contratos";
import { origenDe, destinoDe } from "./evidencia";
import { type Recibo } from "./recibos";
import "./ubicaciones.css";

export function VincularCriterios({
  contenido,
  origenes,
  cambiar,
}: {
  contenido: Contenido;
  origenes: Origen[];
  cambiar: (v: Record<string, Ubicacion>) => void;
}) {
  if (!origenes.length || !contenido.criterios.some((x) => x.trim()))
    return null;
  const opciones = origenes.flatMap((o) => {
    const u = { nivel: o.nivel, elemento: o.elemento };
    const elemento = {
      texto: o.nombre,
      u: { ...u, salida: o.tipo === "conexion" ? o.elemento : undefined },
    };
    return o.tipo === "conexion"
      ? [elemento]
      : [
          elemento,
          ...o.salidas.map((s) => ({
            texto: (s.etiqueta || tr("Continúa","Continue")) + " → " + s.resultado,
            u: { ...u, salida: s.conexion },
          })),
        ];
  });
  return (
    <details className="vinculo-criterio">
      <summary>{tr("¿Qué parte comprueba cada prueba?","Which part does each test check?")}</summary>
      <p>
        {tr("Si conoces la salida, elígela para que Filum pueda señalar un fallo en el dibujo.","If you know the outcome, select it so Filum can locate a failure in the drawing.")}
      </p>
      {contenido.criterios.map((texto, index) => {
        const k = "K" + (index + 1),
          actual = contenido.ubicaciones?.[k];
        const valor = opciones.findIndex(
          (x) =>
            x.u.nivel === actual?.nivel &&
            x.u.elemento === actual?.elemento &&
            x.u.salida === actual?.salida,
        );
        return (
          texto.trim() && (
            <label key={k}>
              {k} · {texto}
              <select
                aria-label={tr("Ubicación de ","Location of ") + k}
                value={valor}
                onChange={(e) => {
                  const valor = Number(e.target.value),
                    copia = { ...contenido.ubicaciones };
                  if (valor < 0) delete copia[k];
                  else copia[k] = opciones[valor].u;
                  cambiar(copia);
                }}
              >
                <option value={-1}>{tr("Recorrido completo","Entire flow")}</option>
                {opciones.map((x, j) => (
                  <option key={j} value={j}>
                    {x.texto}
                  </option>
                ))}
              </select>
            </label>
          )
        );
      })}
    </details>
  );
}
export function PuntoDelCriterio({
  origenes,
  u,
}: {
  origenes: Origen[];
  u?: Ubicacion;
}) {
  const o = origenDe(origenes, u);
  if (!u || !o) return null;
  const salida = o.salidas.find((s) => s.conexion === u.salida);
  return (
    <small className="punto-criterio">
      ↳{" "}
      {salida
        ? (salida.etiqueta || tr("Continúa","Continue")) + " → " + salida.resultado
        : o.nombre}
    </small>
  );
}

export function ContinuarFallo({
  r,
  k,
}: {
  r: Recibo;
  k: Recibo["criterios"][number];
}) {
  const acuerdo = doc?.contratos?.find((c) => c.id === r.contrato);
  const rev = acuerdo?.revisiones.find((x) => x.sello === r.sello);
  const u = r.traza?.ubicaciones[k.id];
  const o = rev && origenDe(rev.origenes, u);
  const [ocupado, ocupar] = useState(false);
  const [mensaje, decir] = useState("");
  if (!rev || !o || k.estado !== "falló") return null;
  const actual =
    acuerdo?.revisiones.filter((x) => x.sello).at(-1) === rev &&
    !doc?.ejecuciones?.some(
      (x) =>
        x.sello === r.sello &&
        (x.captura?.cuando_ms ?? 0) > (r.captura?.cuando_ms ?? 0),
    );
  const origen = o;
  async function preparar() {
    if (!doc || !rev || ocupado) return;
    ocupar(true);
    try {
      const ahora = origenSeleccionado(doc, seleccion);
      if (!ahora || !mismoOrigen(ahora, origen)) {
        if (!abrirOrigen(origen))
          throw Error(tr("El origen cambió. Revisa el mapa.","The source changed. Review the map."));
      }
      const visto = origenSeleccionado(doc, seleccion);
      if (!visto || !mismoOrigen(visto, origen))
        throw Error(tr("Revisa la selección del acuerdo.","Review the selected agreement."));
      const base = r.probado.commit?.slice(0, 12) ?? tr("sin commit","no commit");
      const codigo = r.traza?.copia_aislada ?? r.arbol;
      const fuentes = origen.fuentes
        .map((s) => s.ruta + (s.linea ? "#" + s.linea : ""))
        .join(", ");
      const nota = [
        tr("Falló ","Failed ") +
          k.id +
          tr(" en el intento "," in attempt ") +
          r.intento +
          tr(" de r"," of r") +
          r.revision +
          ".",
        tr("Se esperaba «","Expected “") + k.criterio + tr("». Se observó «","”. Observed “") + avisoMotor(k.detalle, r.estado) + tr("».","”."),
        tr("Versión ","Version ") +
          base +
          (codigo ? " · " + codigo : tr(" · copia sin identificar"," · unidentified copy")) +
          ".",
        fuentes ? tr("Fuentes del acuerdo · ","Agreement sources · ") + fuentes : "",
      ]
        .filter(Boolean)
        .join(" ");
      await proponerContrato({
        ...rev.contenido,
        cambio: tr("Corregir ","Correct ") + k.id + " · " + k.criterio,
        motivo: nota,
        conservar: [
          rev.contenido.conservar,
          ...r.criterios
            .filter((c) => c.estado === "pasó")
            .map((c) => c.criterio),
        ]
          .filter(Boolean)
          .join("\n"),
        // Los procedimientos de un archivo heredado siempre se revisan en la copia local.
        procedimientos: undefined,
        preguntas: [],
        salidas: undefined,
        ubicaciones: Object.fromEntries(
          Object.entries(rev.contenido.ubicaciones ?? {}).filter(
            ([, p]) =>
              p.nivel === origen.nivel && p.elemento === origen.elemento,
          ),
        ),
      });
      decir(tr("Borrador enviado para revisión.","Draft sent for review."));
    } catch (e) {
      ocupar(false);
      decir(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className="continuar-fallo">
      {u ? (
        <PuntoDelCriterio origenes={rev.origenes} u={u} />
      ) : (
        <span>{tr("Falta ubicar el paso. La prueba identifica el recorrido.","The step has not been located. The test identifies the flow.")}</span>
      )}
      <button type="button" onClick={() => abrirOrigen(destinoDe(origen, u))}>
        {u ? tr("Ver el fallo de ","View failure of ") : tr("Ver recorrido de ","View flow for ")}
        {k.id}
      </button>
      {actual && (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => void preparar()}
        >
          {tr("Preparar corrección de","Prepare correction for")} {k.id}
        </button>
      )}
      {mensaje && <small role="status">{mensaje}</small>}
    </div>
  );
}

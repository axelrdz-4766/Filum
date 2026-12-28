import { avisoMotor } from "./diagnostico";
// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t, ramaVisible } from "./idioma";
import React from "react";
import { etiquetas } from "./resultado";
import { Fragmento, type Control } from "./fragmento-entrega";
import { Icono } from "./icono-entrega";
import {
  advertencias,
  cobertura,
  entradas,
  evidencia,
  evidenciaPrivada,
  primeraDiferencia,
  explicar,
  fecha,
  type Lugar,
  type RevisionEntrega,
} from "./entrega";
export function Detalle({
  v,
  lugar,
  irA,
  paginar,
  control,
}: {
  v: RevisionEntrega;
  lugar: Lugar;
  irA: (id: string) => void;
  control: Control;
  paginar: (n: number) => void;
}) {
  const d = v.destinos[lugar],
    a = v.acuerdo,
    h = v.historial;
  const [titulo, pista] = explicar(v, lugar);
  const avisos = advertencias(v);
  const primero = v.criterios.filter((k) => k.estado === "pasó").length;
  const paso = a?.origenes[0];
  const primeroDistinto = d.archivos.find((f) => f.estado !== "coincide");
  const alertas = avisos.filter((_, i) => v.avisos[i] !== "sin_prevision");
  return (
    <>
      <div
        className="entrega-respuesta"
        data-destino-activo={lugar}
        data-contenido={d.estado}
        data-balance={d.balance}
        role="status"
        key={lugar}
      >
        <strong>{titulo}</strong>
        <p>{pista}</p>
        {lugar === "commit" && d.referencia && (
          <small>
            {t("Commit local ·", "Local commit ·")} <code>{d.referencia.slice(0, 10)}</code>
          </small>
        )}
        {primeroDistinto && (
          <Fragmento
            v={v}
            lugar={lugar}
            ruta={primeroDistinto.ruta}
            control={control}
          />
        )}
      </div>
      {alertas.length > 0 && (
        <div className="entrega-avisos">
          {alertas.map((m) => (
            <p key={m}>{m}</p>
          ))}
          {h.ejemplo_contradiccion && (
            <button onClick={() => irA(h.ejemplo_contradiccion!.intento)}>
              {t("Ver resultado opuesto", "View opposite result")}
            </button>
          )}
          {h.ejemplo_posterior &&
            h.ejemplo_posterior.intento !==
              h.ejemplo_contradiccion?.intento && (
              <button onClick={() => irA(h.ejemplo_posterior!.intento)}>
                {t("Ver intento posterior", "View later attempt")}
              </button>
            )}
        </div>
      )}
      <div className="entrega-pruebas">
        <h3>
          {t("En la prueba original", "In the original test")}{" "}
          <small>
            {primero === 1 ? t("1 superada", "1 passed") : primero + t(" superadas", " passed")} {t("de", "of")}{" "}
            {v.criterios.length}
          </small>
        </h3>
        {v.criterios.map((k, i) => {
          const estado = d.cobertura[i].estado;
          return (
            <details key={k.id} className="entrega-criterio">
              <summary>
                <strong data-prueba={k.estado}>{k.id}</strong>
                <span>
                  <b>{k.criterio}</b>
                  <small>
                    {k.estado === "pasó"
                      ? t("Pasó · ", "Passed · ")
                      : k.estado === "pendiente"
                        ? t("Pendiente · ", "Pending · ")
                        : ""}
                    {cobertura[estado]}
                  </small>
                </span>
                <Icono tipo="continuar" />
              </summary>
              <div>
                <p>{avisoMotor(k.detalle, v.resultado_original)}</p>
                {k.procedimiento.length > 0 && (
                  <>
                    <b>{t("Procedimiento", "Procedure")}</b>
                    <pre>{JSON.stringify(k.procedimiento)}</pre>
                  </>
                )}
                {Object.entries(k.entradas ?? {}).map(([ruta, h]) => {
                  const actual = d.entradas?.[k.id]?.find(
                    (f) => f.ruta === ruta,
                  );
                  return (
                    <div key={ruta}>
                      <b>
                        {t("Entrada ·", "Input ·")}{" "}
                        {actual ? entradas[actual.estado] : t("Sin comparar", "Not compared")}
                      </b>
                      <p>
                        <code>{ruta}</code>
                      </p>
                      {h && <code>{h}</code>}
                    </div>
                  );
                })}
              </div>
            </details>
          );
        })}
        <p className="entrega-cuando">
          {fecha(v.captura?.cuando_ms)} · {ramaVisible(v.probado.rama)} ·{" "}
          {v.aceptacion_humana === "aceptada"
            ? t("Aceptado por la persona", "Accepted by the person")
            : v.aceptacion_humana === "rechazada"
              ? t("Rechazado por la persona", "Rejected by the person")
              : t("Aceptación pendiente", "Acceptance pending")}
        </p>
      </div>
      <div className="entrega-fuentes">
        {a && (
          <details>
            <summary>
              {t("Qué se acordó", "What was agreed")}{paso ? t(" en «" + paso.nombre + "»", " for “" + paso.nombre + "”") : ""}
            </summary>
            {a.conservar && (
              <p>
                <b>{t("Conservar", "Preserve")}</b> · {a.conservar}
              </p>
            )}
            {a.origenes.map((o) => (
              <div key={o.nivel + "/" + o.elemento}>
                <b>{o.nombre}</b>
                {o.hoy && <p>{o.hoy}</p>}
                {o.fuentes.map((f, n) => (
                  <p key={n}>
                    <code>
                      {f.ruta}
                      {f.linea ? ":" + f.linea : ""}
                    </code>{" "}
                    {f.simbolo}
                  </p>
                ))}
              </div>
            ))}
            {!!a.salidas?.length && (
              <>
                <b>{t("Salidas acordadas", "Agreed outcomes")}</b>
                {a.salidas.map((s, i) => (
                  <p key={i}>
                    {s.etiqueta} → {s.resultado}
                  </p>
                ))}
              </>
            )}
          </details>
        )}
        <details>
          <summary>{t("Archivos del cambio ·", "Changed files ·")} {d.archivos.length}</summary>
          {d.archivos.map((f) => (
            <div key={f.ruta} className="entrega-archivo">
              <code>{f.ruta}</code> · {entradas[f.estado]}
              {f !== primeroDistinto && f.estado !== "coincide" && (
                <Fragmento
                  v={v}
                  lugar={lugar}
                  ruta={f.ruta}
                  control={control}
                />
              )}
              {a?.impacto
                ?.filter((i) => i.ruta === f.ruta)
                .map((i) => (
                  <p key={i.ruta}>{i.razon}</p>
                ))}
            </div>
          ))}
          {!d.archivos.length && (
            <p>{t("No hay archivos comparables en esta versión.", "There are no comparable files in this version.")}</p>
          )}
          {!!d.diferencias?.total && (
            <p>
              {d.diferencias.total === 1
                ? t("Un archivo distinto", "One different file")
                : d.diferencias.total + t(" archivos distintos", " different files")}{" "}
              {t("en el conjunto comparado.", "in the compared set.")}{" "}
              {d.diferencias.rutas
                .filter((r) => !d.archivos.some((f) => f.ruta === r))
                .join(", ")}
            </p>
          )}
          {v.avisos.includes("sin_prevision") && (
            <p>{t("El acuerdo no enumeraba qué archivos se editarían.", "The agreement did not list which files would be edited.")}</p>
          )}
        </details>
        <details>
          <summary>{t("Versiones y evidencia", "Versions and evidence")}</summary>
          <p>
            {t("Comparación local. El remoto y el despliegue quedan fuera de esta\n            lectura.", "Local comparison. The remote repository and deployment are outside this review.")}
          </p>
          <p>
            <b>{t("Exportación", "Export")}</b> · {evidencia[v.exportacion.estado]}
          </p>
          <p>{evidenciaPrivada(v)}</p>
          {v.primera_diferencia && <p>{primeraDiferencia(v)}</p>}
          <dl>
            {[
              [t("Documento", "Document"), v.documento_id],
              [t("Contrato", "Contract"), v.contrato],
              [t("Sello de r", "Seal for r") + v.revision, v.sello],
              [t("Intento", "Attempt"), v.intento],
              [t("Primer parche", "First patch"), v.parches.primero],
              [t("Parche aplicado", "Patch applied"), v.parches.aplicado],
              [t("Contenido probado", "Tested content"), v.arbol],
              [t("Commit de base", "Base commit"), v.probado.commit],
              [t("Referencia elegida", "Selected reference"), d.referencia],
              [t("Contenido comparado", "Compared content"), d.huella],
              [t("Contraste", "Comparison"), new Date(v.consultado_ms).toISOString()],
            ].map(
              ([k, s]) =>
                s && (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>
                      <code>{s}</code>
                    </dd>
                  </div>
                ),
            )}
          </dl>
        </details>
        {h.total > 1 && (
          <details open={h.desde > 0 || undefined}>
            <summary>{t("Intentos de este contrato ·", "Attempts for this contract ·")} {h.total}</summary>
            {h.sin_orden > 0 && (
              <p>
                {t("Faltan fechas distintas para establecer el orden de todos los\n                intentos.", "Distinct timestamps are missing to establish the order of all attempts.")}
              </p>
            )}
            {h.intentos.map((i) => (
              <button
                className="entrega-intento"
                key={i.intento}
                disabled={i.intento === v.intento}
                onClick={() => irA(i.intento)}
              >
                r{i.revision} · {i.intento.slice(0, 8)} ·{" "}
                {etiquetas[i.estado] ?? i.estado}
                <small>{fecha(i.cuando_ms)}</small>
              </button>
            ))}
            {h.desde > 0 && (
              <button onClick={() => paginar(Math.max(0, h.desde - 6))}>
                {t("Anteriores", "Previous")}
              </button>
            )}
            {h.siguiente != null && (
              <button onClick={() => paginar(h.siguiente!)}>
                {t("Más intentos", "More attempts")}
              </button>
            )}
          </details>
        )}
      </div>
    </>
  );
}

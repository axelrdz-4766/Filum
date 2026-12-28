import { avisoMotor } from "./diagnostico";
import { t } from "./idioma";
import { ActividadActual, usarActividad } from "./actividad";
import { etiquetas, tono } from "./resultado";
import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { navegar } from "./editor";
import { ubicacionAccion } from "./grafo-mapa";
import { abrirOrigen } from "./contratos";
import { CambiosLocales } from "./cambios-locales";
import { el, type Documento } from "./beta";
import { estadoAcuerdo } from "./guardado";
import { porFecha, FichaRecibo } from "./recibos";
import { Fuentes } from "./fuente-codigo";
import { usarRepositorio } from "./vinculo";

export function Historial({ documento }: { documento: Documento }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const local = usarRepositorio();
  const actividad = usarActividad(documento);
  const [abierto, mostrar] = useState(false);
  function abrir() {
    mostrar(true);
    dialogo.current?.showModal();
  }
  const contratos = documento.contratos ?? [];
  return createPortal(
    <>
      <button type="button" onClick={abrir} aria-haspopup="dialog">
        {t("Historial", "History")}
      </button>
      <ActividadActual valor={actividad} abrir={abrir} />
      <dialog
        ref={dialogo}
        onClose={() => mostrar(false)}
        className="historial"
        aria-label={t("Historial de cambios", "Change history")}
      >
        <header>
          <h2>{t("Historial de cambios", "Change history")}</h2>
          <button onClick={() => dialogo.current?.close()}>{t("Cerrar historial", "Close history")}</button>
        </header>
        {abierto && (
          <>
            {local && <CambiosLocales key={documento.id}/>}
            {Object.entries(documento.disenos ?? {}).map(([id, d]) => {
              const mapa = documento.mapa;
              const accion = mapa?.acciones[id];
              return (
                <section key={id}>
                  <h3>{t("Diseño ·", "Design ·")} {accion?.nombre ?? id}</h3>
                  {mapa && accion ? (
                    <button
                      onClick={() => {
                        dialogo.current?.close();
                        navegar(ubicacionAccion(mapa, id));
                      }}
                    >
                      {t("Ver acción", "View action")}
                    </button>
                  ) : (
                    <>
                      <p>
                        {t("Esta acción ya no está en el mapa. Conservamos tus cambios por separado.", "This action is no longer in the map. Your changes are kept separately.")}
                      </p>
                      <details>
                        <summary>{t("Elementos de la propuesta", "Proposal elements")}</summary>
                        {[...d.despues.pasos, ...d.despues.conexiones].map((e) => (
                          <p key={e.id}>{"nombre" in e ? e.nombre : e.etiqueta || t("Conexión", "Connection")}</p>
                        ))}
                        <details>
                          <summary>{t("Antes y después", "Before and after")}</summary>
                          <pre>{JSON.stringify(d, null, 2)}</pre>
                        </details>
                      </details>
                    </>
                  )}
                </section>
              );
            })}
            {!contratos.length && <p>{t("Todavía no hay peticiones de cambio en este documento.", "There are no change requests in this document yet.")}</p>}
            {[...contratos].reverse().map((c) => (
              <section key={c.id}>
                <h3>{c.peticion}</h3>
                {[...c.revisiones].reverse().map((r) => {
                  const intentos =
                    documento.ejecuciones?.filter(
                      (i) => i.contrato === c.id && i.sello === r.sello,
                    ) ?? [];
                  const ahora = actividad?.intentos.find(
                    (i) => i.contrato === c.id && i.sello === r.sello,
                  );
                  return (
                    <div key={r.numero}>
                      {ahora && !intentos.some((i) => i.intento === ahora.id) && (
                        <div data-estado={tono(ahora.estado)} className="estado-intento">
                          <b>
                            <span className="estado-senal" />
                            {etiquetas[ahora.estado] ?? ahora.estado}
                          </b>
                          {avisoMotor(ahora.detalle, ahora.estado)}
                        </div>
                      )}
                      <p>
                        r{r.numero} ·{" "}
                        {r.rechazada ? t("Rechazada", "Rejected") : r.sello ? t("Aprobada", "Approved") : t("Pendiente de revisión", "Awaiting review")}
                        {r.sello && <> · {estadoAcuerdo(documento, r.sello)}</>}
                      </p>
                      {r.origenes.map((o) => (
                        <div key={o.nivel + "/" + o.elemento}>
                          <button
                            onClick={() => {
                              dialogo.current?.close();
                              abrirOrigen(o);
                            }}
                          >
                            {t("Ir a", "Go to")} {o.nombre}
                          </button>
                          {!!o.fuentes.length && (
                            <details>
                              <summary>{t("Fuentes del acuerdo", "Agreement sources")}</summary>
                              <Fuentes
                                fuentes={o.fuentes}
                                commit={c.procedencias?.[r.numero]?.commit}
                              />
                            </details>
                          )}
                        </div>
                      ))}
                      {intentos.sort(porFecha).map((i) => (
                        <FichaRecibo key={i.intento} r={i} local={local} />
                      ))}
                    </div>
                  );
                })}
              </section>
            ))}
            {documento.ejecuciones
              ?.filter((i) => !contratos.some((c) => c.id === i.contrato))
              .map((i) => (
                <FichaRecibo key={i.intento} r={i} local={local} />
              ))}
          </>
        )}
      </dialog>
    </>,
    el("entradaHistorial"),
  );
}

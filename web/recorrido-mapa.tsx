import { t as tr } from "./idioma";
import React, { useLayoutEffect, useRef } from "react";
import type { Grafo, Paso } from "./beta";
import type { Proyeccion } from "./grafo-mapa";
import type { Vuelta } from "./vueltas";
import { Contraste } from "./comparar-recorrido";
import { Fuentes } from "./fuente-codigo";

export type Visita = { id: string; mediante?: string };

// En el mapa, una relación de uso o de pertenencia no implica ejecución.
export function secuencias(dibujo: Grafo, mapa: Proyeccion | null) {
  return mapa
    ? dibujo.conexiones.filter((c) => {
        const v = mapa.elementos.get(c.id);
        return v?.tipo === "relacion" && v.clase === "secuencia";
      })
    : dibujo.conexiones;
}

export function entradas(
  dibujo: Grafo,
  mapa: Proyeccion | null,
  seleccion?: Paso,
) {
  if (mapa) return dibujo.pasos.filter((p) => p.id === mapa.inicio);
  if (!dibujo.conexiones.length) return [];
  const desde = new Set(dibujo.conexiones.map((c) => c.desde));
  if (seleccion && desde.has(seleccion.id)) return [seleccion];
  const hasta = new Set(dibujo.conexiones.map((c) => c.hasta));
  const candidatas = dibujo.pasos.filter((p) => desde.has(p.id));
  const iniciales = candidatas.filter((p) => !hasta.has(p.id));
  return iniciales.length ? iniciales : candidatas;
}

export function InicioRecorrido({
  opciones,
  empezar,
  boton,
}: {
  opciones: Paso[];
  empezar: (id: string) => void;
  boton: React.RefObject<HTMLButtonElement | null>;
}) {
  const elegir = useRef<HTMLDialogElement>(null);
  if (!opciones.length) return null;
  return (
    <>
      <button
        type="button"
        ref={boton}
        className="activar-recorrido"
        title={tr("Seguir recorrido","Follow flow")}
        aria-label={tr("Seguir recorrido","Follow flow")}
        onClick={() =>
          opciones.length === 1
            ? empezar(opciones[0].id)
            : elegir.current?.showModal()
        }
      >
        <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
          <path
            d="M5 3.6v10.8L14 9z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        <span>{tr("Recorrer","Follow")}</span>
      </button>
      {opciones.length > 1 && (
        <dialog
          className="elegir-entrada"
          ref={elegir}
          aria-labelledby="titulo-entrada"
        >
          <h2 id="titulo-entrada">{tr("¿Dónde empezamos?","Where shall we start?")}</h2>
          <p>
            {tr("Puedes elegir aquí o seleccionar un paso en la pizarra antes de recorrer.","Choose here, or select a step on the board before following the flow.")}
          </p>
          {opciones.map((p, i) => (
            <button
              key={p.id}
              onClick={() => {
                elegir.current?.close();
                empezar(p.id);
              }}
            >
              <b>{i + 1}</b> {p.nombre}
              {p.regla && <small>{p.regla}</small>}
            </button>
          ))}
          <form method="dialog">
            <button>{tr("Volver a la pizarra","Back to whiteboard")}</button>
          </form>
        </dialog>
      )}
    </>
  );
}

export function salidasDelPaso(d: Grafo, mapa: Proyeccion | null, id: string) {
  const destinos = new Map(d.pasos.map((p) => [p.id, p]));
  return secuencias(d, mapa).flatMap((c) => {
    const destino = destinos.get(c.hasta);
    return c.desde === id && destino ? [{ c, destino }] : [];
  });
}

export function RecorridoMapa({
  vuelta,
  dibujo,
  proyeccion,
  recorrido,
  anteriorRuta,
  cambiarRutas,
  avanzar,
  abrir,
  anticipar,
  proponer,
}: {
  proponer?: () => void;
  dibujo: Grafo;
  proyeccion: Proyeccion | null;
  vuelta: Vuelta;
  recorrido: Visita[];
  anteriorRuta?: Visita[];
  cambiarRutas: (ruta:Visita[], comparar?:Visita[])=>void;
  avanzar: (visitas: Visita[]) => void;
  abrir: (id: string) => void;
  anticipar: (v?: Visita) => void;
}) {
  const foco = useRef<HTMLHeadingElement>(null);
  const visita = recorrido.at(-1);
  const actual = dibujo.pasos.find((p) => p.id === visita?.id);
  useLayoutEffect(() => {
    foco.current?.focus({ preventScroll: true });
    const panel = foco.current?.closest(".panel");
    if (panel) panel.scrollTop = 0;
  }, [recorrido]);
  if (!actual || !visita) return null;
  const elemento = proyeccion?.elementos.get(actual.id);
  const vinculo = elemento?.tipo === "paso" && elemento.paso.accion;
  const entrada = visita.mediante && proyeccion?.elementos.get(visita.mediante);
  const salidas = salidasDelPaso(dibujo, proyeccion, actual.id);
  const vueltas = recorrido.filter((p) => p.id === visita.id).length;
  const pasos = new Map(dibujo.pasos.map((p) => [p.id, p.nombre]));
  const flechas = new Map(dibujo.conexiones.map((c) => [c.id, c.etiqueta]));
  const anterior = recorrido.at(-2);
  const estado =
    actual.tipo === "decision"
      ? tr("Decisión","Decision")
      : actual.tipo === "resultado"
        ? tr("Resultado","Outcome")
        : recorrido.length === 1
          ? tr("Inicio","Start")
          : tr("Acción","Action");
  return (
    <section className="inspector recorrido-mapa" aria-label={tr("Recorrido guiado","Guided flow")}>
      <div className="indice-recorrido">
        <span>
          {tr("Paso","Step")} {recorrido.length} · {estado}
        </span>
        {vueltas > 1 && <b>{tr("↺ Vuelta","↺ Loop")} {vueltas}</b>}
      </div>
      {anterior && (
        <div className="desde-recorrido">
          {tr("Desde","From")} {pasos.get(anterior.id)}
          {visita.mediante && flechas.get(visita.mediante) && (
            <span> · {flechas.get(visita.mediante)}</span>
          )}
        </div>
      )}
      <h2 ref={foco} key={recorrido.length} tabIndex={-1}>
        {actual.nombre}
      </h2>
      {actual.regla && <p>{actual.regla}</p>}
      {vinculo && (
        <button onClick={() => abrir(vinculo)}>
          {tr("Abrir flujo de","Open flow for")} {actual.nombre}
        </button>
      )}
      {salidas.length > 0 ? (
        <div className="salidas-recorrido" aria-label={tr("Salidas del paso","Step outcomes")}>
          {salidas.length > 1 && <small>{tr("Elige una salida","Choose an outcome")}</small>}
          {salidas.map(({ c, destino }) => {
            const rotulo = vuelta?.rotulo(destino.id);
            const vuelve = recorrido.some((v) => v.id === destino.id);
            const siguiente = { id: destino.id, mediante: c.id };
            return (
              <button
                key={c.id}
                type="button"
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") anticipar(siguiente);
                }}
                onPointerLeave={() => anticipar()}
                onFocus={() => anticipar(siguiente)}
                onBlur={() => anticipar()}
                onClick={() => avanzar([...recorrido, siguiente])}
              >
                {c.etiqueta && <strong>{c.etiqueta}</strong>}
                <span>
                  {vuelve ? tr("Vuelve a ","Returns to ") : ""}
                  {destino.nombre}
                </span>
                {rotulo && <small className="destino-vuelta">
                  <i aria-hidden="true">{rotulo===tr("Sale del ciclo","Leaves the loop")?"↗":"↺"}</i>{rotulo}
                </small>}
                {!rotulo && <i aria-hidden="true">{vuelve ? "↺" : "→"}</i>}
              </button>
            );
          })}
        </div>
      ) : actual.tipo === "resultado" || !proyeccion ? (
        <p className="fin-recorrido" role="status">
          {tr("Fin del recorrido.","End of flow.")}
        </p>
      ) : (
        <p role="status">{tr("Hasta aquí llega la secuencia documentada.","This is where the documented sequence ends.")}</p>
      )}
      {vuelta?.cerrada && (
        <p role="status" className="sin-salida">
          <b>{tr("Este camino se repite.","This path repeats.")}</b> {tr("En este nivel no hay una salida dibujada.","There is no drawn exit at this level.")}
        </p>
      )}
      <Contraste actual={recorrido} anterior={anteriorRuta} salidas={secuencias(dibujo,proyeccion)}
        fin={!salidas.length && (actual.tipo==="resultado" || !proyeccion)} pasos={pasos} reglas={new Map(dibujo.pasos.map(p=>[p.id,p.regla]))} flechas={flechas} cambiar={cambiarRutas}/>
      <div className="controles-recorrido">
        {recorrido.length > 1 && (
          <button type="button" onClick={() => avanzar(recorrido.slice(0, -1))}>
            {tr("Volver un paso","Back one step")}
          </button>
        )}
        <button type="button" onClick={() => avanzar([])}>
          {tr("Salir del recorrido","Leave flow")}
        </button>
      </div>
      {proponer && (
        <button type="button" className="pedir-desde-ruta" onClick={proponer}>
          {tr("Proponer cambio aquí","Propose change here")}
        </button>
      )}
      {recorrido.length > 1 && (
        <details className="huellas-recorrido">
          <summary>{tr("Camino recorrido ·","Path followed ·")} {recorrido.length}</summary>
          <ol>
            {recorrido.map((v, i) => (
              <li key={i}>
                {v.mediante && flechas.get(v.mediante) && (
                  <small>{flechas.get(v.mediante)}</small>
                )}
                {i === recorrido.length - 1 ? (
                  <b>{pasos.get(v.id)}</b>
                ) : (
                  <button onClick={() => avanzar(recorrido.slice(0, i + 1))}>
                    {pasos.get(v.id)}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
      {entrada && entrada.tipo === "relacion" && (
        <details key={visita.mediante}>
          <summary>{tr("Fuente de esta transición","Source of this transition")}</summary>
          <Fuentes fuentes={entrada.relaciones.flatMap((r) => r.fuentes)} />
        </details>
      )}
      <small className="nota-recorrido">
        {proyeccion
          ? tr("Exploras el mapa del código.","You are exploring the code map.")
          : tr("Estás probando tu diseño.","You are trying your design.")}{" "}
        {tr("El chat conectado puede consultar esta ruta mientras la recorres. El recorrido no ejecuta código.","The connected chat can read this path as you follow it. Following the flow does not execute code.")}
      </small>
    </section>
  );
}

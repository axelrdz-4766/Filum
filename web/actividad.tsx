import { t } from "./idioma";
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, cambio, doc, el, mostrar, type Documento } from "./beta";
import { sondearProyecto, usarRepositorio } from "./vinculo";
import { sesionActual } from "./compartir";
import { resultadoPendiente } from "./guardado";
import { integrar, type Recibo } from "./recibos";
import type { Intento } from "./ejecutar-contrato";

import { etiquetas, trabajando, tono } from "./resultado";
export function actualizarActividad() {
  window.dispatchEvent(new Event("filum-actividad"));
}

type Actividad = { documento: Documento; sesion: string; intentos: Intento[]; recuperar: boolean };

// Una sola consulta por documento, incluso cuando se cierra la ficha del paso.
export function usarActividad(documento: Documento) {
  const sesion = sesionActual();
  const activo =
    usarRepositorio() && !!documento.contratos?.some((c) => c.revisiones.some((r) => r.sello));
  const [valor, usar] = useState<Actividad>();
  useEffect(() => {
    if (!activo) {
      usar(undefined);
      return;
    }
    let vigente = true,
      consultando = false;
    const actual = () => vigente && doc === documento && sesion === sesionActual();
    const consultar = async () => {
      if (consultando || !actual()) return;
      consultando = true;
      try {
        const { intentos, recibos } = await api<{ intentos: Intento[]; recibos: Recibo[] }>(
          "/api/ejecuciones/actividad",
          { sesion, documento_id: documento.id },
        );
        if (!actual()) return;
        if (integrar(documento, recibos)) {
          cambio();
          mostrar();
        }
        usar((prev) =>
          prev?.documento === documento &&
          prev.sesion === sesion &&
          !prev.recuperar &&
          JSON.stringify(prev.intentos) === JSON.stringify(intentos)
            ? prev
            : { documento, sesion, intentos, recuperar: false },
        );
      } catch {
        if (actual())
          usar((prev) =>
            prev?.documento === documento && prev.sesion === sesion && prev.intentos.length
              ? { ...prev, recuperar: true }
              : prev,
          );
      } finally {
        consultando = false;
      }
    };
    void consultar();
    window.addEventListener("filum-actividad", consultar);
    const reloj = sondearProyecto(consultar, 2000);
    return () => {
      vigente = false;
      clearInterval(reloj);
      window.removeEventListener("filum-actividad", consultar);
    };
  }, [documento, sesion, activo]);
  return activo && valor?.documento === documento && valor.sesion === sesion ? valor : undefined;
}
export function ActividadActual({ valor, abrir }: { valor?: Actividad; abrir: () => void }) {
  if (!valor?.intentos.length) return null;
  const { documento, recuperar } = valor;
  // El panel o el guardado pueden recibir el dictamen entre dos consultas.
  // Un recibo de la misma ejecución tiene precedencia sobre el avance anterior.
  const intentos = valor.intentos.flatMap((i) => {
    const vigente = documento.contratos
      ?.find((c) => c.id === i.contrato)
      ?.revisiones.slice()
      .reverse()
      .find((r) => !!r.sello);
    if (vigente?.sello !== i.sello) return [];
    const dictamen = documento.ejecuciones?.find((r) => r.intento === i.id && r.sello === i.sello);
    return [{ ...i, estado: dictamen?.estado ?? i.estado }];
  });
  if (!intentos.length) return null;
  const curso = intentos.filter((i) => trabajando(i.estado));
  const i = curso[0] ?? intentos.find((i) => i.estado !== "comprobado") ?? intentos.at(-1)!;
  const pedido = documento.contratos?.find((c) => c.id === i.contrato);
  const nombre = pedido?.peticion ?? i.contrato;
  const nivel = recuperar ? "pendiente" : tono(i.estado);
  const etiqueta = recuperar
    ? t("Recuperando el estado…", "Retrieving the state…")
    : curso.length > 1
      ? curso.length + t(" cambios en curso", " changes in progress")
      : (etiquetas[i.estado] ?? i.estado);
  const pendiente = documento.ejecuciones?.some(r=>r.intento===i.id && resultadoPendiente(documento,r));
  const estado = pendiente ? etiqueta + t(" · Resultado pendiente de guardar", " · Result not saved yet") : etiqueta;
  return createPortal(
    <button
      type="button"
      className="actividad-breve"
      data-estado={nivel}
      onClick={abrir}
      title={nombre + " · " + estado}
      aria-label={t("Ver actividad · ", "View activity · ") + estado}
    >
      <span className="estado-senal" aria-hidden="true" />
      <span>{estado}</span>
      <span className="pedido-breve"> · {nombre}</span>
      <span aria-hidden="true">›</span>
    </button>,
    el("actividadEjecucion"),
  );
}

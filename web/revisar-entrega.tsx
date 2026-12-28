// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import { t, idioma } from "./idioma";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, doc } from "./beta";
import { identidadCompartida, sesionActual } from "./compartir";
import type { Recibo } from "./recibos";
import { Icono } from "./icono-entrega";
import { Detalle } from "./detalle-entrega";
import {
  contenido,
  lugares,
  nombre,
  rotuloMotivo,
  textoResumen,
  type Lugar,
  type RevisionEntrega,
} from "./entrega";
import "./entrega.css";
export function RevisarEntrega({ recibo }: { recibo: Recibo }) {
  const [abierta, abrir] = useState(false);
  return (
    <>
      <button
        type="button"
        className="abrir-entrega"
        onClick={() => abrir(true)}
        aria-haspopup="dialog"
      >
        <Icono tipo="revision" /> {t("Revisar entrega", "Review delivery")} <Icono tipo="continuar" />
      </button>
      {abierta &&
        createPortal(
          <Ficha inicial={recibo} cerrar={() => abrir(false)} />,
          document.body,
        )}
    </>
  );
}

type Lectura = {
  ruta: string;
  destino: Lugar;
  huella: string;
  referencia?: string;
};
type Consulta = { intento: string; commit?: string; desde?: number };
function Ficha({ inicial, cerrar }: { inicial: Recibo; cerrar: () => void }) {
  const marco = useRef<HTMLDialogElement>(null);
  const zona = useRef<HTMLDivElement>(null);
  const elegido = useRef<HTMLButtonElement>(null);
  const [destino, elegir] = useState<Lugar>("commit");
  const [dato, recibir] = useState<RevisionEntrega>();
  const [leyendo, leerArchivo] = useState<string>();
  const turno = useRef(0);
  const detalle = useRef<(q: Lectura) => void>(() => {});
  const [error, fallar] = useState("");
  const [resumen, mostrar] = useState("");
  const [sha, escribir] = useState("");
  const [peticion, cambiar] = useState<Consulta>({ intento: inicial.intento });
  const [recarga, actualizar] = useState(0);
  const solicitudResumen = useRef<Lugar | null>(null);
  const sesion = sesionActual(),
    id = doc?.id,
    cantidad = doc?.ejecuciones?.length;
  useEffect(() => {
    const el = marco.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    async function leer(archivo?: Lectura) {
      const n = ++turno.current;
      leerArchivo(archivo?.ruta);
      const lugarResumen = solicitudResumen.current;
      solicitudResumen.current = null;
      recibir((previo) =>
        archivo && previo ? { ...previo, fragmento: undefined } : undefined,
      );
      mostrar("");
      fallar("");
      if (document.hidden) return;
      try {
        await identidadCompartida();
        if (n !== turno.current) return;
        const v = await api<RevisionEntrega>("/api/ejecuciones/revisar", {
          sesion,
          documento_id: id,
          ...peticion,
          archivo,
        });
        if (n !== turno.current) return;
        if (
          v.documento_id !== id ||
          doc?.id !== id ||
          sesion !== sesionActual() ||
          v.intento !== peticion.intento ||
          (peticion.intento === inicial.intento &&
            (v.sello !== inicial.sello || v.revision !== inicial.revision)) ||
          v.contrato !== inicial.contrato ||
          (archivo &&
            (v.fragmento?.ruta !== archivo.ruta ||
              v.fragmento?.destino !== archivo.destino ||
              v.destinos[archivo.destino].huella !== archivo.huella)) ||
          (v.commit_solicitado ?? undefined) !== peticion.commit
        )
          throw Error(t("La vista cambió. Vuelve a abrir el resultado.", "The view changed. Open the result again."));
        recibir(v);
        if (lugarResumen) mostrar(textoResumen(v, lugarResumen));
      } catch (e) {
        if (n !== turno.current) return;
        recibir(undefined);
        fallar(
          e instanceof Error && !e.message.includes("Failed to fetch")
            ? e.message
            : t("Filum no responde. Comprueba la conexión y vuelve a intentarlo.", "Filum is not responding. Check the connection and try again."),
        );
      } finally {
        if (n === turno.current) leerArchivo(undefined);
      }
    }
    detalle.current = leer;
    const volver = () => {
      solicitudResumen.current = null;
      void leer();
    };
    void leer();
    window.addEventListener("focus", volver);
    document.addEventListener("visibilitychange", volver);
    return () => {
      turno.current++;
      window.removeEventListener("focus", volver);
      document.removeEventListener("visibilitychange", volver);
    };
  }, [sesion, id, peticion, recarga, cantidad]);
  function consultar(q: Consulta = peticion, generar = false) {
    turno.current++;
    recibir(undefined);
    mostrar("");
    fallar("");
    solicitudResumen.current = generar ? destino : null;
    cambiar(q);
    actualizar((n) => n + 1);
  }
  function escoger(l: Lugar) {
    if (leyendo || dato?.fragmento) ocultar();
    elegir(l);
    mostrar("");
    solicitudResumen.current = null;
  }
  function ocultar() {
    turno.current++;
    leerArchivo(undefined);
    recibir((previo) => previo && { ...previo, fragmento: undefined });
  }
  function ver(ruta?: string) {
    if (!ruta) return ocultar();
    const d = dato?.destinos[destino];
    if (d?.huella)
      detalle.current({
        ruta,
        destino,
        huella: d.huella,
        referencia: d.referencia,
      });
  }
  function irA(intento: string) {
    consultar({ intento, commit: peticion.commit });
    zona.current?.scrollTo(0, 0);
  }
  function volverAlDetalle() {
    mostrar("");
    zona.current?.scrollTo(0, 0);
    elegido.current?.focus();
  }
  const v = dato;
  const comparando = !v && !error;
  const titulo =
    v?.acuerdo?.cambio ??
    doc?.contratos
      ?.find((c) => c.id === inicial.contrato)
      ?.revisiones.find((r) => r.sello === inicial.sello)?.contenido.cambio ??
    t("Resultado guardado", "Saved result");
  return (
    <dialog
      ref={marco}
      aria-label={t("Revisar entrega", "Review delivery")}
      className="entrega"
      data-leyendo={comparando || undefined}
      data-comparando-proyecto={comparando || !!leyendo || undefined}
      onClose={cerrar}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="entrega-barra">
        <div>
          <Icono tipo="revision" />
          <b>{t("Revisar entrega", "Review delivery")}</b>
          <span>r{v?.revision ?? inicial.revision}</span>
        </div>
        <button
          type="button"
          aria-label={t("Cerrar revisión de entrega", "Close delivery review")}
          onClick={() => marco.current?.close()}
        >
          <Icono tipo="cerrar" />
        </button>
      </div>
      <div className="entrega-papel" ref={zona}>
        {resumen && v && <Resumen texto={resumen} />}
        <div className="entrega-inicio">
          <h2>{titulo}</h2>
          {v?.acuerdo?.motivo && (
            <p>
              <strong>{rotuloMotivo(v)}</strong> · {v.acuerdo.motivo}
            </p>
          )}
          {v?.resultado_visible && !error && (
             <div className="balance-intento" data-prueba={v.resultado_visible.verificacion}>
               <p>{v.resultado_visible.resumen}</p>
               <p>{v.resultado_visible.recorrido.resumen}</p>
             </div>
          )}
        </div>
        {error ? (
          <div className="entrega-error" role="alert">
            <strong>{t("Falta actualizar esta lectura", "This review needs updating")}</strong>
            <p>{error}</p>
            <button onClick={() => consultar()}>{t("Reintentar", "Try again")}</button>
          </div>
        ) : !v ? (
          <div className="entrega-espera" role="status">
            {t("Comparando las versiones locales…", "Comparing local versions…")}
          </div>
        ) : (
          <>
            <div
              role="group"
              aria-label={t("Versión que quieres compartir", "Version to share")}
              className="entrega-opciones"
            >
              {lugares.map((l) => {
                const d = v.destinos[l];
                return (
                  <button
                    key={l}
                    ref={destino === l ? elegido : null}
                    type="button"
                    aria-pressed={destino === l}
                    data-lectura={d.estado}
                    onClick={() => escoger(l)}
                  >
                    <Icono tipo={l} />
                    <b>{nombre(l, v)}</b>
                    <span>{contenido[d.estado]}</span>
                  </button>
                );
              })}
            </div>
            <Detalle
              v={v}
              lugar={destino}
              irA={irA}
              control={{ leyendo, ver }}
              paginar={(desde) => consultar({ ...peticion, desde })}
            />
            {v.base && (
              <details
                className="entrega-cambio"
                open={!!peticion.commit || undefined}
              >
                <summary>{t("Comparar otro commit", "Compare another commit")}</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    escoger("commit");
                    consultar({
                      ...peticion,
                      commit: sha.trim().toLowerCase(),
                    });
                  }}
                >
                  <label>
                    {t("Identificador completo del commit", "Full commit identifier")}
                    <input
                      spellCheck={false}
                      required
                      pattern="[0-9a-fA-F]{40}([0-9a-fA-F]{24})?"
                      value={sha}
                      onChange={(e) => escribir(e.target.value)}
                    />
                  </label>
                  <button type="submit">{t("Comparar", "Compare")}</button>
                </form>
                {peticion.commit && (
                  <button
                    onClick={() => {
                      escribir("");
                      escoger("commit");
                      consultar({ ...peticion, commit: undefined });
                    }}
                  >
                    {t("Volver al último commit", "Back to the latest commit")}
                  </button>
                )}
              </details>
            )}
          </>
        )}
      </div>
      <footer className="entrega-pie">
        <button
          type="button"
          disabled={!v && !error}
          onClick={() => consultar()}
          aria-label={t("Actualizar revisión", "Update review")}
        >
          <Icono tipo="actualizar" />
          <span>
            {v
              ? t("Revisado a las ", "Reviewed at ") +
                new Date(v.consultado_ms).toLocaleTimeString(idioma() === "es" ? "es-MX" : "en-US")
              : t("Actualizar", "Update")}
          </span>
        </button>
        <button
          className="entrega-preparar"
          type="button"
          disabled={!v}
          onClick={resumen ? volverAlDetalle : () => consultar(peticion, true)}
        >
          {resumen ? t("Volver al detalle", "Back to details") : t("Preparar resumen", "Prepare summary")}
        </button>
      </footer>
    </dialog>
  );
}

function Resumen({ texto }: { texto: string }) {
  const campo = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = campo.current!;
    area.focus({ preventScroll: true });
    area.select();
    area.scrollTop = 0;
    // WebKit puede seleccionar el campo sin desplazar la ficha que lo contiene.
    area.closest(".entrega-papel")?.scrollTo(0, 0);
  }, [texto]);
  return (
    <label className="entrega-resumen">
      {t("Resumen de la entrega", "Delivery summary")}
      <textarea
        ref={campo}
        value={texto}
        aria-label={t("Resumen de la entrega", "Delivery summary")}
        readOnly
        rows={8}
      />
      <span>
        {t("Texto seleccionado para copiar. Revisa nombres y rutas antes de\n        compartirlo.", "Text selected for copying. Review names and paths before sharing.")}
      </span>
    </label>
  );
}

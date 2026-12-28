import { t, idioma } from "./idioma";
import { rutaVisible } from "./ruta-visible";
// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
import React, { useEffect, useState } from "react";
import { api } from "./beta";
import { vincularRepositorio, usarRepositorio } from "./vinculo";
import { sesionActual } from "./compartir";

export type Destino = {tipo: "diseno"|"vacio"|"existente"|"desconocido", carpeta?: string, rama?: string};

export function useDestino() {
  const disponible=usarRepositorio();
  const sesion=sesionActual();
  const [actual, mostrar] = useState<Destino>();
  useEffect(() => {
    let vigente=true;
    mostrar(undefined);
    if (disponible && sesion) {
      void api<Destino>("/api/fuentes/destino",{sesion})
        .then(d=>{if(vigente) mostrar(d)})
        .catch(()=>{if(vigente) mostrar({tipo:"desconocido"})});
    }
    return ()=>{vigente=false};
  },[disponible,sesion]);
  return actual;
}

export function ProyectoDelCambio() {
  const destino=useDestino();
  if (!destino) return <VincularProyecto desdeDiseno/>;
  return <div className="destino-cambio" role="status">
    <b>{destino.tipo==="vacio" ? t("Proyecto vacío", "Empty project")
      : destino.tipo==="existente" ? t("Proyecto existente","Existing project")
      : t("Comprueba la carpeta y la rama", "Check the folder and branch")}</b>
    {destino.carpeta && <small>{rutaVisible(destino.carpeta)}</small>}
    {destino.tipo==="vacio" && <p>{t("Elige los primeros archivos que se podrán crear. El dibujo se conserva aparte.", "Choose the first files that may be created. Your drawing stays separate.")}</p>}
  </div>;
}

export function VincularProyecto({ alVincular, desdeDiseno }: { alVincular?: () => void; desdeDiseno?: boolean }) {
  const disponible = usarRepositorio();
  const [ruta, cambiar] = useState("");
  const [error, informar] = useState("");
  const [esperando, esperar] = useState(false);
  const [crear, modo] = useState(false);
  if (disponible) return null;
  const escritorio = window.filumEscritorio && window.__TAURI__;
  async function vincular(elegir = false) {
    if (esperando || (!elegir && !ruta.trim())) return;
    const sesion = sesionActual();
    esperar(true);
    informar("");
    try {
      const carpeta =
        elegir && escritorio
          ? await escritorio.core.invoke<string | null>("elegir_proyecto",{idioma:idioma()})
          : ruta.trim().replace(/^"(.*)"$/, "$1");
      if (!carpeta || sesionActual() !== sesion) return;
      await vincularRepositorio(sesion, carpeta, crear);
      if (sesionActual() === sesion) alVincular?.();
    } catch (e) {
      informar(
        (crear ? "" : t("No pude abrir el proyecto. Comprueba la ruta de la carpeta Git. ", "Could not open the project. Check the Git folder path. ")) +
          String(e),
      );
    } finally {
      esperar(false);
    }
  }
  const manual = (
    <>
      <label>
        {crear ? t("Carpeta de destino","Destination folder") : t("Carpeta del proyecto", "Project folder")}
        <input
          value={ruta}
          onChange={(e) => cambiar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void vincular();
            }
          }}
        />
      </label>
      <button
        type="button"
        disabled={esperando || !ruta.trim()}
        onClick={() => void vincular()}
      >
        {esperando ? t("Vinculando…", "Linking…") : crear ? t("Crear base aquí","Create project here") : t("Usar esta carpeta", "Use this folder")}
      </button>
    </>
  );
  return (
    <details className="vincular-proyecto">
      <summary>{desdeDiseno ? t("Crear o vincular un proyecto", "Create or link a project") : t("Vincular repositorio", "Link repository")}</summary>
      <label><input type="checkbox" checked={crear} disabled={esperando} onChange={e=>{modo(e.target.checked);informar("");cambiar("")}}/>{t("Crear proyecto","Create project")}</label>
      <p>
        {crear ? t("Crearemos una subcarpeta nueva en main, sin publicar nada. El dibujo se queda en su carpeta.", "We’ll create a new subfolder on main. Nothing is published. The drawing stays in its folder.") : t("Elige tu proyecto Git. El chat conectado podrá consultar sus fuentes durante esta sesión. El dibujo se queda en su carpeta.", "Choose your Git project. The connected chat can read its source files during this session. The drawing stays in its folder.")}
      </p>
      {escritorio && (
        <button
          type="button"
          disabled={esperando}
          onClick={() => void vincular(true)}
        >
          {esperando ? t("Abriendo…", "Opening…") : crear ? t("Elegir dónde crear…","Choose where to create…") : t("Elegir carpeta…", "Choose folder…")}
        </button>
      )}
      {escritorio ? (
        <details className="ruta-manual">
          <summary>{t("Pegar una ruta", "Paste a path")}</summary>
          {manual}
        </details>
      ) : (
        manual
      )}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

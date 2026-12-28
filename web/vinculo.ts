import { t, ramaVisible } from "./idioma";
import { useSyncExternalStore } from "react";
import { api, tieneRepo, ramaActual, el } from "./beta";
import { sesionActual } from "./compartir";

let sesionVinculada = "",
  ramaVinculada = "";
export function ramaDestino() {
  return sesionVinculada && sesionVinculada === sesionActual()
    ? ramaVinculada
    : ramaActual();
}
const oyentes = new Set<() => void>();
function suscribir(fn: () => void) {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}
export function conProyecto() {
  return (
    tieneRepo() || (!!sesionVinculada && sesionVinculada === sesionActual())
  );
}
export function usarRepositorio() {
  return useSyncExternalStore(suscribir, conProyecto);
}
// La comparación ya lee Git dos veces para detectar cambios concurrentes.
// Aplaza solo el tic periódico mientras esa lectura esté a la vista.
export function sondearProyecto(consultar: () => Promise<void>, intervalo: number) {
  return window.setInterval(() => {
    if (document.querySelector("dialog[open][data-comparando-proyecto]")) return;
    void consultar();
  }, intervalo);
}
export function mostrarVinculo() {
  const vinculado = !tieneRepo() && conProyecto();
  el("mapear").hidden = !conProyecto();
  const rama = el("rama");
  rama.textContent = (vinculado ? t("Proyecto · ", "Project · ") : "") + ramaVisible(ramaDestino());
  rama.classList.toggle("branch", conProyecto());
  rama.title = vinculado ? t("El dibujo se guarda en su ubicación original.", "The drawing is saved in its original location.") : "";
  oyentes.forEach((fn) => fn());
}
export async function vincularRepositorio(sesion: string, carpeta: string, crear = false) {
  const destino = await api<{ rama: string }>("/api/fuentes/vincular", {
    sesion,
    carpeta,
    crear,
  });
  if (sesionActual() === sesion) {
    sesionVinculada = sesion;
    ramaVinculada = destino.rama;
    mostrarVinculo();
  }
}

import { t } from "./idioma";
import React from "react";
export type Herramienta =
  | "seleccion"
  | "mano"
  | "accion"
  | "decision"
  | "flecha";
export const herramientas = () => [
  ["seleccion", t("Seleccionar", "Select"), "M5 3.5 18 12l-6.1 1.1L9 19.5z"],
  [
    "mano",
    t("Mover vista", "Pan"),
    "M6 13V7a1.35 1.35 0 0 1 2.7 0v3.5-6a1.35 1.35 0 0 1 2.7 0V10 3.8a1.35 1.35 0 0 1 2.7 0V10 5.5a1.35 1.35 0 0 1 2.7 0v6.3l1-2a1.5 1.5 0 0 1 2.6 1.5l-2.6 5.8q-2.1 4-6.5 3.6Q8 20 5.8 17l-2.5-4a1.5 1.5 0 0 1 2.7-1z",
  ],
  ["accion", t("Acción", "Action"), "M4 5.5 20 5l-.1 13.5L4.2 19z"],
  ["decision", t("Decisión", "Decision"), "m12 2.8 9.1 9.4-9.3 9L2.8 12z"],
  ["flecha", t("Flecha", "Arrow"), "M3 17Q9 11 20 6m-7-.3 7 .3-2 7"],
] as const;
export function Herramientas({
  actual,
  cambiar,
}: {
  actual: Herramienta;
  cambiar: (h: Herramienta) => void;
}) {
  return (
    <div
      className="herramientas"
      role="group"
      aria-label={t("Herramientas de dibujo", "Drawing tools")}
    >
      {herramientas().map(([id, nombre, trazo], indice) => (
        <button
          key={id}
          type="button"
          title={nombre + " (" + (indice + 1) + ")"}
          aria-keyshortcuts={String(indice + 1)}
          aria-label={nombre}
          aria-pressed={actual === id}
          onClick={() => cambiar(id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={trazo} />
          </svg>
          <span>{nombre}</span>
        </button>
      ))}
    </div>
  );
}

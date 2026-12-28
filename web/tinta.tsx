import React from "react";
import type { Paso } from "./beta";
import type { medida } from "./geometria";

// La tinta usa las coordenadas del dibujo. No participa en la selección ni en el archivo.
export function Contorno({
  paso,
  medir,
  estado,
}: {
  paso: Paso;
  medir: typeof medida;
  estado: "actual" | "posible" | "seleccion" | "agente";
}) {
  const { width, height } = medir(paso);
  const margen = paso.tipo === "decision" ? 8 : 5;
  const w = width + 2 * margen,
    h = height + 2 * margen;
  const d =
    paso.tipo === "decision"
      ? "M50 0 L100 50 50 100 0 50Z"
      : "M5 0 H95 Q100 0 100 6 V94 Q100 100 95 100 H5 Q0 100 0 94 V6 Q0 0 5 0";
  return (
    <svg
      key={estado}
      aria-hidden="true"
      className={"contorno " + estado + " " + paso.tipo}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      width={w}
      height={h}
      style={{ left: paso.x - margen, top: paso.y - margen }}
    >
      <path className="halo" d={d} vectorEffect="non-scaling-stroke" />
      <path className="perfil" d={d} vectorEffect="non-scaling-stroke" pathLength="1" />
    </svg>
  );
}
export function Hilo({
  puntos,
  previo = false,
  orden,
  rastro,
}: {
  puntos: { x: number; y: number }[];
  previo?: boolean;
  orden?: number;
  rastro?: "referencia" | "elegida";
}) {
  if (!puntos.length) return null;
  const { x, y } = puntos[0];
  const d = puntos.map((p, i) => (i ? "L" : "M") + (p.x - x) + " " + (p.y - y)).join(" ");
  return (
    <svg
      width="1"
      height="1"
      aria-hidden="true"
      className={
        "hilo" +
        (orden !== undefined ? " regreso" : rastro ? " " + rastro : previo ? " anticipo" : "")
      }
      style={{
        left: x,
        top: y,
        animationDelay: orden === undefined ? undefined : 55 + orden * 52 + "ms",
      }}
    >
      <path d={d} pathLength={rastro || orden !== undefined ? undefined : 1} className="cauce" />
      {orden === undefined && !previo && !rastro && (
        <path d={d} pathLength="1" className="avance" />
      )}
    </svg>
  );
}

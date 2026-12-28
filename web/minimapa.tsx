import { t as tr } from "./idioma";
import React, { useLayoutEffect, useRef, useState } from "react";
import type { Grafo } from "./beta";
import { rutaELK, type Disposicion } from "./disposicion-mapa";
import { centro, type medida } from "./geometria";

type Props = {
  g: Grafo;
  zoom: number;
  mx: number;
  my: number;
  activos: Set<string>;
  actual?: string;
  medir: typeof medida;
  disposicion?: Disposicion;
  preferencia?: boolean;
  abrir: (abierto: boolean) => void;
  volver: () => void;
};
export function Minimapa({
  g,
  zoom,
  mx,
  my,
  activos,
  actual,
  medir,
  disposicion,
  preferencia,
  abrir,
  volver,
}: Props) {
  // Al montar este hijo, React aún no ha conectado la referencia del papel padre.
  const contenedor = useRef<HTMLDivElement>(null);
  function lienzo() {
    return contenedor.current?.closest(".papel")?.querySelector<HTMLElement>(".scroll");
  }
  const [cabe, encaja] = useState(false);
  const abierto = preferencia ?? !cabe;
  const marco = useRef<SVGRectElement>(null);
  const porId = new Map(g.pasos.map((p) => [p.id, p]));
  const izq = Math.min(...g.pasos.map((p) => p.x)) - 32,
    arriba = Math.min(...g.pasos.map((p) => p.y)) - 32;
  const ancho =
    Math.max(...g.pasos.map((p) => p.x + medir(p).width)) + 32 - izq;
  const alto =
    Math.max(...g.pasos.map((p) => p.y + medir(p).height)) + 32 - arriba;
  const k = Math.min(168 / ancho, 104 / alto);
  const x = (180 - ancho * k) / 2 - izq * k,
    y = (116 - alto * k) / 2 - arriba * k;
  useLayoutEffect(() => {
    const zona = lienzo();
    if (!zona) return;
    const actualizar = () =>
      encaja(
        zona.clientWidth < 740 ||
          (ancho * zoom <= zona.clientWidth &&
            alto * zoom <= zona.clientHeight),
      );
    const resize = new ResizeObserver(actualizar);
    resize.observe(zona);
    actualizar();
    return () => resize.disconnect();
  }, [ancho, alto, zoom]);
  useLayoutEffect(() => {
    const zona = lienzo();
    if (!zona || !abierto) return;
    function ajustar() {
      if (!zona || !marco.current) return;
      const atributos = {
        x: x + ((zona.scrollLeft - mx) * k) / zoom,
        y: y + ((zona.scrollTop - my) * k) / zoom,
        width: (zona.clientWidth * k) / zoom,
        height: (zona.clientHeight * k) / zoom,
      };
      for (const [a, n] of Object.entries(atributos))
        marco.current.setAttribute(a, String(n));
    }
    const observer = new ResizeObserver(ajustar);
    observer.observe(zona);
    zona.addEventListener("scroll", ajustar);
    ajustar();
    return () => {
      observer.disconnect();
      zona.removeEventListener("scroll", ajustar);
    };
  }, [zoom, mx, my, abierto, k, x, y]);
  function enfocar(e: React.PointerEvent<SVGSVGElement>) {
    const zona = lienzo();
    if (!zona) return;
    const r = e.currentTarget.getBoundingClientRect();
    zona.scrollTo({
      left:
        mx +
        ((((e.clientX - r.left) * 180) / r.width - x) / k) * zoom -
        zona.clientWidth / 2,
      top:
        my +
        ((((e.clientY - r.top) * 116) / r.height - y) / k) * zoom -
        zona.clientHeight / 2,
    });
  }
  return (
    <div className="minimapa" ref={contenedor}>
      <button aria-label={tr("Minimapa","Minimap")} title={tr("Minimapa","Minimap")} aria-expanded={abierto} onClick={() => abrir(!abierto)}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="M2 3h12v10H2zM5 6h5v4H5z" />
        </svg>
        <b>{tr("Minimapa","Minimap")}</b> <span aria-hidden="true">{abierto ? "−" : "+"}</span>
      </button>
      {abierto && (
        <svg
          className="mini-plano"
          viewBox="0 0 180 116"
          role="group"
          tabIndex={0}
          aria-label={tr("Desplazar el mapa con las flechas. Inicio vuelve a la ruta","Pan with the arrow keys. Home returns to the path")}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            enfocar(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) enfocar(e);
          }}
          onKeyDown={(e) => {
            const zona = lienzo();
            if (!zona) return;
            if (e.key === "Home") {
              e.preventDefault();
              volver();
              return;
            }
            if (
              !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                e.key,
              )
            )
              return;
            e.preventDefault();
            zona.scrollBy(
              (Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")) *
                zona.clientWidth *
                0.45,
              (Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")) *
                zona.clientHeight *
                0.45,
            );
          }}
        >
          <g transform={"translate(" + x + " " + y + ") scale(" + k + ")"}>
            {g.conexiones.map((c) => {
              const a = porId.get(c.desde)!,
                b = porId.get(c.hasta)!;
              const pts = rutaELK(disposicion, c.id, a, b)?.puntos ?? [
                centro(a, medir),
                centro(b, medir),
              ];
              return (
                <polyline
                  key={c.id}
                  fill="none"
                  points={pts.map((p) => p.x + "," + p.y).join(" ")}
                  stroke={activos.has(c.id) ? "#6248c7" : "#c0bacd"}
                  strokeWidth={1 / k}
                />
              );
            })}
            {g.pasos.map((p) => {
              const { width: w, height: h } = medir(p);
              const forma = {
                fill:
                  actual === p.id
                    ? "#5538ac"
                    : activos.has(p.id)
                      ? "#947ad6"
                      : p.tipo === "decision"
                        ? "#dfb472"
                        : p.tipo === "resultado"
                          ? "#6db296"
                          : "#c8c3d6",
                stroke: actual === p.id ? "#392879" : "none",
                strokeWidth: 1.4 / k,
              };
              return p.tipo === "decision" ? (
                <path
                  key={p.id}
                  {...forma}
                  d={
                    "M" +
                    (p.x + w / 2) +
                    " " +
                    p.y +
                    "l" +
                    w / 2 +
                    " " +
                    h / 2 +
                    " " +
                    -w / 2 +
                    " " +
                    h / 2 +
                    " " +
                    -w / 2 +
                    " " +
                    -h / 2 +
                    "Z"
                  }
                />
              ) : (
                <rect
                  key={p.id}
                  x={p.x}
                  y={p.y}
                  width={w}
                  height={h}
                  {...forma}
                  rx={2 / k}
                />
              );
            })}
          </g>
          <rect
            ref={marco}
            rx={2}
            fill="#735adc14"
            stroke="#593baf"
            strokeWidth="1.5"
          />
        </svg>
      )}
    </div>
  );
}

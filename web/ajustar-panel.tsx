import { t } from "./idioma";
import React, { useLayoutEffect, useRef, useState } from "react";

type ModoPanel = "ruta" | "proponer" | "paso";

function altoInicial(total: number, modo?: ModoPanel) {
  if (modo === "proponer") return Math.min(382, total * .58);
  if (modo === "ruta") return Math.min(332, total * .56);
  const medio = total * .37;
  // En móvil caben el nombre y el primer desplegable en 274 px. Dejar parte del dibujo a la vista.
  if (modo === "paso") return Math.max(medio, Math.min(274, total * .56));
  return medio;
}

export function AjustarPanel({ modo }: { modo?: ModoPanel }) {
  const borde = useRef<HTMLDivElement>(null);
  const [medida, medir] = useState({ horizontal: false, min: 0, max: 0, valor: 0 });
  const arrastre = useRef<number | null>(null);
  const cambiar = useRef<(n: number, guardar: boolean) => void>(() => {});

  useLayoutEffect(() => {
    const mesa = borde.current!.parentElement!;
    const nivel = mesa.parentElement!;
    const pantalla = window.matchMedia("(max-width: 800px)");
    function medirMesa() {
      const horizontal = pantalla.matches;
      const total = horizontal ? mesa.clientHeight : mesa.clientWidth;
      const min = Math.min(horizontal ? 110 : 220, Math.round(total * .4));
      const max = Math.max(min, Math.floor(total * .67));
      const clave = horizontal ? "filum.panel.alto" : "filum.panel.ancho";
      const inicial = horizontal ? altoInicial(total, modo) : Math.min(335, Math.max(245, innerWidth * .23));
      let preferida: number;
      try { preferida = Number(localStorage.getItem(clave)); } catch { preferida = 0; }
      cambiar.current = (n, guardar) => {
        const valor = Math.min(max, Math.max(min, Math.round(n)));
        nivel.style.setProperty("--medida-panel", valor + "px");
        medir({ horizontal, min, max, valor });
        if (guardar) try { localStorage.setItem(clave, String(valor)); } catch {}
      };
      cambiar.current(preferida > 0 && Number.isFinite(preferida) ? preferida : inicial, false);
    }
    function tamano(e:Event) {
      const factor=(e as CustomEvent<number>).detail;
      if(pantalla.matches) cambiar.current(mesa.clientHeight*factor,true);
    }
    mesa.addEventListener("tamano-panel",tamano);
    const observador = new ResizeObserver(medirMesa);
    observador.observe(mesa);
    pantalla.addEventListener("change", medirMesa);
    medirMesa();
    return () => {
      mesa.removeEventListener("tamano-panel",tamano);
      observador.disconnect();
      pantalla.removeEventListener("change", medirMesa);
      nivel.style.removeProperty("--medida-panel");
    };
  }, [modo]);

  return <div ref={borde} className="ajustar-panel" role="separator" tabIndex={0}
    aria-label={t("Tamaño del panel de detalles", "Details panel size")} aria-controls="detalles-diseno"
    aria-orientation={medida.horizontal ? "horizontal" : "vertical"}
    aria-valuemin={medida.min} aria-valuemax={medida.max} aria-valuenow={medida.valor}
    aria-valuetext={medida.valor + t(" píxeles", " pixels")}
    onPointerDown={e => {
      if (e.button !== 0) return;
      const r = e.currentTarget.nextElementSibling!.getBoundingClientRect();
      arrastre.current = medida.horizontal ? r.height + e.clientY : r.width + e.clientX;
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      if (arrastre.current !== null && e.currentTarget.hasPointerCapture(e.pointerId))
        cambiar.current(arrastre.current - (medida.horizontal ? e.clientY : e.clientX), true);
    }}
    onLostPointerCapture={() => { arrastre.current = null; }}
    onKeyDown={e => {
      const aumentar = medida.horizontal ? "ArrowUp" : "ArrowLeft";
      const reducir = medida.horizontal ? "ArrowDown" : "ArrowRight";
      const valor = { [aumentar]: medida.valor + 16, [reducir]: medida.valor - 16, Home: medida.min, End: medida.max }[e.key];
      if (valor === undefined) return;
      e.preventDefault();
      cambiar.current(valor, true);
    }} />;
}

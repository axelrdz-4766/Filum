// SPDX-License-Identifier: LicenseRef-Filum-Sustainable-Use-1.0
type Punto = { left: number; top: number };
type Caja = Punto & { right: number; bottom: number };

function limitar(x: number, min: number, max: number) {
  return Math.min(max, Math.max(min, x));
}

function espaciosOcupados(zona: Element) {
  const editor = zona.closest(".editor-nivel");
  return Array.from(
    editor?.querySelectorAll(".herramientas, .minimapa, .zoom, .ultimo-cambio, .aviso-comparacion") ?? [],
    el => el.getBoundingClientRect(),
  ).filter(r => r.width && r.height);
}

// Cortar el papel con los rectángulos reales deja varias opciones. Un dibujo
// alto puede caber al lado del minimapa, uno ancho cabe mejor encima de él.
export function espacioPara(zona: Element, ancho: number, alto: number, centrar=false) {
  const origen = zona.getBoundingClientRect();
  const papel = {left:0,top:0,right:zona.clientWidth,bottom:zona.clientHeight};
  let libres = [papel];
  for (const control of espaciosOcupados(zona)) {
    const left = control.left - origen.left, right = control.right - origen.left;
    const top = control.top - origen.top, bottom = control.bottom - origen.top;
    libres = libres.flatMap(r => {
      if (left >= r.right || right <= r.left || top >= r.bottom || bottom <= r.top) return [r];
      return [{...r, right:left}, {...r, left:right}, {...r, bottom:top}, {...r, top:bottom}]
        .filter(c => c.right-c.left >= 40 && c.bottom-c.top >= 40);
    });
  }
  const centro = papel.right / 2;
  if (centrar) {
    // «Ver todo» mantiene el eje del dibujo en la mitad del papel.
    const simetricos = libres.flatMap(r=>{
      const radio = Math.min(centro-r.left,r.right-centro);
      return radio>=20 ? [{...r,left:centro-radio,right:centro+radio}] : [];
    });
    if (simetricos.length) libres = simetricos;
  }
  const medir = (r: Caja) => {
    const w = r.right-r.left, h = r.bottom-r.top;
    const aire = Math.min(18, w/10, h/10);
    return {
      x:(r.left+r.right)/2, y:(r.top+r.bottom)/2, area:w*h,
      escala:Math.max(.01, Math.min(1,(w-2*aire)/ancho,(h-2*aire)/alto)),
    };
  };
  return libres.map(medir).sort((a,b)=>b.escala-a.escala || b.area-a.area)[0] ?? medir(papel);
}

// El panel ya permite elegir una salida sin desplazar el papel. Conservar
// la cámara si se pueden ver juntos la pregunta, los pasos y el resultado.
export function tramoVisible(zona: Element, pasos: string[]): boolean {
  const area = zona.getBoundingClientRect();
  const controles = espaciosOcupados(zona);
  const pendientes = new Set(pasos);
  for (const nodo of Array.from(
    zona.querySelectorAll<HTMLElement>(".nodo[data-paso]"),
  )) {
    if (!pendientes.delete(nodo.dataset.paso!)) continue;
    const r = nodo.getBoundingClientRect();
    if (
      !r.width ||
      !r.height ||
      r.left < area.left ||
      r.right > area.left + zona.clientWidth ||
      r.top < area.top ||
      r.bottom > area.top + zona.clientHeight ||
      controles.some(
        (c) =>
          r.left < c.right &&
          r.right > c.left &&
          r.top < c.bottom &&
          r.bottom > c.top,
      )
    )
      return false;
    if (!pendientes.size) return true;
  }
  return false;
}

// Coordenadas de pantalla en píxeles CSS, antes de restar el desplazamiento.
// El minimapa ocupa la esquina superior derecha y el zoom la inferior izquierda.
// Solo hay que probar otro desplazamiento horizontal al cruzar uno de sus bordes.
export function encuadreRecorrido(
  zona: Element,
  paso: Caja,
  salidas: Caja[],
): Punto & { salto: boolean } {
  const ancho = zona.clientWidth,
    alto = zona.clientHeight;
  const origen = zona.getBoundingClientRect();
  const papel = zona.closest(".papel");
  const mini = papel?.querySelector(".minimapa")?.getBoundingClientRect();
  const zoom = papel?.querySelector(".zoom")?.getBoundingClientRect();
  const centro = {
    left: (paso.left + paso.right - ancho) / 2,
    top: (paso.top + paso.bottom - alto) / 2,
  };
  const actual = { left: zona.scrollLeft, top: zona.scrollTop };

  function encajar(cajas: Caja[], referencia: Punto, aire: number) {
    let minimo = -Infinity,
      maximo = Infinity;
    const laterales = new Set<number>();
    for (const caja of cajas) {
      minimo = Math.max(minimo, Math.ceil(caja.right - ancho + aire));
      maximo = Math.min(maximo, Math.floor(caja.left - aire));
      if (minimo > maximo) return;
      if (mini)
        laterales.add(Math.ceil(caja.right - (mini.left - origen.left) + aire));
      if (zoom)
        laterales.add(
          Math.floor(caja.left - (zoom.right - origen.left) - aire),
        );
    }
    laterales.add(limitar(referencia.left, minimo, maximo));
    let mejor: Punto | undefined;
    let distancia = Infinity;
    for (const left of laterales) {
      if (left < minimo || left > maximo) continue;
      let desde = -Infinity,
        hasta = Infinity;
      for (const caja of cajas) {
        const bajoMapa =
          mini && caja.right - left + aire > mini.left - origen.left;
        const sobreZoom =
          zoom && caja.left - left - aire < zoom.right - origen.left;
        const arriba = bajoMapa ? mini.bottom - origen.top : 0;
        const abajo = sobreZoom ? zoom.top - origen.top : alto;
        desde = Math.max(desde, Math.ceil(caja.bottom - abajo + aire));
        hasta = Math.min(hasta, Math.floor(caja.top - arriba - aire));
        if (desde > hasta) break;
      }
      if (desde > hasta) continue;
      const top = limitar(referencia.top, desde, hasta);
      const coste = Math.hypot(left - referencia.left, top - referencia.top);
      if (coste < distancia) {
        mejor = { left, top };
        distancia = coste;
      }
      if (coste === 0) break;
    }
    return mejor;
  }
  const grupo = [paso, ...salidas];
  // Si ni siquiera se solapan las vistas, no hay un punto de referencia
  // que seguir durante un barrido. Llegar al nuevo paso por el centro.
  const salto =
    Math.abs(centro.left - actual.left) > ancho ||
    Math.abs(centro.top - actual.top) > alto;
  const origenDeseado = salto ? centro : actual;
  const vista =
    encajar(grupo, origenDeseado, 12) ??
    encajar(grupo, origenDeseado, 4) ??
    encajar([paso], centro, 6) ??
    encajar([paso], centro, 1) ??
    centro;
  return { ...vista, salto };
}

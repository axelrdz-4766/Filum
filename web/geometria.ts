import type { Paso } from "./beta";
export const W = 174,
  H = 92;
const normal = { width: W, height: H };
const cache = new WeakMap<
  Paso,
  { nombre: string; fuenteLista: boolean; medida: typeof normal }
>();
let sonda: HTMLSpanElement | undefined;

// Muchas conexiones comparten extremos. Una sola lectura de la fuente por tamaño y turno.
const tipografia = new Map<number,boolean>();
export function fuenteManuscrita(px:number) {
  const disponible = tipografia.get(px);
  if (disponible !== undefined) return disponible;
  if (!tipografia.size) queueMicrotask(() => tipografia.clear());
  const lista = document.fonts.check(px+'px "Filum Manuscrita"');
  tipografia.set(px, lista);
  return lista;
}

// Usa la misma tipografía y anchura de línea que el rótulo visible.
export function medida(p: Paso) {
  if (p.tipo !== "decision") return normal;
  const fuenteLista = fuenteManuscrita(18);
  const previa = cache.get(p);
  if (previa?.nombre === p.nombre && previa.fuenteLista === fuenteLista)
    return previa.medida;
  if (!sonda) {
    sonda = document.createElement("span");
    sonda.className = "medidor-decision";
    sonda.setAttribute("aria-hidden", "true");
    document.body.append(sonda);
  }
  sonda.textContent = p.nombre;
  sonda.style.width = "max-content";
  const natural = sonda.offsetWidth;
  const caja = Math.min(320, natural, Math.ceil(Math.sqrt(natural * 50)));
  const width = Math.max(W, Math.ceil(caja / 0.52));
  sonda.style.width = width * 0.52 + "px";
  const height = Math.max(H, Math.ceil((sonda.offsetHeight + 6) / 0.44));
  const resultado = { width, height };
  cache.set(p, { nombre: p.nombre, fuenteLista, medida: resultado });
  return resultado;
}
export function centro(p: Paso, medir = medida) {
  const { width, height } = medir(p);
  return { x: p.x + width / 2, y: p.y + height / 2 };
}
export function tramo(a: Paso, b: Paso, medir = medida) {
  const inicio = centro(a, medir),
    fin = centro(b, medir);
  const dx = fin.x - inicio.x,
    dy = fin.y - inicio.y;
  const borde = (p: Paso) => {
    const { width, height } = medir(p);
    const x = (2 * Math.abs(dx)) / width,
      y = (2 * Math.abs(dy)) / height;
    return 1 / ((p.tipo === "decision" ? x + y : Math.max(x, y)) || 1);
  };
  let origen = borde(a),
    destino = borde(b);
  if (origen + destino >= 1) {
    origen = Math.min(0.45, origen);
    destino = Math.min(0.45, destino);
  }
  return {
    x: inicio.x + dx * origen,
    y: inicio.y + dy * origen,
    dx: dx * (1 - origen - destino),
    dy: dy * (1 - origen - destino),
  };
}

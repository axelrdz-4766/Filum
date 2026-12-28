import React, {
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { Grafo, Paso, Propuesta } from "./beta";
import { iguales, indice } from "./intervencion";
import { reducir } from "./movimiento";
import { desviarParalelas,rutaELK,type Disposicion } from "./disposicion-mapa";
import { centro, medida, tramo } from "./geometria";

type Punto = { x: number; y: number };
type Gesto = {
  id: string;
  tipo: "crear" | "conectar" | "señalar" | "mover" | "retirar";
  puntos: Punto[];
};
const reposo = 65,
  llegada = 175;
const distancia=(p:Punto[])=>p.slice(1).reduce((s,v,i)=>s+Math.hypot(v.x-p[i].x,v.y-p[i].y),0);

const duracion = (g: Gesto) =>
  llegada + (g.tipo === "señalar" || g.tipo === "retirar" ? 200 : Math.min(1350,Math.max(405,275+distancia(g.puntos)*.6))) + reposo;

function contorno(p: Paso, medir = medida) {
  const { x, y } = p,
    m = centro(p, medir),
    { width: W, height: H } = medir(p);
  return p.tipo === "decision"
    ? [
        { x: m.x, y },
        { x: x + W, y: m.y },
        { x: m.x, y: y + H },
        { x, y: m.y },
        { x: m.x, y },
      ]
    : [
        { x, y },
        { x: x + W, y },
        { x: x + W, y: y + H },
        { x, y: y + H },
        { x, y },
      ];
}
function gestos(p: Propuesta, seleccion: string | null, medir = medida, disposicion?:Disposicion) {
  const antes = indice(p.base),
    despues = indice(p.resultado);
  const relacionados = new Set([seleccion]);
  for (const c of [...p.base.conexiones, ...p.resultado.conexiones])
    if ([c.id, c.desde, c.hasta].includes(seleccion ?? ""))
      for (const id of [c.id, c.desde, c.hasta]) relacionados.add(id);
  const pasosAntes = new Map(p.base.pasos.map((v) => [v.id, v]));
  const pasosDespues = new Map(p.resultado.pasos.map((v) => [v.id, v]));
  const rutasAntes=desviarParalelas(p.base,medir);
  const rutasDespues=desviarParalelas(p.resultado,medir);
  const lista: Gesto[] = [];
  for (const id of new Set([...despues.keys(), ...antes.keys()])) {
    const a = antes.get(id),
      b = despues.get(id),
      e = b ?? a!;
    if (iguales(a, b)) continue;
    if ("nombre" in e) {
      const m = centro(e,medir);
      if (!a) lista.push({ id, tipo: "crear", puntos: contorno(e, medir) });
      else if (b && "nombre" in a && (a.x !== e.x || a.y !== e.y))
        lista.push({ id, tipo: "mover", puntos: [centro(a,medir), m] });
      else
        lista.push({
          id,
          tipo: b ? "señalar" : "retirar",
          puntos: [
            { x: m.x - 22, y: m.y + 14 },
            { x: m.x + 22, y: m.y + 14 },
          ],
        });
    } else {
      const mapa = b ? pasosDespues : pasosAntes;
      const t = tramo(mapa.get(e.desde)!, mapa.get(e.hasta)!, medir);
      const inicio = { x: t.x, y: t.y },
        fin = { x: t.x + t.dx, y: t.y + t.dy };
      lista.push({
        id,
        tipo: !b ? "retirar" : a ? "señalar" : "conectar",
        puntos: rutaELK(disposicion,e.id,mapa.get(e.desde)!,mapa.get(e.hasta)!)?.puntos ?? (b ? rutasDespues : rutasAntes).get(e.id)?.puntos ?? [inicio, fin],
      });
    }
  }
  lista.sort(
    (a, b) => Number(relacionados.has(b.id)) - Number(relacionados.has(a.id)),
  );
  // Traza cada flecha nueva en cuanto ambos extremos estén en el papel.
  const orden = new Map(lista.map((g, i) => [g.id, i]));
  const creados = new Map(
    lista
      .filter((g) => g.tipo === "crear")
      .map((g) => [g.id, orden.get(g.id)!]),
  );
  for (const c of p.resultado.conexiones) {
    if (antes.has(c.id)) continue;
    const ultimo = Math.max(
      creados.get(c.desde) ?? -1,
      creados.get(c.hasta) ?? -1,
    );
    if (ultimo >= 0) orden.set(c.id, ultimo + 0.5);
  }
  return lista.sort((a, b) => orden.get(a.id)! - orden.get(b.id)!);
}

type Secuencia = {
  cambio: Propuesta;
  lista: Gesto[];
  documento: string;
  origen: Punto;
  reducido: boolean;
};
let actual: Secuencia | null = null;
const pendientes: Secuencia[] = [];
const oyentes = new Set<() => void>();
function publicar(v: Secuencia | null) {
  actual = v;
  for (const fn of oyentes) fn();
}
const suscribir = (fn: () => void) => {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
};
export function terminarTrazo() {
  pendientes.length = 0;
  if (actual) publicar(null);
}
export function dibujarCambio(
  documento: string,
  p: Propuesta,
  seleccion: string | null,
  medir = medida,
  disposicion?: Disposicion,
) {
  const lista = gestos(p, seleccion, medir,disposicion);
  if (!lista.length) return;
  const elegido = p.base.pasos.find((v) => v.id === seleccion);
  const primero = lista[0].puntos[0];
  const origen = elegido
    ? centro(elegido,medir)
    : { x: primero.x + 12, y: primero.y - 8 };
  const secuencia = {
    cambio: p,
    lista,
    documento,
    origen,
    reducido: reducir(),
  };
  if (actual?.documento === documento) pendientes.push(secuencia);
  else publicar(secuencia);
}
export function ubicarCambio(p: Propuesta, seleccion: string | null) {
  return gestos(p, seleccion)[0]?.puntos[0];
}

// Cada fotograma modifica solo el trazo y el cursor. El grafo visible avanza por gesto.
function suscribirVisibilidad(fn: () => void) {
  document.addEventListener("visibilitychange", fn);
  return () => document.removeEventListener("visibilitychange", fn);
}
export function useTrazo(id?: string) {
  const evento = useSyncExternalStore(suscribir, () => actual);
  const s = evento?.documento === id ? evento : null;
  const [turno, setTurno] = useState({ id: "", indice: 0 });
  const i = s && turno.id === s.cambio.id ? turno.indice : 0;
  const visible = useSyncExternalStore(
    suscribirVisibilidad,
    () => !document.hidden,
  );
  const inicio = useMemo(() => performance.now(), [s, i, visible]);
  useLayoutEffect(() => {
    if (!s || !visible) return;
    const finalizar = () => {
      if (actual === s) terminarTrazo();
    };
    const limpiarAlEditar = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest("#save,.zoom")))
        finalizar();
    };
    window.addEventListener("filum-movimiento", finalizar);
    document.addEventListener("pointerdown", limpiarAlEditar, true);
    document.addEventListener("keydown", limpiarAlEditar, true);
    const temporizador = setTimeout(
      () => {
        if (actual !== s) return;
        if (s.reducido || i + 1 === s.lista.length)
          publicar(pendientes.shift() ?? null);
        else setTurno({ id: s.cambio.id, indice: i + 1 });
      },
      s.reducido ? 1600 : duracion(s.lista[i]),
    );
    return () => {
      clearTimeout(temporizador);
      window.removeEventListener("filum-movimiento", finalizar);
      document.removeEventListener("pointerdown", limpiarAlEditar, true);
      document.removeEventListener("keydown", limpiarAlEditar, true);
    };
  }, [s, i, visible]);
  return s ? { s, i, inicio } : null;
}
type Trazo = NonNullable<ReturnType<typeof useTrazo>>;
export function grafoVisible({ s, i }: Trazo): Grafo {
  const hechos = new Set(s.lista.slice(0, i).map((g) => g.id));
  function visibles<T extends { id: string }>(a: T[], b: T[]) {
    return [
      ...a.filter((e) => !hechos.has(e.id)),
      ...b.filter((e) => hechos.has(e.id)),
    ];
  }
  const pasos = visibles(s.cambio.base.pasos, s.cambio.resultado.pasos);
  const ids = new Set(pasos.map((p) => p.id));
  return {
    pasos,
    conexiones: visibles(
      s.cambio.base.conexiones,
      s.cambio.resultado.conexiones,
    ).filter((c) => ids.has(c.desde) && ids.has(c.hasta)),
  };
}

export function Lapiz({ trazo, zoom }: { trazo: Trazo; zoom: number }) {
  const linea = useRef<SVGPathElement>(null),
    cursor = useRef<SVGGElement>(null),
    cuerpo = useRef<SVGGElement>(null);
  const { s, i, inicio } = trazo,
    autor = (s.cambio.agente || "Codex").slice(0,22),
    ancho = Math.max(45, 14 + autor.length*6.8),
    g = s.lista[i],
    primero = g.puntos[0];
  useLayoutEffect(() => {
    const path = linea.current!,
      plumilla = cursor.current!,
      lapiz = cuerpo.current!;
    const largo = path.getTotalLength();
    path.style.strokeDasharray = String(largo);
    const anterior = i ? s.lista[i - 1].puntos.at(-1)! : s.origen;
    const total=duracion(g);
    let raf = 0;
    function pintar(t: number) {
      const tiempo = t - inicio,
        tramo = Math.min(
          1,
          Math.max(0, (tiempo - llegada) / (total - llegada - reposo)),
        );
      const avance = tramo * tramo * (3 - 2 * tramo);
      const entrada = Math.min(1, Math.max(0, tiempo / llegada)),
        mezcla = 1 - (1 - entrada) ** 3;
      const punto =
        entrada < 1
          ? {
              x: anterior.x + (primero.x - anterior.x) * mezcla,
              y: anterior.y + (primero.y - anterior.y) * mezcla,
            }
          : path.getPointAtLength(largo * avance);
      path.style.strokeDashoffset = String(largo * (1 - avance));
      plumilla.setAttribute("transform", `translate(${punto.x} ${punto.y})`);
      const levantar = Math.max(
        0,
        Math.min(1, (tiempo - total + reposo) / reposo),
      );
      lapiz.setAttribute(
        "transform",
        `rotate(${-9 * (1 - entrada + levantar)})`,
      );
      if (tiempo < total) raf = requestAnimationFrame(pintar);
    }
    pintar(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [s, g, i, inicio, primero]);
  return (
    <svg
      aria-hidden="true"
      className="trazo-codex"
      data-gesto={g.tipo}
      data-elemento={g.id}
    >
      <path
        ref={linea}
        d={g.puntos.map((p, i) => (i ? "L" : "M") + p.x + " " + p.y).join(" ")}
        fill="none"
        stroke={g.tipo === "retirar" ? "#945764" : "#79659e"}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g ref={cursor} className="punta-codex">
        <g transform={`scale(${1 / zoom})`}>
          <g
            ref={cuerpo}
            stroke="#473957"
            strokeWidth="1.15"
            strokeLinejoin="round"
          >
            <path
              d="M0 0 2-9 15-22Q18-25 21-22L23-20Q25-18 22-15L9-2Z"
              fill="#c3b4eb"
            />
            <path d="m0 0 2-9 7 7z" fill="#ffe3b8" />
            <path d="m0 0 1-4 3 3z" fill="#433848" />
            <path d="m14-21 6-5q2-1 4 1l2 2q2 2 0 4l-5 5z" fill="#edc4ca" />
            <path d="m13-20 3-3 8 8-3 3z" fill="#f1ebfa" />
            <path d="m6-8 9-9" stroke="#f8f3ff" strokeWidth="1.5" />
          </g>
          <g transform="translate(17 3)">
            <rect width={ancho} height="19" rx="7" fill="#584672" />
            <text
              x={ancho/2}
              y="13.3"
              textAnchor="middle"
              fill="white"
              fontSize="11"
              fontWeight="600"
              fontFamily="system-ui"
            >
              {autor}
            </text>
          </g>
        </g>
      </g>
    </svg>
  );
}

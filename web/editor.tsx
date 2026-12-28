import { t } from "./idioma";
import { RutaManual, hijosDe } from "./subflujos";
import {marcasDePrueba, tonoDeMarca, nombreDeMarca} from "./evidencia";
import { inicioEjemplo } from "./ejemplo";
import { analizarVuelta } from "./vueltas";
import { Contorno, Hilo } from "./tinta";
import { compartirRuta, destacarRutas, firmaDeRuta, type Referencia } from "./comparar-recorrido";
import { cerrarInspeccion } from "./inspeccion";
import { animarPortada, esperaPortada, priorizar } from "./mapa";
import { AjustarPanel } from "./ajustar-panel";
import { DetallesPaso } from "./detalles-paso";
import { flushSync } from "react-dom";
import { Herramientas, herramientas, type Herramienta } from "./herramientas";
import { decidir, sincronizar } from "./compartir";
import { anotarEdicion, revertir } from "./intervencion";
import { aviso, tarea, type Grafo } from "./beta";
import React, { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw,
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import {
  cambio,
  doc,
  el,
  type Paso,
  type Conexion,
  type Documento,
} from "./beta";

import {
  Lapiz,
  useTrazo,
  grafoVisible,
  ubicarCambio,
  terminarTrazo,
} from "./lapiz";
import { W, H, medida, tramo } from "./geometria";
import {
  abrirVista, capa, cambiarCapa, observada, prepararEdicion, conflictos,
  buscar,
  camino,
  canonica,
  claveVista, claveDeVista, manual,
  consulta,
  ficha,
  guardarNivel,
  idTrazo,
  proyeccion,
  vistaDocumento,
  type Camino,
  type Mapa,
} from "./mapa";
import { cambios, compararGrafos } from "./diseno-local";
import { proyectarRevision } from "./comparar-contrato";
import { Historial } from "./historial";
import { PanelContratos, Formulario as FormularioContrato } from "./contrato-panel";
import { origenSeleccionado } from "./contratos";
import { FichaMapa, InspectorMapa, LecturaAccion, NavegacionMapa } from "./mapa-panel";
import { esNodoResponsabilidad, responsabilidad } from "./grafo-mapa";
import { enfocar } from "./movimiento";
import { encuadreRecorrido, espacioPara, tramoVisible } from "./encuadre-recorrido";
import { Minimapa } from "./minimapa";
import { trazar, type RutaActiva } from "./ruta-activa";
import { desviarParalelas, medidaMapa, rutaELK, useDisposicion, type Disposicion } from "./disposicion-mapa";
import { RecorridoMapa, InicioRecorrido, entradas, salidasDelPaso, secuencias, type Visita } from "./recorrido-mapa";
let root: ReturnType<typeof createRoot> | undefined;
export let grupo = new Set<string>();
export let seleccion: string | null = null;
// Sólo la vista compartida, nunca el documento serializado.
export let recorridoCompartido:ReturnType<typeof compartirRuta>;
function seleccionar(ids: Iterable<string>) {
  grupo = new Set(ids);
  seleccion = grupo.size === 1 ? (grupo.values().next().value ?? null) : null;
}
const limite = 20000; // Coordenada máxima del formato .filum
const enPizarra = (n: number) => Math.min(limite, Math.max(0, Math.round(n)));
let documentoAbierto: Documento | null = null;
let apertura = 0;
type Encuadre = { left: number; top: number };
type Camara = { zoom: number; encuadre: Encuadre | null; scroll: Encuadre };
const camaras = new Map<string, Camara>();
const selecciones = new Map<string, Set<string>>();
let vistaId = "";
let encuadrarPaso: string | undefined;
type Tramo={accion_id:string,relaciones:string[]};
export let ramaResaltada: {accion_id:string, pasos:string[], relaciones:string[],tramos?:Tramo[]} | undefined;
let guiaMcp="MCP";
let encuadrarRama = false;
function borrarResaltado() {
  ramaResaltada = undefined;
  encuadrarRama = false;
}
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && ramaResaltada && !document.querySelector("dialog[open]")) {
    borrarResaltado();
    pintarEditor();
    sincronizar();
  }
});
export function pintarEditor() {
  if (!doc) return;
  const d = vistaDocumento(doc);
  if (doc !== documentoAbierto) {
    borrarResaltado();
    recorridoCompartido=undefined;
    documentoAbierto = doc;
    apertura++;
    camaras.clear();
    selecciones.clear();
    encuadrarPaso = undefined;
    seleccionar([]);
  } else if (vistaId !== claveVista() && !encuadrarPaso && !encuadrarRama) {
    seleccionar(selecciones.get(claveVista()) ?? []);
  }
  vistaId = claveVista();
  if (grupo.size) {
    const existentes = new Set([...d.pasos, ...d.conexiones].map((e) => e.id));
    seleccionar([...grupo].filter((id) => existentes.has(id)));
  }
  root ??= createRoot(el("espacio"));
  root.render(
    <div className="vista-editor">
      <Historial key={doc.id} documento={doc} />
      {manual ? <RutaManual d={doc} actual={manual} ir={(id,paso)=>navegar(null,paso,undefined,id)}
        deshacer={()=>{
          if (!doc || !manual || interiores().length) return;
          const {padre,paso}=manual;
          doc.subflujos=doc.subflujos?.filter(s=>s!==manual);
          cambio(false);
          navegar(null,paso,undefined,padre);
        }}/> : doc.mapa && (
        <NavegacionMapa
          mapa={doc.mapa}
          camino={camino}
          consulta={consulta}
          navegar={navegar}
          buscar={buscarEnMapa}
        />
      )}
      <div className="editor-nivel">
        <Editor
          key={JSON.stringify([apertura, vistaId])}
          diseno={d}
          mapa={doc.mapa}
          vista={vistaId}
        />
      </div>
    </div>,
  );
}
export function navegar(destino: Camino, id?: string | null, iluminar?: {guia?:string,accion:string, relaciones:string[],tramos?:Tramo[]}, interior?:string) {
  cerrarInspeccion();
  borrarResaltado();
  if (!doc) return;
  if(iluminar && capa!=="actual")cambiarCapa("actual");
  const anterior = claveVista();
  if (interior && !doc.subflujos?.some(s=>s.id===interior)) return;
  if (anterior !== claveDeVista(destino, interior)) {
    recorridoCompartido=undefined;
    encuadrarPaso = undefined;
    const camara = camaras.get(anterior);
    const zona = document.querySelector(".editor-nivel .papel .scroll");
    if (camara && zona)
      camara.scroll = { left: zona.scrollLeft, top: zona.scrollTop };
    terminarTrazo();
    selecciones.set(anterior, grupo);
    abrirVista(doc, destino,false,interior);
  }
  if (id) {
    encuadrarPaso = id;
    seleccionar([id]);
  } else if (id === null) {
    encuadrarPaso = undefined;
    selecciones.delete(claveVista());
    seleccionar([]);
  }
  if (iluminar && destino?.at(-1) === iluminar.accion) {
    const vista = vistaDocumento(doc);
    const porId = new Map(vista.conexiones.map(c => [c.id,c]));
    const enlaces = iluminar.relaciones.flatMap(r => porId.get("mapa:relacion:" + r) ?? []);
    if (enlaces.length === iluminar.relaciones.length) {
      // Abrir una acción sin indicar una rama destaca su entrada y conserva las alternativas.
      const ficha=doc.mapa?.acciones[iluminar.accion];
      const entrada=!id && !enlaces.length && ficha?.flujo && proyeccion?.inicio
        ? trazar(vista,ficha,proyeccion.inicio,undefined,true) : undefined;
      const pasos = enlaces.length ? [...new Set(enlaces.flatMap(c => [c.desde,c.hasta]))]
        : id ? [id] : entrada?.pasos ?? vista.pasos.map(p=>p.id);
      const relaciones = entrada ? entrada.flechas.map(c=>c.slice("mapa:relacion:".length)) : iluminar.relaciones;
      guiaMcp=iluminar.guia||"MCP";
      ramaResaltada = {accion_id:iluminar.accion, pasos, relaciones,tramos:iluminar.tramos};
      encuadrarRama = true;
      encuadrarPaso = undefined;
    }
  }
  pintarEditor();
  sincronizar();
  if(destino?.length && anterior!==claveVista())void priorizar(destino.at(-1)!);
}
function interiores() {
  return doc && camino===null ? hijosDe(doc,manual?.id) : [];
}
export function abrirSubflujo(paso:string|null) {
  if (!doc || camino!==null) return;
  if (paso===null) {
    if (manual) navegar(null,manual.paso,undefined,manual.padre);
    return;
  }
  const d=vistaDocumento(doc);
  if (d.pendiente || !d.pasos.some(p=>p.id===paso)) return;
  let interior=interiores().find(s=>s.paso===paso);
  if (!interior) {
    interior={id:crypto.randomUUID(),padre:manual?.id,paso,dibujo:{pasos:[],conexiones:[]}};
    (doc.subflujos??=[]).push(interior);
    doc.formato=10;
    cambio(false);
  }
  navegar(null,undefined,undefined,interior.id);
}
function buscarEnMapa(texto: string) {
  buscar(texto);
  pintarEditor();
  sincronizar();
}
void document.fonts.load('18px "Filum Manuscrita"').then(() => pintarEditor());
function elegirGrupo(ids: string[]) {
  if (!ramaResaltada && ids.length === grupo.size && ids.every((id) => grupo.has(id))) return;
  borrarResaltado();
  seleccionar(ids);
  sincronizar();
  pintarEditor();
}
function elegir(id: string | null) {
  elegirGrupo(id ? [id] : []);
}
function editar(fn: () => void,posicion=false) {
  if(!prepararEdicion(posicion))return;
  borrarResaltado();
  fn();
  if (doc) anotarEdicion(vistaDocumento(doc));
  guardarNivel();
  cambio();
  pintarEditor();
}
function quitar(d: Documento, ids: ReadonlySet<string>) {
  if (interiores().some(s=>ids.has(s.paso))) {
    aviso(t("Conserva la figura que contiene el subflujo.", "Keep the shape that contains the subflow."));
    return;
  }
  editar(()=>{
    d.pasos = d.pasos.filter((p) => !ids.has(p.id));
    d.conexiones = d.conexiones.filter(
      (c) => ![c.id, c.desde, c.hasta].some((id) => ids.has(id)),
    );
    seleccionar([]);
  });
}
function agregar(d: Documento, tipo: Paso["tipo"], x: number, y: number) {
  const p: Paso = {
    id: crypto.randomUUID(),
    tipo,
    nombre: tipo === "accion" ? t("Nueva acción", "New action") : t("Nueva decisión", "New decision"),
    x: enPizarra(x),
    y: enPizarra(y),
    regla: "",
    motivo: "",
    borrador: "",
    fuente: "",
  };
  editar(() => {
    d.pasos.push(p);
    seleccionar([p.id]);
  });
}
function Lienzo({
  d,
  soloLectura = false,
  comparando = false,
  modo = "seleccion",
  zoom = 1,
  margenX = 0,
  margenY = 0,
  colocar,
  tocarPaso,
  abrirAccion,
  guardarCamara,
  estructurado = false,
  disposicion,
  pasoGuiado, anticipo, regreso, elegirSalida, contraste,
  activos, marcas,
}: {
  d: Documento;
  soloLectura?: boolean;
  comparando?: boolean;
  modo?: Herramienta;
  zoom?: number;
  margenX?: number;
  margenY?: number;
  colocar?: (x: number, y: number) => void;
  tocarPaso?: (id: string) => void;
  abrirAccion?: (id: string) => void;
  guardarCamara?: (zona: HTMLDivElement) => void;
  estructurado?: boolean;
  disposicion?: Disposicion;
  pasoGuiado?: Visita;
  anticipo?: Visita;
  regreso?: Map<string, number>;
  contraste?: ReturnType<typeof destacarRutas>;
  elegirSalida?:(id:string)=>void;
  activos?: Set<string>;
  marcas?: ReturnType<typeof cambios>;
}) {
  const medir = estructurado ? medidaMapa : medida;
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  // Excalidraw restaura su cámara inicial de forma asíncrona después de entregar la API.
  const [escenaLista, setEscenaLista] = useState(false);
  type Punto = { x: number; y: number };
  type Gesto = { puntero: number; inicio: Punto } & (
    | { tipo: "marco"; origen: Punto }
    | { tipo: "mover"; id: string; posiciones: Map<string, Punto> }
  );
  const gesto = useRef<Gesto | null>(null);
  const ultimoToque = useRef<{id: string; x: number; y: number; tiempo: number} | null>(null);
  const [marco, setMarco] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  function punto(e: React.PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  }
  function rectangulo(a: Punto, b: Punto) {
    return {
      left: Math.min(a.x, b.x),
      top: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    };
  }
  function empezar(e: React.PointerEvent<HTMLDivElement>) {
    if (soloLectura || modo !== "seleccion" || e.button !== 0 || !e.isPrimary)
      return;
    const previo = ultimoToque.current;
    ultimoToque.current = null;
    if (estructurado && previo && performance.now() - previo.tiempo < 380 &&
        Math.hypot(e.clientX - previo.x, e.clientY - previo.y) < 4) {
      abrirAccion?.(previo.id);
      return;
    }
    const objetivo = (e.target as Element).closest<HTMLElement>(
      "[data-paso],[data-conexion]",
    );
    const tocado = objetivo?.dataset.paso ?? objetivo?.dataset.conexion;
    const inicio = { x: e.clientX, y: e.clientY };
    if (tocado) {
      if (!grupo.has(tocado)) elegir(tocado);
      const posiciones = new Map(
        d.pasos
          .filter((p) => grupo.has(p.id))
          .map((p) => [p.id, { x: p.x, y: p.y }]),
      );
      gesto.current = {
        tipo: "mover",
        id: tocado,
        puntero: e.pointerId,
        inicio,
        posiciones,
      };
    } else {
      e.currentTarget.parentElement?.focus({ preventScroll: true });
      gesto.current = {
        tipo: "marco",
        origen: punto(e),
        puntero: e.pointerId,
        inicio,
      };
    }
    (objetivo ?? e.currentTarget).setPointerCapture(e.pointerId);
  }
  function continuar(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || e.pointerId !== g.puntero) return;
    if (g.tipo === "marco") {
      setMarco(rectangulo(g.origen, punto(e)));
      return;
    }
    if (!g.posiciones.size) return;
    let dx = Math.round((e.clientX - g.inicio.x) / zoom),
      dy = Math.round((e.clientY - g.inicio.y) / zoom);
    for (const p of g.posiciones.values()) {
      dx = Math.min(limite - p.x, Math.max(-p.x, dx));
      dy = Math.min(limite - p.y, Math.max(-p.y, dy));
    }
    const movimientos = d.pasos.flatMap((p) => {
      const pos = g.posiciones.get(p.id);
      return pos && (p.x !== pos.x + dx || p.y !== pos.y + dy)
        ? [{ p, x: pos.x + dx, y: pos.y + dy }]
        : [];
    });
    if (movimientos.length)
      editar(() => {
        for (const { p, x, y } of movimientos) {
          p.x = x;
          p.y = y;
        }
      },true);
  }
  function inspeccionar(id: string) {
    elegir(id);
    // Esperar a que el panel ocupe su sitio. No mover la cámara durante un arrastre.
    requestAnimationFrame(() => {
      const zona = scroll.current;
      if (!zona || seleccion !== id || gesto.current) return;
      const clave = CSS.escape(id);
      const elemento = zona.querySelector(`[data-paso="${clave}"],[data-conexion="${clave}"]`);
      if (!elemento) return;
      const r = elemento.getBoundingClientRect(), area = zona.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const dentro = x >= area.left && x < area.left + zona.clientWidth &&
        y >= area.top && y < area.top + zona.clientHeight;
      if (dentro && !document.elementFromPoint(x, y)?.closest(".minimapa,.zoom,.herramientas,.ultimo-cambio")) return;
      enfocar(zona, {
        left: zona.scrollLeft + x - area.left - zona.clientWidth / 2,
        top: zona.scrollTop + y - area.top - zona.clientHeight / 2,
      });
    });
  }
  function terminar(e: React.PointerEvent<HTMLDivElement>) {
    const g = gesto.current;
    if (!g || e.pointerId !== g.puntero) return;
    gesto.current = null;
    setMarco(null);
    const clic = Math.hypot(e.clientX - g.inicio.x, e.clientY - g.inicio.y) < 3;
    if (g.tipo === "mover") {
      if (clic) {
        inspeccionar(g.id);
        if (estructurado && d.pasos.some(p => p.id === g.id))
          ultimoToque.current = {id: g.id, x: e.clientX, y: e.clientY, tiempo: performance.now()};
      }
      return;
    }
    if (clic) {
      elegir(null);
      return;
    }
    const r = rectangulo(g.origen, punto(e));
    const dentro = (x: number, y: number) =>
      x >= r.left &&
      x <= r.left + r.width &&
      y >= r.top &&
      y <= r.top + r.height;
    const ids = d.pasos
      .filter((p) => {
        const { width, height } = medir(p);
        return dentro(p.x, p.y) && dentro(p.x + width, p.y + height);
      })
      .map((p) => p.id);
    for (const { c, t } of tramos)
      if (dentro(t.x, t.y) && dentro(t.x + t.dx, t.y + t.dy)) ids.push(c.id);
    elegirGrupo(ids);
  }
  const paneo = useRef<{
    x: number;
    y: number;
    izquierda: number;
    arriba: number;
  } | null>(null);
  const pasos = new Map(d.pasos.map((p) => [p.id, p]));
  function externo(id: string) {
    const elemento = soloLectura ? undefined : proyeccion?.elementos.get(id);
    return elemento?.tipo === "accion" && elemento.externo;
  }
  const paralelas=desviarParalelas(d,medir);
  const tramos = d.conexiones.map((c) => {
    const desde = pasos.get(c.desde)!;
    const hasta = pasos.get(c.hasta)!;
    return { c, t: tramo(desde, hasta, medir), ruta: rutaELK(disposicion, c.id, desde, hasta) ?? paralelas.get(c.id) };
  });
  const trazo = useTrazo(soloLectura ? undefined : idTrazo(d.id));
  const animando = trazo && !trazo.s.reducido;
  const visual = animando ? grafoVisible(trazo) : d;
  const visualPasos = new Map(visual.pasos.map((p) => [p.id, p]));
  const visualTramos = animando
    ? visual.conexiones.map((c) => ({
        c,
        t: tramo(visualPasos.get(c.desde)!, visualPasos.get(c.hasta)!, medir),
        ruta: rutaELK(disposicion,c.id,visualPasos.get(c.desde)!,visualPasos.get(c.hasta)!) ?? paralelas.get(c.id),
      }))
    : tramos;
  const resaltados = new Set(
    trazo?.s.reducido ? trazo.s.lista.map((g) => g.id) : [],
  );
  for (const id of ramaResaltada?.pasos ?? []) resaltados.add(id);
  for (const id of ramaResaltada?.relaciones ?? []) resaltados.add("mapa:relacion:" + id);
  const conInterior=new Set(interiores().map(s=>s.paso));
  const nivelPrueba=manual ? "manual:"+manual.id : camino===null ? "pizarra" : camino.length ? "interior:"+camino.at(-1) : "portada";
  const evidencias=doc && !soloLectura && !comparando && !animando && capa==="actual" ?
    marcasDePrueba(doc,nivelPrueba,d) : new Map<string,"fallo"|"revisar">();
  const atenuar=(id:string)=> !evidencias.has(id) && !!activos?.size && !activos.has(id) && !grupo.has(id) && !resaltados.has(id) && !animando;
  const formas = visual.pasos.map((p) => ({
    id: p.id,
    type: p.tipo === "decision" ? ("diamond" as const) : ("rectangle" as const),
    x: p.x,
    y: p.y,
    ...medir(p),
    opacity: atenuar(p.id) ? 43 : 100,
    roughness: 2,
    seed: 4321,
    strokeColor: tonoDeMarca(evidencias.get(p.id)) ?? (activos?.has(p.id) || pasoGuiado?.id === p.id || resaltados.has(p.id) || grupo.has(p.id) ? "#6652a4" : "#302e38"),
    backgroundColor: p.tipo === "decision" ? "#ffebbd" : p.tipo === "resultado" ? "#d6eadf" : "#e5e0fc",
    fillStyle: "hachure" as const,
  }));
  const flechas = visualTramos.map(({ c, t, ruta }) => {
    const inicio = ruta?.puntos[0] ?? t;
    const points: [number, number][] = ruta
      ? ruta.puntos.map(({ x, y }) => [x - inicio.x, y - inicio.y])
      : [[0, 0], [t.dx, t.dy]];
    return {
      id: c.id,
      type: "arrow" as const,
      x: inicio.x,
      y: inicio.y,
      points,
      endArrowhead: "arrow" as const,
      opacity: atenuar(c.id) ? 36 : 100,
      strokeColor: tonoDeMarca(evidencias.get(c.id)) ?? (activos?.has(c.id) || pasoGuiado?.mediante === c.id || resaltados.has(c.id) || grupo.has(c.id) ? "#6652a4" : "#3d3946"),
      strokeWidth: evidencias.has(c.id) || activos?.has(c.id) || pasoGuiado?.mediante === c.id || resaltados.has(c.id) ? 3.5 : 2,
      roughness: ruta ? 1 : 1.4,
    };
  });
  const escena = useRef<{
    api: ExcalidrawImperativeAPI;
    firmas: string[];
    elementos: ReturnType<typeof convertToExcalidrawElements>;
  } | undefined>(undefined);
  const scroll = useRef<HTMLDivElement>(null);
  const motor = useRef<HTMLDivElement>(null);
  function actualizarCamara() {
    const zona = scroll.current;
    if (!zona || !motor.current || !escenaLista) return;
    motor.current.style.backgroundPosition = `${margenX - zona.scrollLeft}px ${margenY - zona.scrollTop}px`;
    const previa=api?.getAppState();
    if(previa && previa.zoom.value===zoom && previa.scrollX===(margenX-zona.scrollLeft)/zoom &&
      previa.scrollY===(margenY-zona.scrollTop)/zoom)return;
    api?.updateScene({
      appState: {
        scrollX: (margenX - zona.scrollLeft) / zoom,
        scrollY: (margenY - zona.scrollTop) / zoom,
        zoom: { value: zoom as NormalizedZoomValue },
      },
    });
  }
  useLayoutEffect(() => {
    if (!api || !escenaLista) return;
    const figuras = [...flechas, ...formas];
    const firmas = figuras.map(f => JSON.stringify(f));
    const anterior = escena.current?.api === api && escena.current.firmas.length === firmas.length
      ? escena.current : undefined;
    if (anterior && firmas.every((f, i) => f === anterior.firmas[i])) return;
    // Las figuras no tienen texto ni vínculos internos de Excalidraw. Si el orden sigue
    // igual, cambiar la selección sólo requiere regenerar las figuras de las dos rutas.
    const estables = anterior && figuras.every((f,i) => f.id === anterior.elementos[i]?.id);
    const nuevas = estables ? figuras.filter((_, i) => firmas[i] !== anterior.firmas[i]) : figuras;
    const convertidas = convertToExcalidrawElements(nuevas, {regenerateIds:false});
    let siguiente = 0;
    const elementos = estables ? anterior.elementos.map((e, i) => firmas[i] === anterior.firmas[i]
      ? e : {...convertidas[siguiente++], index:e.index}) : convertidas;
    escena.current = {api,firmas,elementos};
    api.updateScene({elements:elementos});
  });
  useLayoutEffect(actualizarCamara, [api, escenaLista, zoom, margenX, margenY]);
  useLayoutEffect(()=>{
    const zona=scroll.current;
    if (!zona || !api || !escenaLista)return;
    // La capa de texto ya se movió con el scroll. Presentar los vectores en ese
    // mismo cuadro evita una separación visible al girar o seguir una salida.
    const presentar=()=>flushSync(actualizarCamara);
    zona.addEventListener("filum-encuadre",presentar);
    zona.addEventListener("scroll",presentar);
    return ()=>{
      zona.removeEventListener("scroll",presentar);
      zona.removeEventListener("filum-encuadre",presentar);
    };
  },[api,escenaLista,zoom,margenX,margenY]);
  const ancho = Math.max(
      720,
      ...visual.pasos.concat(d.pasos).map((p) => p.x + medir(p).width + 65),
    ),
    alto = Math.max(
      390,
      ...visual.pasos.concat(d.pasos).map((p) => p.y + medir(p).height + 32),
    );
  const cuadricula =
    23 * zoom * 2 ** Math.max(0, Math.ceil(Math.log2(14 / (23 * zoom))));
  return (
    <div className="vista-lienzo">
      <div
        className="motor"
        ref={motor}
        style={{ backgroundSize: `${cuadricula}px ${cuadricula}px` }}
        aria-hidden="true"
        inert
      >
        <Excalidraw
          langCode={t("es-ES", "en")}
          excalidrawAPI={setApi}
          onChange={escenaLista ? undefined : (_, estado) => {
            if (!estado.isLoading) setEscenaLista(true);
          }}
          viewModeEnabled
          zenModeEnabled
          gridModeEnabled={false}
          detectScroll={false}
          initialData={{
            scrollToContent: false,
            appState: {
              viewBackgroundColor: "transparent",
              scrollX: 0,
              scrollY: 0,
            },
          }}
        />
      </div>
      <div
        ref={scroll}
        onScroll={(e) => guardarCamara?.(e.currentTarget)}
        className="scroll"
        data-modo={modo}
        tabIndex={soloLectura ? -1 : 0}
        aria-label={
          soloLectura ? t("Previsualización del dibujo", "Drawing preview") : t("Lienzo de dibujo", "Drawing canvas")
        }
        onPointerDown={(e) => {
          if (soloLectura || modo !== "mano" || (pasoGuiado && (e.target as Element).closest("button"))) return;
          const zona = e.currentTarget;
          zona.setPointerCapture(e.pointerId);
          paneo.current = {
            x: e.clientX,
            y: e.clientY,
            izquierda: zona.scrollLeft,
            arriba: zona.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          const a = paneo.current;
          if (a)
            e.currentTarget.scrollTo(
              a.izquierda + a.x - e.clientX,
              a.arriba + a.y - e.clientY,
            );
        }}
        onPointerUp={() => {
          paneo.current = null;
        }}
        onPointerCancel={() => {
          paneo.current = null;
        }}
        onKeyDown={(e) => {
          if (
            !soloLectura && !pasoGuiado &&
            (e.key === "Backspace" || e.key === "Delete") &&
            grupo.size &&
            !e.altKey &&
            !e.metaKey &&
            !e.ctrlKey &&
            !(e.target as Element).closest(
              "input,textarea,select,[contenteditable=true]",
            )
          ) {
            e.preventDefault();
            if (!e.repeat) {
              quitar(d, grupo);
              e.currentTarget.focus({ preventScroll: true });
            }
            return;
          }
          if (e.key === "Enter" && e.target === e.currentTarget && colocar) {
            e.preventDefault();
            const z = e.currentTarget;
            colocar(
              Math.max(
                0,
                Math.round(
                  (z.scrollLeft - margenX + z.clientWidth / 2) / zoom - W / 2,
                ),
              ),
              Math.max(
                0,
                Math.round(
                  (z.scrollTop - margenY + z.clientHeight / 2) / zoom - H / 2,
                ),
              ),
            );
          }
        }}
      >
        <div
          className={"plano" + (animando ? " presentando" : "")}
          style={{
            marginLeft: margenX / zoom,
            marginTop: margenY / zoom,
            width: soloLectura && !comparando ? ancho : Math.max(limite + 720, ancho),
            height: soloLectura && !comparando ? alto : Math.max(limite + 390, alto),
            zoom,
          }}
          onPointerDown={empezar}
          onPointerMove={continuar}
          onPointerUp={terminar}
          onLostPointerCapture={(e) => {
            if (
              gesto.current?.puntero !== e.pointerId
            )
              return;
            gesto.current = null;
            setMarco(null);
          }}
          onClick={(e) => {
            if (soloLectura || (e.target as HTMLElement).closest("button"))
              return;
            const r = e.currentTarget.getBoundingClientRect();
            if (colocar && (modo === "accion" || modo === "decision"))
              colocar(
                Math.max(0, Math.round((e.clientX - r.left) / zoom - W / 2)),
                Math.max(0, Math.round((e.clientY - r.top) / zoom - H / 2)),
              );
          }}
        >
          {marco && (
            <div className="marco-seleccion" style={marco} aria-hidden="true" />
          )}
          {trazo?.s.reducido &&
            trazo.s.lista
              .filter((g) => g.tipo === "retirar")
              .map((g) => (
                <span
                  key={g.id}
                  className="marca-retirada"
                  aria-hidden="true"
                  style={{ left: g.puntos[0].x, top: g.puntos[0].y }}
                >
                  −
                </span>
              ))}
          {animando && (
            <>
              {visual.pasos.map((p) => (
                <span
                  aria-hidden="true"
                  key={p.id}
                  className={"rotulo-trazo nodo " + p.tipo}
                  style={{ left: p.x, top: p.y, ...medir(p) }}
                >
                  <span>{p.nombre}</span>
                </span>
              ))}
              {visualTramos.map(({ c, t, ruta }) => (
                <span
                  aria-hidden="true"
                  key={c.id}
                  className="rotulo-trazo edge"
                  style={{ left: ruta?.rotulo?.x ?? t.x + t.dx / 2, top: ruta?.rotulo?.y ?? t.y + t.dy / 2,width:ruta?.rotulo?.width }}
                >
                  {c.etiqueta}
                </span>
              ))}
              <Lapiz trazo={trazo} zoom={zoom} />
            </>
          )}
          {!animando && contraste && tramos.filter(({c})=>contraste.has(c.id)).map(({c,t,ruta})=>(
            <Hilo key={c.id} rastro={contraste.get(c.id)}
              puntos={ruta?.puntos??[t,{x:t.x+t.dx,y:t.y+t.dy}]} />
          ))}
          {!animando && regreso && tramos.filter(({c})=>regreso.has(c.id)).map(({c,t,ruta})=>(
            <Hilo key={"regreso-"+c.id} orden={regreso.get(c.id)}
              puntos={ruta?.puntos??[t,{x:t.x+t.dx,y:t.y+t.dy}]} />
          ))}
          {!animando && pasoGuiado && tramos.filter(({c})=>c.id===pasoGuiado.mediante || c.id===anticipo?.mediante).map(({c,t,ruta})=>(
            <Hilo key={c.id+(c.id===pasoGuiado.mediante?"-entrada":"-salida")} previo={c.id!==pasoGuiado.mediante}
              puntos={ruta?.puntos??[t,{x:t.x+t.dx,y:t.y+t.dy}]} />
          ))}
          {!animando && !soloLectura && d.pasos.map(p=>{
            const estado = pasoGuiado?.id===p.id ? "actual" : anticipo?.id===p.id ? "posible"
              : resaltados.has(p.id) ? "agente" : grupo.has(p.id) ? "seleccion" : undefined;
            return estado && <Contorno key={p.id} paso={p} medir={medir} estado={estado}/>;
          })}
          {tramos.map(({ c, t: tramo, ruta }) => (
            <button
              key={c.id}
              className={"edge" + (resaltados.has(c.id) ? " resaltado" : "")}
              disabled={soloLectura}
              style={ruta?.rotulo ? {
                left: ruta.rotulo.x, top: ruta.rotulo.y, width: ruta.rotulo.width,
              } : { left: tramo.x + tramo.dx / 2, top: tramo.y + tramo.dy / 2 }}
              data-ruta={ruta && "elk"}
              data-recorrido={pasoGuiado?.mediante === c.id || undefined}
              data-anticipo={anticipo?.mediante===c.id || undefined}
              data-comparacion={contraste?.get(c.id)}
              data-sin-texto={!c.etiqueta||undefined}
              aria-label={t("Conexión ", "Connection ") + (c.etiqueta || t("de ", "from ")+pasos.get(c.desde)?.nombre+t(" a ", " to ")+pasos.get(c.hasta)?.nombre)}
              aria-pressed={!soloLectura && grupo.has(c.id)}
              data-trayecto={activos?.has(c.id) ? "activo" : atenuar(c.id) ? "alternativa" : undefined}
              aria-description={nombreDeMarca(evidencias.get(c.id))}
              data-evidencia={evidencias.get(c.id)}
              data-conexion={c.id} data-diferencia={marcas?.get(c.id)}
              onClick={(e) => {
                if(elegirSalida)elegirSalida(c.id);
                else if (modo === "seleccion" && e.detail === 0) inspeccionar(c.id);
              }}
            >
              {c.etiqueta}
            </button>
          ))}
          {d.pasos.map((p) => {
            const resumen = estructurado && proyeccion?.resumen?.id === p.id ? proyeccion.resumen : undefined;
            const rol = estructurado && proyeccion?.inicio ?
              (p.id === proyeccion.inicio ? t("Entrada", "Input") : p.tipo === "resultado" ? t("Resultado", "Outcome") : undefined) : undefined;
            const grupoMapa = estructurado && esNodoResponsabilidad(p.id);
            return <button
              key={p.id}
              data-externo={externo(p.id) || undefined}
              className={
                "nodo " + p.tipo + (resaltados.has(p.id) ? " resaltado" : "")
              }
              title={externo(p.id) ? p.nombre + t(" · Acción externa", " · External action") : p.nombre}
              aria-label={p.nombre}
              data-evidencia={evidencias.get(p.id)}
              aria-description={nombreDeMarca(evidencias.get(p.id)) ?? (conInterior.has(p.id) ? t("Contiene un subflujo","Contains a subflow") : resumen ? [t("Entrada", "Input"), resumen.resumen?.entrada || resumen.entrada, t("Resultado", "Outcome"), resumen.resumen?.resultado || resumen.resultado].join(" ") : rol ? rol : grupoMapa ? p.motivo : externo(p.id) ? t("Acción externa a este nivel", "Action outside this level") : undefined)}
              data-ficha-breve={resumen ? true : undefined}
              data-responsabilidad={grupoMapa || undefined}
              data-trayecto={activos?.has(p.id) ? "activo" : atenuar(p.id) ? "alternativa" : undefined}
              data-subflujo={conInterior.has(p.id)||undefined}
              data-paso={p.id} data-diferencia={marcas?.get(p.id)}
              data-recorrido={pasoGuiado?.id === p.id || undefined}
              data-anticipo={anticipo?.id===p.id || undefined}
              aria-pressed={!soloLectura && grupo.has(p.id)}
              disabled={soloLectura}
              style={{ left: p.x, top: p.y, ...medir(p) }}
              onClick={(e) => {
                if(elegirSalida)elegirSalida(p.id);
                else if (modo === "flecha") tocarPaso?.(p.id);
                else if (modo === "seleccion" && e.detail === 0) inspeccionar(p.id);
              }}
              onDoubleClick={() => {
                if (!estructurado && modo === "seleccion") abrirAccion?.(p.id);
              }}
            >
              {ramaResaltada && p.id===seleccion && <span className="guia-mcp" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor"><path d="M2 1 18 12 10 12 6 19Z"/></svg> {guiaMcp}
              </span>}
              {rol && <small className="rol-flujo">{rol}</small>}
              <span className={resumen ? "titulo-ficha-breve" : undefined}>{p.nombre}</span>
              {resumen && <>
                <small>{t("↳ Entrada", "↳ Input")}</small><span className="texto-ficha-breve">{resumen.resumen?.entrada || resumen.entrada || t("Por documentar", "Not documented")}</span>
                <small>{t("◎ Resultado", "◎ Outcome")}</small><span className="texto-ficha-breve">{resumen.resumen?.resultado || resumen.resultado || t("Por documentar", "Not documented")}</span>
              </>}
              {grupoMapa && <>
                {p.motivo && <span className="proposito-tarjeta" aria-hidden="true">{p.motivo}</span>}
                <span className="abrir-tarjeta" aria-hidden="true">›</span>
              </>}
            </button>;
          })}
        </div>
      </div>
    </div>
  );
}
function clave(valor: object) {
  return JSON.stringify(valor, Object.keys(valor).sort());
}
function diferencias(a: Grafo, b: Grafo) {
  const antes = new Map([...a.pasos, ...a.conexiones].map((v) => [v.id, v]));
  const despues = new Map([...b.pasos, ...b.conexiones].map((v) => [v.id, v]));
  const cambios: string[] = [];
  for (const id of new Set([...antes.keys(), ...despues.keys()])) {
    const previo = antes.get(id),
      nuevo = despues.get(id),
      v = nuevo ?? previo!;
    const titulo = "nombre" in v ? v.nombre : v.etiqueta || t("Conexión", "Connection");
    if (!previo) cambios.push(t("Añade · ", "Add · ") + titulo);
    else if (!nuevo) cambios.push(t("Elimina · ", "Remove · ") + titulo);
    else if (clave(previo) !== clave(nuevo)) {
      const campos = Object.entries(nuevo)
        .filter(([k, x]) => Reflect.get(previo, k) !== x)
        .map(([k, x]) => k + " · " + Reflect.get(previo, k) + " → " + x);
      cambios.push(t("Cambia · ", "Change · ") + titulo + " (" + campos.join(", ") + ")");
    }
  }
  return cambios;
}
function Capas({original,accion,vista,reiniciar}:{
  original:Documento; accion:string; vista:Documento; reiniciar:()=>void
}){
  const existe=!!original.disenos?.[accion];
  function ir(destino:Parameters<typeof cambiarCapa>[0],resolver?:"actual"|"propuesta"){
    terminarTrazo();
    borrarResaltado();
    reiniciar();
    cambiarCapa(destino,resolver);
    pintarEditor();
    if(resolver)cambio();
    else sincronizar();
  }
  if(capa==="actual" && !existe)return <div className="capas">
    <span>{t("Actual", "Current")}</span>
    <button onClick={()=>ir("propuesta")}>{t("Diseñar aquí", "Design here")}</button>
  </div>;
  return <section className="capas" aria-label={t("Diseño de la acción", "Action design")}>
    <div role="group" aria-label={t("Vista de la acción", "Action view")}>
      {(["actual","propuesta","comparar"] as const).map((v,i)=>
        <button key={v} aria-pressed={capa===v} onClick={()=>ir(v)}>{[t("Actual", "Current"),t("Propuesta", "Proposal"),t("Comparar", "Compare")][i]}</button>)}
    </div>
    {!!conflictos.length ? <>
      <strong>{t("La acción cambió. Revisa las diferencias.", "The action changed. Review the differences.")}</strong>
      <ul>{conflictos.map((f,i)=><li key={i}>{f.campo} {t("· Hoy", "· Current")} {f.actual} {t("→ Propuesta", "→ Proposal")} {f.propuesta}</li>)}</ul>
      <p>{t("Elige qué conservar en los campos en conflicto. El resto se combina.", "Choose what to keep for each conflict. The other fields will merge.")}</p>
      <button onClick={()=>ir("propuesta","actual")}>{t("Conservar lo actual", "Keep current")}</button>
      <button onClick={()=>ir("propuesta","propuesta")}>{t("Conservar lo propuesto", "Keep proposed")}</button>
    </> : capa==="comparar" && observada ? <>
      <strong>{t("Cambios propuestos", "Proposed changes")}</strong>
      <ul>{diferencias(observada,vista).map((texto,i)=><li key={i}>{texto}</li>)}</ul>
      {!cambios(observada,vista).size && <span>{t("Sin diferencias", "No differences")}</span>}
    </> : <span>{capa==="actual" ? t("Hay un diseño por revisar.", "A design is ready for review.") : t("Editas una propuesta. El código sigue igual.", "You’re editing a proposal. The code hasn’t changed.")}</span>}
    {existe && capa!=="actual" && <button className="descartar-diseno" onClick={()=>{
      if(!confirm(t("¿Descartar el diseño de esta acción y su deshacer?", "Discard the design for this action and its undo history?")))return;
      delete original.disenos![accion];
      ir("actual"); cambio();
    }}>{t("Descartar diseño", "Discard design")}</button>}
  </section>;
}
function Revision({ d }: { d: Documento }) {
  const p = d.pendiente;
  if (!p) return null;
  const antigua = diferencias(p.base, d).length > 0;
  return (
    <section className="revision">
      <h2>{t("Propuesta pendiente", "Pending proposal")}</h2>
      <p>{p.resumen}</p>
      <ul>
        {diferencias(p.base, p.resultado).map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
      <details open>
        <summary>{t("Vista previa", "Preview")}</summary>
        <Lienzo d={{ ...d, ...p.resultado }} soloLectura zoom={0.65} />
      </details>
      {antigua && (
        <p>{t("El dibujo cambió. Pide al agente una propuesta actualizada.", "The drawing changed. Ask the agent to update its proposal.")}</p>
      )}
      <button disabled={antigua} onClick={() => tarea(() => decidir(true))}>
        {t("Aplicar al dibujo", "Apply to drawing")}
      </button>
      <button onClick={() => tarea(() => decidir(false))}>{t("Descartar", "Discard")}</button>
    </section>
  );
}
function Editor({
  diseno: d,
  mapa,
  vista,
}: {
  diseno: Documento;
  mapa?: Mapa;
  vista: string;
}) {
  const p = d.pasos.find((v) => v.id === seleccion),
    c = d.conexiones.find((v) => v.id === seleccion);
  const [comparacion, comparar] = useState<{id:string; numero:number}>();
  const origenContrato=doc ? origenSeleccionado(doc,seleccion) : undefined;
  const elegida=doc?.contratos?.find(c=>c.id===comparacion?.id)?.revisiones.find(r=>r.numero===comparacion?.numero);
  const previaContrato=elegida && origenContrato && elegida.origenes[0].elemento===origenContrato.elemento &&
      elegida.origenes[0].nivel===origenContrato.nivel ? proyectarRevision(d,elegida) : undefined;
  const contraste=capa==="comparar" && observada ? {...d,...compararGrafos(observada,d)} : undefined;
  const previa=contraste ?? previaContrato;
  const caminoActual = camino;
  const estructura = proyeccion;
  const { disposicion, estado } = useDisposicion(d, !!estructura, estructura?.inicio);
  useLayoutEffect(() => {
    if (estado !== "calculando") animarPortada(d, estructura ? medidaMapa : medida,disposicion);
  }, [d, estado]);
  const medir = estructura ? medidaMapa : medida;
  const accion = canonica(seleccion);
  const accionAbierta = estructura?.nivel.tipo === "accion" ? mapa?.acciones[estructura.nivel.id] : undefined;
  const elemento = seleccion ? proyeccion?.elementos.get(seleccion) : undefined;
  function abrirAccion(id: string, miembro?: string) {
    if (!caminoActual || !mapa || (!ficha(mapa, id) && !responsabilidad(mapa, id))) return;
    if (miembro && responsabilidad(mapa, id)?.acciones.includes(miembro))
      return navegar([...caminoActual, id, miembro]);
    if (id !== caminoActual.at(-1)) navegar([...caminoActual, id]);
  }
  function abrirNodo(id: string) {
    if (interiores().some(s=>s.paso===id)) return abrirSubflujo(id);
    const elemento = proyeccion?.elementos.get(id);
    if (elemento?.tipo === "paso") {
      if (elemento.paso.accion) abrirAccion(elemento.paso.accion);
    } else abrirAccion(id);
  }
  const [modo, setModo] = useState<Herramienta>("seleccion"),
    [origen, setOrigen] = useState<string | null>(null);
  const inicial = useRef(camaras.get(vista));
  const [zoom, setZoom] = useState(() => inicial.current?.zoom ?? 1);
  const [preferenciaMini, abrirMini] = useState<boolean>();
  const papel = useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const panel=document.getElementById("detalles-diseno");
    if (panel && !panel.contains(document.activeElement)) panel.scrollTop=0;
  },[seleccion,vista]);
  const ultimaVista = useRef(d.ultima?.id);
  const [encuadre, setEncuadre] = useState<Encuadre | null>(
    () => inicial.current?.encuadre ?? null,
  );
  const margenX = Math.max(0, -(encuadre?.left ?? 0));
  const margenY = Math.max(0, -(encuadre?.top ?? 0));
  useLayoutEffect(() => {
    const zona = papel.current?.querySelector<HTMLElement>(".scroll");
    if (!zona) return;
    function girar(e: WheelEvent) {
      if (!e.ctrlKey || !zona || e.deltaY === 0) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? zona.clientHeight : 1);
      const escala = Math.min(2, Math.max(.01, zoom * Math.exp(-delta * .002)));
      if (escala === zoom) return;
      const r = zona.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const nuevo = {
        left: (zona.scrollLeft + x - margenX) * escala / zoom - x,
        top: (zona.scrollTop + y - margenY) * escala / zoom - y,
      };
      flushSync(() => { setZoom(escala); setEncuadre(nuevo); });
    }
    zona.addEventListener("wheel", girar, { passive: false });
    return () => zona.removeEventListener("wheel", girar);
  }, [zoom, margenX, margenY]);
  useLayoutEffect(() => {
    function atajo(e: KeyboardEvent) {
      if (camaraGuiada.current || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey ||
          !/^[1-5]$/.test(e.key) || document.querySelector("dialog[open]")) return;
      const elemento = e.target;
      if (!(elemento instanceof HTMLElement) || elemento.isContentEditable ||
          elemento.closest("input,textarea,select,.library,.panel,[role=separator]")) return;
      const editor = papel.current?.closest(".editor-nivel");
      if (!editor || (elemento !== document.body && !editor.contains(elemento))) return;
      e.preventDefault();
      herramienta(herramientas()[Number(e.key) - 1][0]);
    }
    document.addEventListener("keydown", atajo);
    return () => document.removeEventListener("keydown", atajo);
  }, []);
  function verTodo() {
    // Una miniatura desplegada a mano puede tapar el final del dibujo.
    // Al encajar el dibujo vuelve a plegarse, respetando un cierre explícito.
    if (preferenciaMini) abrirMini(undefined);
    encuadrar();
  }
  function encuadrar(soloSiDesborda = false, primeraEntrada = false, rama = false) {
    const zona = papel.current?.querySelector(".scroll");
    if (!zona || !d.pasos.length) return;
    const visibles = rama ? d.pasos.filter(p => ramaResaltada?.pasos.includes(p.id)) : d.pasos;
    if (!visibles.length) return;
    const elementos = visibles.map((p) => ({ ...medir(p), x: p.x, y: p.y }));
    const extras=desviarParalelas(d,medir);
    const porId = new Map(visibles.map((p) => [p.id, p]));
    for (const c of d.conexiones) {
      const desde = porId.get(c.desde), hasta = porId.get(c.hasta);
      if (!desde || !hasta) continue;
      const ruta = rutaELK(disposicion, c.id, desde, hasta) ?? extras.get(c.id);
      if (!ruta) continue;
      elementos.push(...ruta.puntos.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));
      if (ruta.rotulo) {
        const { x, y, width } = ruta.rotulo;
        elementos.push({ x: x - width / 2, y: y - 20, width, height: 40 });
      }
    }
    const izquierda = Math.min(...elementos.map((p) => p.x));
    const arriba = Math.min(...elementos.map((p) => p.y));
    const derecha = Math.max(...elementos.map((p) => p.x + p.width));
    const abajo = Math.max(...elementos.map((p) => p.y + p.height));
    if (soloSiDesborda && tramoVisible(zona, visibles.map(p=>p.id))) return;
    const {escala,x,y} = espacioPara(zona,derecha-izquierda,abajo-arriba,true);
    if (primeraEntrada && escala < (estructura?.inicio ? 0.85 : 0.55)) {
      const inicio = d.pasos.find((p) => p.id === estructura?.inicio) ?? d.pasos[0];
      encuadrarInicio(zona, inicio);
      return;
    }
    setZoom(escala);
    setEncuadre({
      left: ((izquierda + derecha) * escala) / 2 - x,
      top: ((arriba + abajo) * escala) / 2 - y,
    });
  }
  function encuadrarInicio(zona:Element, inicio:Paso, maxEscala=1) {
    const {width,height}=medir(inicio);
    const {escala:disponible,x,y}=espacioPara(zona,width,height);
    const escala=Math.min(maxEscala,disponible);
    setZoom(escala);
    setEncuadre({left:(inicio.x+width/2)*escala-x, top:(inicio.y+height/2)*escala-y});
  }
  useLayoutEffect(() => {
    if (encuadre) papel.current?.querySelector(".scroll")?.scrollTo(encuadre);
  }, [encuadre]);
  useLayoutEffect(() => {
    if (inicial.current)
      papel.current?.querySelector(".scroll")?.scrollTo(inicial.current.scroll);
  }, []);
  const apertura = useRef(false);
  useLayoutEffect(() => {
    if (apertura.current || (estructura && estado !== "elk")) return;
    apertura.current = true;
    if (inicial.current || encuadrarPaso) return;
    if (estructura) return encuadrar(false,true);
    const zona=papel.current?.querySelector(".scroll");
    const inicio=d.pasos[0];
    if (zona && inicio && !tramoVisible(zona,[inicio.id])) encuadrarInicio(zona,inicio);
  }, [estado]);
  const [visitas, recorrer] = useState<Visita[]>([]);
  const [solicitudGuiada, pedir] = useState(false);
  const [referencia, recordarRuta] = useState<Referencia>();
  function compartirVisitas(lista: Visita[], anterior?: Referencia) {
    recorrer(lista);
    recordarRuta(anterior);
    pedir(false);
    recorridoCompartido=compartirRuta(lista,anterior?.ruta);
    // La selección puede seguir siendo la misma en un bucle o al salir.
    sincronizar();
  }
  const [anticipo, anticipar] = useState<Visita>();
  const pasoGuiado = visitas.at(-1);
  // El panel inferior cambia la altura del papel después del primer toque.
  // Al mover o ampliar el dibujo a mano se respeta la cámara de la persona.
  useLayoutEffect(()=>{
    const zona=papel.current?.querySelector(".scroll");
    if(!zona || !p || pasoGuiado || estructura || previa || modo!=="seleccion") return;
    const ajustar=()=>{
      if (window.matchMedia("(max-width:800px)").matches && !tramoVisible(zona,[p.id])) {
        encuadrarInicio(zona,p,zoom);
      }
    };
    ajustar();
    let alto=zona.clientHeight;
    const observador=new ResizeObserver(()=>{
      if (zona.clientHeight<alto) ajustar();
      alto=zona.clientHeight;
    });
    observador.observe(zona);
    return ()=>observador.disconnect();
  },[p?.id, pasoGuiado, estructura, previa, modo]);
  const empezarGuia = useRef<HTMLButtonElement>(null);
  const inicios = (!estructura && caminoActual) || previa || capa!=="actual" || d.pendiente
    ? [] : entradas(d,estructura,p);
  const vuelta = pasoGuiado ? analizarVuelta(pasoGuiado.id, secuencias(d,estructura)) : undefined;
  const siguientes = pasoGuiado ? salidasDelPaso(d, estructura, pasoGuiado.id) : [];
  const opcionesGuia = new Map<string,Visita>();
  const repeticiones = new Map<string,number>();
  for(const {destino} of siguientes) repeticiones.set(destino.id,(repeticiones.get(destino.id)??0)+1);
  for(const {c,destino} of siguientes) {
    const visita = {id: destino.id, mediante: c.id};
    opcionesGuia.set(c.id,visita);
    if (repeticiones.get(destino.id)===1) opcionesGuia.set(destino.id,visita);
  }
  const [elegidaRuta,fijarRuta]=useState<RutaActiva>();
  const caminos=useRef<{paso:string|null; vista:Camara; ruta?:RutaActiva}[]>([]);
  const [hayRegreso,regreso]=useState(false);
  const flujo=accionAbierta?.flujo;
  const ruta=capa==="actual" && flujo && estructura?.inicio && accionAbierta && !previa
    ? (elegidaRuta && elegidaRuta.pasos.includes(seleccion??"") ? elegidaRuta :
       trazar(d,accionAbierta,c?.desde??p?.id??estructura.inicio,c?.id,!p&&!c)) : undefined;
  const activos=new Set(ramaResaltada ? [...ramaResaltada.pasos,...ramaResaltada.relaciones.map(id=>"mapa:relacion:"+id)] :
      pasoGuiado ? [pasoGuiado.id,pasoGuiado.mediante??"",...opcionesGuia.keys()] : [...(ruta?.pasos??[]),...(ruta?.flechas??[])]);
  function enfocarTramo(zona: Element, paso: Paso) {
    const caja = (v: Paso) => {
      const {width,height} = medir(v);
      const left = margenX + v.x * zoom, top = margenY + v.y * zoom;
      return {left, top, right:left + width * zoom, bottom:top + height * zoom};
    };
    const vista = encuadreRecorrido(zona,caja(paso),siguientes.map(s=>caja(s.destino)));
    // Junto al origen no hay scroll negativo. El lienzo admite un margen virtual.
    if (vista.left < 0 || vista.top < 0) {
      setEncuadre({left:vista.left - margenX, top:vista.top - margenY});
    } else enfocar(zona, vista, vista.salto ? 0 : undefined);
  }
  function centrarRuta(id?:string){
    const zona=papel.current?.querySelector(".scroll");
    const paso=d.pasos.find(p=>p.id===(id??ruta?.pasos[0]??estructura?.inicio));
    if(!zona || !paso)return;
    if (pasoGuiado) {
      // Tras «Ver todo», recuperar una escala legible antes de medir el tramo.
      const original = camaraGuiada.current?.camara.zoom ?? 1;
      const escala = original >= .5 ? original : 1;
      if (zoom === escala) return enfocarTramo(zona, paso);
      encuadrarPaso = paso.id;
      setZoom(escala);
      return;
    }
    setZoom(1);
    setEncuadre({left:paso.x+medir(paso).width/2-zona.clientWidth/2,top:paso.y-80});
  }
  function seguirSalida(flecha:Conexion){
    const zona=papel.current?.querySelector(".scroll");
    if(!zona || !accionAbierta)return;
    caminos.current.push({paso:seleccion,vista:{zoom,encuadre,scroll:{left:zona.scrollLeft,top:zona.scrollTop}},ruta});
    regreso(true);
    const tramo=trazar(d,accionAbierta,flecha.desde,flecha.id);
    const ultimo=tramo.pasos.at(-1)!;
    fijarRuta(tramo);
    if (zoom < 0.5 || !tramoVisible(zona, tramo.pasos)) centrarRuta(ultimo);
    elegir(ultimo);
  }
  function regresar(){
    const previa=caminos.current.pop();
    if(!previa)return;
    regreso(!!caminos.current.length);
    fijarRuta(previa.ruta);
    setZoom(previa.vista.zoom);
    setEncuadre(previa.vista.encuadre);
    restaurar.current=previa.vista.scroll;
    elegir(previa.paso);
  }
  const camaraGuiada = useRef<{ camara: Camara; ids: string[] } | undefined>(undefined);
  const restaurar = useRef<Encuadre | null>(null);
  useLayoutEffect(()=>{
    const id=inicioEjemplo(d);
    if(id)iniciarRecorrido(id);
  },[d]);
  function iniciarRecorrido(id: string) {
    terminarTrazo();
    const zona = papel.current?.querySelector(".scroll");
    if (!zona) return;
    camaraGuiada.current = {
      camara: { zoom, encuadre, scroll: { left: zona.scrollLeft, top: zona.scrollTop } },
      ids: [...grupo],
    };
    herramienta("seleccion");
    if (zoom < .5) setZoom(1);
    avanzar([{id}]);
  }
  function avanzar(siguientes:Visita[], anterior: Referencia | null | undefined = referencia) {
    anticipar(undefined);
    const paso=siguientes.at(-1);
    if(!paso){cerrarRecorrido();return;}
    compartirVisitas(siguientes, anterior??undefined);
    encuadrarPaso=paso.id;
    elegir(paso.id);
  }
  // Una entrega tardía o una navegación por MCP puede retirar una salida ya recorrida.
  useLayoutEffect(()=>{
    if(!pasoGuiado)return;
    const enlaces = secuencias(d,estructura);
    const flechas = new Map(enlaces.map(c=>[c.id,c]));
    if (pasoGuiado.id!==seleccion || previa || capa!=="actual" || visitas.some((v,i)=>{
      if(!i) return false;
      const f=flechas.get(v.mediante??"");
      return f?.desde!==visitas[i-1].id || f.hasta!==v.id;
    })) {
      camaraGuiada.current=undefined;
      compartirVisitas([]);
      anticipar(undefined);
      aviso(t("La selección o el recorrido cambió. Puedes volver a recorrerlo.", "The selection or path changed. You can follow it again."));
    } else if(referencia && (referencia.firma!==firmaDeRuta(d,enlaces,referencia.ruta) ||
        enlaces.some(c=>c.desde===referencia.ruta.at(-1)?.id))) {
      compartirVisitas(visitas);
      aviso(t("La ruta anterior cambió. Puedes continuar por la actual.", "The previous path changed. You can continue on the current path."));
    }
  });
  useLayoutEffect(()=>{
    if(!pasoGuiado || solicitudGuiada)return;
    const tecla=(e:KeyboardEvent)=>{
      if(e.key!=="Escape"||e.defaultPrevented||document.querySelector("dialog[open]"))return;
      e.preventDefault();
      cerrarRecorrido();
    };
    document.addEventListener("keydown",tecla);
    return ()=>document.removeEventListener("keydown",tecla);
  },[pasoGuiado,solicitudGuiada]);
  function cerrarRecorrido() {
    compartirVisitas([]);
    anticipar(undefined);
    const original = camaraGuiada.current;
    camaraGuiada.current = undefined;
    if (!original) return;
    encuadrarPaso = undefined;
    setZoom(original.camara.zoom);
    setEncuadre(original.camara.encuadre);
    restaurar.current = original.camara.scroll;
    elegirGrupo(original.ids);
    pintarEditor();
    requestAnimationFrame(()=>empezarGuia.current?.focus({preventScroll:true}));
  }
  useLayoutEffect(() => {
    if (!pasoGuiado || solicitudGuiada || estado === "calculando") return;
    const lienzo = papel.current;
    const zona = lienzo?.querySelector(".scroll");
    const paso = d.pasos.find(v => v.id === pasoGuiado.id);
    if (!lienzo || !zona || !paso) return;
    // El minimapa puede desplegarse después de que el panel quite ancho al papel.
    const areas = [zona, ...Array.from(lienzo.querySelectorAll(".minimapa,.zoom"))];
    const dimensiones = () => areas.flatMap(e => [e.clientWidth, e.clientHeight]);
    let anteriores = dimensiones();
    const cambioDeTamano = new ResizeObserver(() => {
      const actuales = dimensiones();
      if (actuales.every((v, i) => v === anteriores[i])) return;
      anteriores = actuales;
      enfocarTramo(zona, paso);
    });
    for (const area of areas) cambioDeTamano.observe(area);
    return () => cambioDeTamano.disconnect();
  }, [pasoGuiado, solicitudGuiada, estado, d, zoom, margenX, margenY]);

  function recordarCamara(zona: Element) {
    camaras.set(vista, {
      zoom,
      encuadre,
      scroll: { left: zona.scrollLeft, top: zona.scrollTop },
    });
  }
  useLayoutEffect(() => {
    const zona = papel.current?.querySelector(".scroll");
    if (!zona) return;
    if (restaurar.current) {
      zona.scrollTo(restaurar.current);
      restaurar.current = null;
    }
    if (encuadrarRama && estado !== "calculando") {
      encuadrarRama = false;
      encuadrar(false, !seleccion, true);
    }
    if (encuadrarPaso && estado !== "calculando") {
      const p = d.pasos.find((v) => v.id === encuadrarPaso);
      const enlace = !p && zona.querySelector<HTMLElement>('[data-conexion="' + CSS.escape(encuadrarPaso) + '"]');
      encuadrarPaso = undefined;
      if(enlace){
        const rect=enlace.getBoundingClientRect(),visible=zona.getBoundingClientRect();
        enfocar(zona,{left:zona.scrollLeft+rect.left+rect.width/2-visible.left-zona.clientWidth/2,
          top:zona.scrollTop+rect.top+rect.height/2-visible.top-zona.clientHeight/2-12});
        enlace.focus({preventScroll:true});
      }else if (p && pasoGuiado) {
        enfocarTramo(zona,p);
      } else if(p)
        enfocar(zona,{
          left:
            margenX + (p.x + medir(p).width / 2) * zoom - zona.clientWidth / 2,
          top:
            margenY +
            (p.y + medir(p).height / 2) * zoom -
            zona.clientHeight / 2,
        });
    }
    recordarCamara(zona);
  });
  useLayoutEffect(() => {
    const u = d.ultima;
    if (
      u &&
      u.id !== ultimaVista.current &&
      !u.base.pasos.length &&
      u.resultado.pasos.length > 3
    )
      encuadrar(true);
    ultimaVista.current = u?.id;
  }, [d.ultima?.id]);
  function herramienta(h: Herramienta) {
    setModo(h);
    setOrigen(null);
  }
  function colocar(x: number, y: number) {
    if (modo !== "accion" && modo !== "decision") return;
    agregar(d, modo, x, y);
    herramienta("seleccion");
  }
  function tocarPaso(id: string) {
    if (!origen || !d.pasos.some((p) => p.id === origen)) {
      setOrigen(id);
      elegir(id);
      return;
    }
    if (origen === id) return;
    const conexion = {
      id: crypto.randomUUID(),
      desde: origen,
      hasta: id,
      etiqueta: "",
    };
    editar(() => {
      d.conexiones.push(conexion);
      seleccionar([conexion.id]);
    });
    herramienta("seleccion");
  }
  return (
    <>
      {!pasoGuiado && <Herramientas actual={modo} cambiar={herramienta} />}
      <div className="mesa">
        <section ref={papel} className="papel" aria-label={t("Diagrama", "Diagram")}
          data-guiado={pasoGuiado ? true : undefined}
          data-disposicion={estructura ? estado : undefined}
          style={esperaPortada(d) && estado === "calculando" ? {visibility:"hidden"} : undefined}
          aria-busy={estado === "calculando" || undefined}
        >
          {previaContrato && <div className="aviso-comparacion" role="status">{t("Propuesta · r", "Proposal · r")}{elegida?.numero} <button onClick={()=>comparar(undefined)}>{t("Volver a Hoy", "Back to current")}</button></div>}
          <Lienzo
            activos={ruta || pasoGuiado ? activos : undefined}
            anticipo={anticipo}
            regreso={vuelta?.anticipo(anticipo?.id)}
            contraste={referencia && destacarRutas(referencia.ruta,visitas)}
            elegirSalida={pasoGuiado && !solicitudGuiada ? (id)=>{
              const siguiente = opcionesGuia.get(id);
              if(siguiente)avanzar([...visitas,siguiente]);
            }:undefined}
            marcas={contraste && observada ? cambios(observada,d) : undefined}
            d={previa ?? d}
            soloLectura={!!previa}
            comparando={!!previa}
            modo={pasoGuiado ? "mano" : modo}
            zoom={zoom}
            margenX={margenX}
            margenY={margenY}
            colocar={previa || pasoGuiado ? undefined : colocar}
            tocarPaso={tocarPaso}
            abrirAccion={abrirNodo}
            guardarCamara={recordarCamara}
            estructurado={!!estructura}
            disposicion={disposicion}
            pasoGuiado={pasoGuiado}
          />
          {d.ultima && !pasoGuiado && !previa && !conflictos.length && (
            <div className="ultimo-cambio">
              <button
                aria-label={t("Ver cambio","View change")}
                title={t("Ver cambio","View change")}
                onClick={(e) => {
                  if (!d.ultima) return;
                  const pos = ubicarCambio(d.ultima, seleccion);
                  const zona = e.currentTarget
                    .closest(".papel")
                    ?.querySelector(".scroll");
                  if (pos && zona)
                    zona.scrollTo({
                      left: margenX + pos.x * zoom - zona.clientWidth / 2,
                      top: margenY + pos.y * zoom - zona.clientHeight / 2,
                    });
                }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                  <circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M1 12h5m12 0h5M12 1v5m0 12v5"/>
                </svg>
                <span>{t("Ver cambio", "View change")}</span>
              </button>
              <button
                aria-label={t("Deshacer último cambio de", "Undo last change by")+" "+(d.ultima.agente || "Codex")}
                title={t("Deshacer último cambio de", "Undo last change by")+" "+(d.ultima.agente || "Codex")}
                onClick={() => {
                  const autor = d.ultima?.agente || "Codex";
                  const conservados = revertir(d,interiores().map(s=>s.paso));
                  guardarNivel();
                  cambio();
                  pintarEditor();
                  aviso(
                    conservados.length
                      ? t("Deshacer parcial. Se respetaron tus ediciones y conexiones en ", "Partly undone. Kept your edits and connections in ") +
                          conservados.join(", ") +
                          "."
                      : t("Último cambio de ", "Last change by ")+autor+t(" deshecho.", " undone."),
                  );
                }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m9 4-6 6 6 6M3 10h12a6 6 0 0 1 0 12h-4"/>
                </svg>
                <span>{t("Deshacer","Undo")} <span>{t("cambio de ", "change by ")}{d.ultima.agente || "Codex"}</span></span>
              </button>
            </div>
          )}
          {!previa && d.pasos.length>=7 && <Minimapa g={d} zoom={zoom} mx={margenX} my={margenY}
            activos={ruta || pasoGuiado ? activos : grupo} actual={anticipo?.id??pasoGuiado?.id??seleccion??undefined}
            preferencia={preferenciaMini} abrir={abrirMini}
            medir={medir} disposicion={disposicion} volver={()=>pasoGuiado || ruta ? centrarRuta(pasoGuiado?.id) : verTodo()}/>}
          <div className="zoom" role="group" aria-label={t("Zoom del lienzo", "Canvas zoom")}>
            <button
              aria-label={t("Alejar", "Zoom out")}
              disabled={zoom <= 0.5}
              onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}
            >
              −
            </button>
            <button title={t("Restablecer zoom", "Reset zoom")} onClick={() => setZoom(1)}>
              {Math.round(zoom * 100)}%
            </button>
            <button
              aria-label={t("Acercar", "Zoom in")}
              disabled={zoom >= 2}
              onClick={() => setZoom(Math.min(2, zoom + 0.25))}
            >
              +
            </button>
            <button disabled={!d.pasos.length} onClick={verTodo} className="ver-todo" title={t("Ver todo", "Fit all")} aria-label={t("Ver todo", "Fit all")}>
              <svg aria-hidden="true" width="17" height="17" stroke="currentColor" fill="none" strokeWidth="2" viewBox="0 0 24 24">
                <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>
              </svg>
              <span>{t("Ver todo", "Fit all")}</span>
            </button>
            {(ruta || pasoGuiado) && <button className="volver-ruta" onClick={()=>centrarRuta(pasoGuiado?.id)} title={t("Volver a la ruta", "Back to path")} aria-label={t("Volver a la ruta", "Back to path")}>{t("↳ Ruta", "↳ Path")}</button>}
            {!pasoGuiado && <InicioRecorrido boton={empezarGuia} opciones={inicios} empezar={iniciarRecorrido}/>}
          </div>
          <p className="pista">
            {modo === "seleccion" && grupo.size > 1
              ? grupo.size + t(" elementos seleccionados", " selected items")
              : modo === "flecha"
                ? origen
                  ? t("Elige el paso de destino", "Choose the destination step")
                  : t("Elige el paso de origen", "Choose the starting step")
                : modo === "accion" || modo === "decision"
                  ? t("Haz clic en el lienzo para colocar el paso", "Click the canvas to place the step")
                  : modo === "mano"
                    ? t("Arrastra para recorrer el lienzo", "Drag to pan")
                    : !d.pasos.length
                      ? t("Elige una figura o pide un boceto al chat.", "Choose a shape or ask the chat for a sketch.")
                      : ""}
          </p>
        </section>
        {(p || c || pasoGuiado || d.pendiente || accion || accionAbierta || estructura?.inicio || !!doc?.contratos?.length) && (
          <>
          <AjustarPanel modo={pasoGuiado
            ? (solicitudGuiada ? "proponer" : "ruta")
            : p && camino === null && !d.pendiente && !previa ? "paso" : undefined} />
          <aside id="detalles-diseno" className="panel" aria-label={t("Detalles del diseño", "Design details")}>
            <div className="medidas-panel" role="group" aria-label={t("Tamaño de detalles", "Details panel size")}>
              {([[t("Compacto", "Compact"),.17],[t("Medio", "Medium"),.37],[t("Ampliado", "Expanded"),.67]] as const).map(([label,valor])=>
                <button key={label} onClick={e=>e.currentTarget.dispatchEvent(new CustomEvent("tamano-panel",{bubbles:true,detail:valor}))}>{label}</button>)}
            </div>
            {pasoGuiado ? solicitudGuiada && origenContrato ? (
              <div className="peticion-ruta">
                <small>{t(`Paso ${visitas.length} del recorrido`, `Step ${visitas.length} of the walkthrough`)}</small>
                <h2>{p?.nombre}</h2>
                <FormularioContrato origen={origenContrato} creado={()=>{
                  camaraGuiada.current=undefined;
                  compartirVisitas([]);
                }} cerrar={()=>pedir(false)}/>
              </div>
            ) : <RecorridoMapa vuelta={vuelta} dibujo={d} proyeccion={estructura} recorrido={visitas}
              anteriorRuta={referencia?.ruta} cambiarRutas={(lista,ruta)=>avanzar(lista,
                ruta ? {ruta, firma:firmaDeRuta(d,secuencias(d,estructura),ruta)} : null)}
              proponer={origenContrato ? ()=>pedir(true) : undefined}
              abrir={abrirAccion} avanzar={avanzar} anticipar={anticipar}/> : <>
            {doc && accionAbierta && !d.pendiente && !previaContrato &&
              <Capas original={doc} accion={accionAbierta.id} vista={d}
                reiniciar={()=>{comparar(undefined);setOrigen(null);setModo("seleccion");}}/>}
            {mapa && elemento && capa==="actual" && <InspectorMapa
              mapa={mapa} elemento={elemento} paso={p} conexion={c}
              inicio={proyeccion?.inicio} abrir={abrirAccion}
            />}
            {ruta && !pasoGuiado && accionAbierta && <section className="ruta-actual" aria-label={t("Ruta activa", "Active path")}>
              <div><strong>{t("Ruta activa", "Active path")}</strong>{hayRegreso && <button type="button" onClick={regresar}>{t("Volver al desvío", "Back to the fork")}</button>}</div>
              <p aria-live="polite">{d.pasos.find(p=>p.id===ruta.pasos.at(-1))?.nombre}
                {ruta.fin==="ciclo" && t(" · Vuelve a un paso anterior", " · Returns to an earlier step")}
                {ruta.fin==="límite" && t(" · Hasta aquí hay evidencia", " · Evidence ends here")}</p>
              {d.conexiones.filter(e=>e.desde===(p?.tipo==="decision" ? p.id : ruta.pasos.at(-1)) &&
                estructura?.elementos.get(e.id)?.tipo==="relacion").map(e=>
                <button type="button" key={e.id} onClick={()=>seguirSalida(e)}><strong>{e.etiqueta||t("Continuar", "Continue")}</strong>
                <span> → {d.pasos.find(p=>p.id===e.hasta)?.nombre}</span></button>)}
              {c && <button onClick={()=>seguirSalida(c)}>{t("Seguir esta salida", "Follow this outcome")}</button>}
            </section>}
            {(capa==="actual" || (capa==="propuesta" && !conflictos.length)) && <PanelContratos key={JSON.stringify([vista, seleccion, capa])} origen={origenContrato} comparacion={previaContrato ? comparacion : undefined} comparar={comparar} />}
            <Revision d={d} />
            {capa==="actual" && accionAbierta && <LecturaAccion ficha={accionAbierta} pasos={d.pasos} elegir={id => navegar(caminoActual, id)} />}
            {capa==="actual" && mapa && accion && (
              <FichaMapa
                accion={accion}
                version={mapa.version}
                consulta={consulta}
                mapa={proyeccion ? mapa : undefined}
                abrirAccion={abrirAccion}
                entrar={
                  p && accion.id === p.id && accion.id !== caminoActual?.at(-1) ? () => abrirAccion(p.id) : undefined
                }
              />
            )}
            {!previa && !conflictos.length && (p || c) && (
              <section className="inspector">
                <button
                  className="cerrar"
                  aria-label={t("Cerrar propiedades", "Close properties")}
                  onClick={() => elegir(null)}
                >
                  ×
                </button>
                {p ? (
                  <>
                    <div className="titulo-paso">
                      <h2>{({ accion: t("Acción", "Action"), decision: t("Decisión", "Decision"), resultado: t("Resultado", "Outcome") })[p.tipo]}</h2>
                      {camino === null && !d.pendiente && (
                        <button className="abrir-subflujo" type="button" onClick={() => abrirSubflujo(p.id)}>
                          {interiores().some(s => s.paso === p.id)
                            ? t("Abrir subflujo", "Open subflow")
                            : t("Crear subflujo", "Create subflow")}
                        </button>
                      )}
                    </div>
                    <label className="nombre-paso">
                      {t("Nombre del paso", "Step name")}
                      <input
                        value={p.nombre}
                        onChange={e => editar(() => { p.nombre = e.target.value; })}
                      />
                    </label>
                    <DetallesPaso
                      key={p.id}
                      paso={p}
                      pasos={d.pasos}
                      escribir={(campo, texto) => editar(() => { p[campo] = texto; })}
                      conectar={(hasta, etiqueta) => editar(() => {
                        d.conexiones.push({ id: crypto.randomUUID(), desde: p.id, hasta, etiqueta });
                      })}
                    />
                    <button
                      className="quitar"
                      onClick={() => quitar(d, grupo)}
                    >
                      {t("Eliminar paso", "Delete step")}
                    </button>
                  </>
                ) : c ? (
                  <>
                    <label>
                      {t("Etiqueta de la conexión", "Connection label")}
                      <input
                        value={c.etiqueta}
                        onChange={(e) =>
                          editar(() => {
                            c.etiqueta = e.target.value;
                          })
                        }
                      />
                    </label>
                    <button onClick={() => quitar(d, grupo)}>
                      {t("Eliminar conexión", "Delete connection")}
                    </button>
                  </>
                ) : null}
              </section>
            )}
            </>}
          </aside>
          </>
        )}
      </div>
    </>
  );
}
